import { AbstractMesh, Color3, Orientation, PBRMaterial, Scene, StandardMaterial, Texture } from '@babylonjs/core'
import { PreviewConfig, BodyShape, WearableCategory, WearableDefinition } from '@dcl/schemas'
import { captureException } from '../sentry'
import { hexToColor } from './utils'
import { Asset, loadMask, loadTexture } from './scene'
import { isCategory } from './utils'

/**
 * Waits for a texture, or reports why it failed and resolves to null: as with the models, the avatar is shown
 * without it. Babylon rejects with a plain `{ message, exception }` object, so it's reported as an Error.
 */
async function textureOrNull(texture: Promise<Texture | null>, feature: WearableDefinition, phase: string) {
  try {
    return await texture
  } catch (error) {
    const reason = (error as { message?: string } | undefined)?.message ?? String(error)
    console.warn(reason)
    captureException(new Error(`Could not load a facial feature: ${reason}`), { phase, wearable: feature.id })
    return null
  }
}

function getCategoryLoader(scene: Scene, features: WearableDefinition[], bodyShape: BodyShape) {
  return async (category: WearableCategory) => {
    const feature = features.find(isCategory(category))
    if (feature) {
      return Promise.all([
        textureOrNull(loadTexture(scene, feature, bodyShape), feature, 'loadFacialFeatureTexture'),
        textureOrNull(loadMask(scene, feature, bodyShape), feature, 'loadFacialFeatureMask'),
      ])
    }
    return [null, null] as [null, null]
  }
}

export async function getFacialFeatures(scene: Scene, features: WearableDefinition[], bodyShape: BodyShape) {
  const loadCategory = getCategoryLoader(scene, features, bodyShape)
  const [eyes, eyebrows, mouth] = await Promise.all([
    loadCategory(WearableCategory.EYES),
    loadCategory(WearableCategory.EYEBROWS),
    loadCategory(WearableCategory.MOUTH),
  ])
  return { eyes, eyebrows, mouth }
}

export async function applyFacialFeatures(
  scene: Scene,
  bodyShape: Asset,
  eyes: [Texture | null, Texture | null],
  eyebrows: [Texture | null, Texture | null],
  mouth: [Texture | null, Texture | null],
  config: PreviewConfig
) {
  for (const mesh of bodyShape.container.meshes) {
    if (mesh.name.toLowerCase().endsWith('mask_eyes')) {
      const [texture, mask] = eyes
      if (texture) {
        applyTextureAndMask(scene, 'eyes', mesh, texture, config.eyes, mask, '#ffffff')
      } else {
        mesh.setEnabled(false)
      }
    }
    if (mesh.name.toLowerCase().endsWith('mask_eyebrows')) {
      const [texture, mask] = eyebrows
      if (texture) {
        applyTextureAndMask(scene, 'eyebrows', mesh, texture, config.hair, mask, config.hair)
      } else {
        mesh.setEnabled(false)
      }
    }
    if (mesh.name.toLowerCase().endsWith('mask_mouth')) {
      const [texture, mask] = mouth
      if (texture) {
        applyTextureAndMask(scene, 'mouth', mesh, texture, config.skin, mask, config.skin)
      } else {
        mesh.setEnabled(false)
      }
    }
  }
}

function applyTextureAndMask(
  scene: Scene,
  name: string,
  mesh: AbstractMesh,
  texture: Texture,
  color: string,
  mask: Texture | null,
  maskColor: string
) {
  const newMaterial = new StandardMaterial(`${name}_standard_material`, scene)
  newMaterial.alphaMode = PBRMaterial.PBRMATERIAL_ALPHABLEND
  newMaterial.backFaceCulling = true
  newMaterial.specularColor = Color3.Black()
  texture.hasAlpha = true
  newMaterial.sideOrientation = Orientation.CW
  newMaterial.diffuseTexture = texture
  newMaterial.diffuseColor = mask ? Color3.Black() : hexToColor(maskColor)
  if (mask) {
    newMaterial.emissiveTexture = mask
    newMaterial.diffuseColor = hexToColor(color)
  }
  mesh.material = newMaterial
}

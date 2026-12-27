import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NullEngine, Scene, Texture } from '@babylonjs/core'
import { BodyShape, PreviewConfig, WearableCategory, WearableDefinition } from '@dcl/schemas'
import { captureException } from '../sentry'
import { getFacialFeatures } from './face'
import { loadMask, loadTexture } from './scene'

vi.mock('../sentry', () => ({ captureException: vi.fn() }))
vi.mock('./scene', () => ({ loadMask: vi.fn(), loadTexture: vi.fn() }))

const feature = (category: WearableCategory) => ({ id: `urn:${category}`, data: { category } }) as WearableDefinition

describe('when loading the facial features', () => {
  const features = [WearableCategory.EYES, WearableCategory.EYEBROWS, WearableCategory.MOUTH].map(feature)
  // What Babylon's texture task rejects with
  const failure = { message: 'Error while trying to load image', exception: { type: 'error' } }
  let config: PreviewConfig
  let engine: NullEngine
  let scene: Scene
  let texture: Texture
  let mask: Texture

  const failFor = (id: string, loaded: Texture) => (_scene: Scene, wearable: WearableDefinition) =>
    wearable.id === id ? Promise.reject(failure) : Promise.resolve(loaded)

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    config = { bodyShape: BodyShape.MALE } as PreviewConfig
    engine = new NullEngine()
    scene = new Scene(engine)
    texture = new Texture(null, scene)
    mask = new Texture(null, scene)
    vi.mocked(loadTexture).mockResolvedValue(texture)
    vi.mocked(loadMask).mockResolvedValue(mask)
  })

  afterEach(() => {
    engine.dispose()
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('should return the texture and mask of each one', async () => {
    const result = await getFacialFeatures(scene, features, config)
    expect(result).toEqual({ eyes: [texture, mask], eyebrows: [texture, mask], mouth: [texture, mask] })
    expect(captureException).not.toHaveBeenCalled()
  })

  it('should leave out only the texture that fails and report it as an error', async () => {
    vi.mocked(loadTexture).mockImplementation(failFor('urn:eyes', texture))
    const result = await getFacialFeatures(scene, features, config)
    expect(result).toEqual({ eyes: [null, mask], eyebrows: [texture, mask], mouth: [texture, mask] })
    expect(vi.mocked(captureException).mock.calls).toEqual([
      [
        new Error(`Could not load the texture of the eyes: ${failure.message}`),
        { phase: 'loadFacialFeature', kind: 'texture', wearable: 'urn:eyes', bodyShape: BodyShape.MALE },
      ],
    ])
  })

  it('should keep the texture if only its mask fails', async () => {
    vi.mocked(loadMask).mockImplementation(failFor('urn:mouth', mask))
    const result = await getFacialFeatures(scene, features, config)
    expect(result.mouth).toEqual([texture, null])
    expect(captureException).toHaveBeenCalledWith(
      new Error(`Could not load the mask of the mouth: ${failure.message}`),
      expect.objectContaining({ kind: 'mask', wearable: 'urn:mouth' }),
    )
  })

  it('should fail with an error if what fails is the item being previewed', async () => {
    config.item = features[0]
    vi.mocked(loadTexture).mockImplementation(failFor('urn:eyes', texture))
    await expect(getFacialFeatures(scene, features, config)).rejects.toEqual(
      new Error(`Could not load the texture of the eyes: ${failure.message}`),
    )
  })
})

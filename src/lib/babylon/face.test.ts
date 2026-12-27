import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NullEngine, Scene, Texture } from '@babylonjs/core'
import { BodyShape, WearableCategory, WearableDefinition } from '@dcl/schemas'
import { captureException } from '../sentry'
import { getFacialFeatures } from './face'
import { loadMask, loadTexture } from './scene'

vi.mock('../sentry', () => ({ captureException: vi.fn() }))
vi.mock('./scene', () => ({ loadMask: vi.fn(), loadTexture: vi.fn() }))

const BASE_AVATARS = 'urn:decentraland:off-chain:base-avatars'

const feature = (category: WearableCategory) =>
  ({ id: `${BASE_AVATARS}:${category}`, data: { category } }) as WearableDefinition

describe('when loading the facial features', () => {
  const features = [WearableCategory.EYES, WearableCategory.EYEBROWS, WearableCategory.MOUTH].map(feature)
  // What Babylon's texture task rejects with
  const failure = { message: 'Error while trying to load image', exception: { type: 'error' } }
  let engine: NullEngine
  let scene: Scene
  let texture: Texture
  let mask: Texture

  const failFor = (id: string, loaded: Texture) => (_scene: Scene, wearable: WearableDefinition) =>
    wearable.id === id ? Promise.reject(failure) : Promise.resolve(loaded)

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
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
    const result = await getFacialFeatures(scene, features, BodyShape.MALE)
    expect(result).toEqual({ eyes: [texture, mask], eyebrows: [texture, mask], mouth: [texture, mask] })
    expect(captureException).not.toHaveBeenCalled()
  })

  it('should leave out only the texture that fails and report it as an error', async () => {
    vi.mocked(loadTexture).mockImplementation(failFor(`${BASE_AVATARS}:eyes`, texture))
    const result = await getFacialFeatures(scene, features, BodyShape.MALE)
    expect(result).toEqual({ eyes: [null, mask], eyebrows: [texture, mask], mouth: [texture, mask] })
    expect(vi.mocked(captureException).mock.calls).toEqual([
      [
        new Error(`Could not load the texture of the eyes: ${failure.message}`),
        { phase: 'loadFacialFeature', kind: 'texture', wearable: `${BASE_AVATARS}:eyes`, bodyShape: BodyShape.MALE },
      ],
    ])
  })

  it('should keep the texture if only its mask fails', async () => {
    vi.mocked(loadMask).mockImplementation(failFor(`${BASE_AVATARS}:mouth`, mask))
    const result = await getFacialFeatures(scene, features, BodyShape.MALE)
    expect(result.mouth).toEqual([texture, null])
    expect(captureException).toHaveBeenCalledWith(
      new Error(`Could not load the mask of the mouth: ${failure.message}`),
      expect.objectContaining({ kind: 'mask', wearable: `${BASE_AVATARS}:mouth` }),
    )
  })

  it.each([
    ['texture', loadTexture],
    ['mask', loadMask],
  ])('should fail with an error if the %s of a feature that is not a standard one fails', async (kind, load) => {
    const customEyes = { ...features[0], id: 'custom-eyes' }
    vi.mocked(load).mockImplementation(failFor('custom-eyes', texture))
    await expect(getFacialFeatures(scene, [customEyes, features[1]], BodyShape.MALE)).rejects.toEqual(
      new Error(`Could not load the ${kind} of the eyes: ${failure.message}`),
    )
  })
})

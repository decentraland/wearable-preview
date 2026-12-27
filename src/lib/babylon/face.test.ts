import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NullEngine, Scene, Texture } from '@babylonjs/core'
import { BodyShape, WearableCategory, WearableDefinition } from '@dcl/schemas'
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
  let scene: Scene
  let texture: Texture
  let mask: Texture

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    scene = new Scene(new NullEngine())
    texture = new Texture(null, scene)
    mask = new Texture(null, scene)
    vi.mocked(loadTexture).mockResolvedValue(texture)
    vi.mocked(loadMask).mockResolvedValue(mask)
  })

  it('should return the texture and mask of each one', async () => {
    const result = await getFacialFeatures(scene, features, BodyShape.MALE)
    expect(result).toEqual({ eyes: [texture, mask], eyebrows: [texture, mask], mouth: [texture, mask] })
    expect(captureException).not.toHaveBeenCalled()
  })

  it('should leave out only the texture that fails and report it as an error', async () => {
    vi.mocked(loadTexture).mockImplementation((_scene, { id }) =>
      id === 'urn:eyes' ? Promise.reject(failure) : Promise.resolve(texture),
    )
    const result = await getFacialFeatures(scene, features, BodyShape.MALE)
    expect(result).toEqual({ eyes: [null, mask], eyebrows: [texture, mask], mouth: [texture, mask] })
    expect(captureException).toHaveBeenCalledTimes(1)
    const [error, context] = vi.mocked(captureException).mock.calls[0]
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain(failure.message)
    expect(context).toEqual({ phase: 'loadFacialFeatureTexture', wearable: 'urn:eyes' })
  })

  it('should keep the texture if only its mask fails', async () => {
    vi.mocked(loadMask).mockImplementation((_scene, { id }) =>
      id === 'urn:mouth' ? Promise.reject(failure) : Promise.resolve(mask),
    )
    const result = await getFacialFeatures(scene, features, BodyShape.MALE)
    expect(result.mouth).toEqual([texture, null])
    expect(captureException).toHaveBeenCalledTimes(1)
  })
})

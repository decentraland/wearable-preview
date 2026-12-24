import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSceneController, isPreviewReloadingError, PreviewReloadingError } from './scene'
import { UnityInstance } from './render'
import { floorFromUrl, initFloor, setFloor } from './floor'

type Call = { method: string; value: string }

// Unity answers a JSBridge query by posting a `unity-renderer` message back to the window.
const answer = (type: string, payload: unknown) =>
  window.dispatchEvent(new MessageEvent('message', { data: { type: 'unity-renderer', payload: { type, payload } } }))

function fakeUnity(replies: Record<string, () => void> = {}) {
  const calls: Call[] = []
  const instance: UnityInstance = {
    SendMessage: (_object, method, value) => {
      calls.push({ method, value })
      replies[method]?.()
    },
  }
  return { instance, calls, controller: createSceneController(instance) }
}

describe('unity scene controller', () => {
  afterEach(() => vi.restoreAllMocks())

  it('asks for a capture at the requested size and resolves it as a data URL', async () => {
    const { controller, calls } = fakeUnity({ TakeScreenshot: () => answer('screenshot', 'cGlu') })
    await expect(controller.getScreenshot(1024, 768)).resolves.toBe('data:image/png;base64,cGlu')
    expect(calls).toEqual([
      { method: 'SetShadow', value: 'off' },
      { method: 'SetGlow', value: 'off' },
      { method: 'TakeScreenshot', value: '1024,768' },
      { method: 'SetShadow', value: 'on' },
      { method: 'SetGlow', value: 'on' },
    ])
  })

  it('asks for the whole canvas when the size is not in pixels', async () => {
    const { controller, calls } = fakeUnity({ TakeScreenshot: () => answer('screenshot', '') })
    await controller.getScreenshot(0, NaN)
    expect(calls.filter((call) => call.method === 'TakeScreenshot')).toEqual([{ method: 'TakeScreenshot', value: '' }])
  })

  it('rejects a screenshot the renderer could not take, with its reason', async () => {
    const { controller } = fakeUnity({
      TakeScreenshot: () => answer('request-failed', { request: 'screenshot', reason: 'The preview is reloading' }),
    })
    await expect(controller.getScreenshot(512, 512)).rejects.toThrow('The preview is reloading')
  })

  it('rejects a query refused mid-reload with a PreviewReloadingError', async () => {
    const { controller } = fakeUnity({
      TakeScreenshot: () => answer('request-failed', { request: 'screenshot', reason: 'The preview is reloading' }),
    })
    const error = await controller.getScreenshot(512, 512).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PreviewReloadingError)
    expect(isPreviewReloadingError(error)).toBe(true)
  })

  it('rejects a query refused for any other reason with a plain error', async () => {
    const { controller } = fakeUnity({
      TakeScreenshot: () => answer('request-failed', { request: 'screenshot', reason: 'Invalid screenshot size' }),
    })
    const error = await controller.getScreenshot(512, 512).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(isPreviewReloadingError(error)).toBe(false)
    expect(isPreviewReloadingError(new Error('The preview is reloading'))).toBe(false)
  })

  describe('floor shadow and glow', () => {
    const floorAt = (calls: Call[], index: number) => {
      const before = calls.slice(0, index)
      const last = (name: string) => before.filter((call) => call.method === name).pop()?.value ?? 'on'
      return { shadow: last('SetShadow'), glow: last('SetGlow') }
    }
    const atCapture = (calls: Call[]) =>
      floorAt(
        calls,
        calls.findIndex((call) => call.method === 'TakeScreenshot'),
      )
    const now = (calls: Call[]) => floorAt(calls, calls.length)

    it('leaves them out of the capture and brings them back on screen afterwards', async () => {
      const { controller, calls } = fakeUnity({ TakeScreenshot: () => answer('screenshot', 'cGlu') })
      await controller.getScreenshot(512, 512)
      expect(atCapture(calls)).toEqual({ shadow: 'off', glow: 'off' })
      expect(now(calls)).toEqual({ shadow: 'on', glow: 'on' })
    })

    it('brings them back after a capture the renderer could not take', async () => {
      const { controller, calls } = fakeUnity({
        TakeScreenshot: () => answer('request-failed', { request: 'screenshot', reason: 'The preview is reloading' }),
      })
      await expect(controller.getScreenshot(512, 512)).rejects.toThrow()
      expect(now(calls)).toEqual({ shadow: 'on', glow: 'on' })
    })

    it('gives back exactly what the page booted with, shadow and glow apart', async () => {
      const { instance, controller, calls } = fakeUnity({ TakeScreenshot: () => answer('screenshot', '') })
      initFloor(instance, floorFromUrl('https://preview.example/?shadow=off'))
      await controller.getScreenshot(512, 512)
      expect(now(calls)).toEqual({ shadow: 'off', glow: 'on' })
    })

    it('applies a change the page makes during a capture only once the capture ends', async () => {
      const { instance, controller, calls } = fakeUnity({
        TakeScreenshot: () => {
          setFloor(instance, { shadow: true, glow: true })
          answer('screenshot', '')
        },
      })
      initFloor(instance, { shadow: false, glow: false })
      await controller.getScreenshot(512, 512)
      expect(floorAt(calls, calls.length - 2)).toEqual({ shadow: 'off', glow: 'off' })
      expect(now(calls)).toEqual({ shadow: 'on', glow: 'on' })
    })

    it('keeps them off until the last of overlapping captures is done', async () => {
      const { controller, calls } = fakeUnity()
      const first = controller.getScreenshot(512, 512)
      const second = controller.getScreenshot(256, 256)
      // Replies are not matched to requests, so one answer settles both captures.
      answer('screenshot', 'YQ==')
      await Promise.all([first, second])
      expect(calls.map((call) => `${call.method} ${call.value}`)).toEqual([
        'SetShadow off',
        'SetGlow off',
        'TakeScreenshot 512,512',
        'TakeScreenshot 256,256',
        'SetShadow on',
        'SetGlow on',
      ])
    })

    it('keeps capturing with the floor hidden after the renderer throws on a floor message', async () => {
      let broken = true
      const { instance, calls } = fakeUnity()
      const controller = createSceneController({
        SendMessage: (object, method, value) => {
          if (broken && method === 'SetShadow') throw new Error('Quitting')
          instance.SendMessage(object, method, value)
          if (method === 'TakeScreenshot') answer('screenshot', '')
        },
      })
      await controller.getScreenshot(512, 512)
      broken = false
      calls.length = 0
      await controller.getScreenshot(512, 512)
      expect(atCapture(calls)).toEqual({ shadow: 'off', glow: 'off' })
    })
  })

  it('resolves the metrics object as sent', async () => {
    const metrics = { triangles: 1200, materials: 2, textures: 3, meshes: 4, bodies: 4, entities: 1 }
    const { controller, calls } = fakeUnity({ GetMetrics: () => answer('metrics', metrics) })
    await expect(controller.getMetrics()).resolves.toEqual(metrics)
    expect(calls).toEqual([{ method: 'GetMetrics', value: '' }])
  })

  it('only fails on the failure of its own request', async () => {
    const { controller } = fakeUnity({
      GetMetrics: () => {
        answer('request-failed', { request: 'screenshot', reason: 'Invalid screenshot size' })
        answer('metrics', { triangles: 1 })
      },
    })
    await expect(controller.getMetrics()).resolves.toEqual({ triangles: 1 })
  })

  it('rejects a metrics query refused mid-reload with a PreviewReloadingError', async () => {
    const { controller } = fakeUnity({
      GetMetrics: () => answer('request-failed', { request: 'metrics', reason: 'The preview is reloading' }),
    })
    const error = await controller.getMetrics().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PreviewReloadingError)
    expect(isPreviewReloadingError(error)).toBe(true)
  })

  it('stops listening once answered', async () => {
    const removed = vi.spyOn(window, 'removeEventListener')
    const { controller } = fakeUnity({ GetMetrics: () => answer('metrics', {}) })
    await controller.getMetrics()
    expect(removed).toHaveBeenCalledWith('message', expect.any(Function))
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSceneController } from './scene'
import { UnityInstance } from './render'
import { initFloor, setFloor } from './floor'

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
    expect(calls).toContainEqual({ method: 'TakeScreenshot', value: '1024,768' })
  })

  it('asks for the whole canvas when the size is not in pixels', async () => {
    const { controller, calls } = fakeUnity({ TakeScreenshot: () => answer('screenshot', '') })
    await controller.getScreenshot(0, NaN)
    expect(calls).toContainEqual({ method: 'TakeScreenshot', value: '' })
  })

  it('rejects a screenshot the renderer could not take, with its reason', async () => {
    const { controller } = fakeUnity({
      TakeScreenshot: () => answer('request-failed', { request: 'screenshot', reason: 'The preview is reloading' }),
    })
    await expect(controller.getScreenshot(512, 512)).rejects.toThrow('The preview is reloading')
  })

  describe('floor shadow and glow', () => {
    const floorAt = (calls: Call[], method: string) => {
      const before = calls.slice(
        0,
        calls.findIndex((call) => call.method === method),
      )
      const last = (name: string) => before.filter((call) => call.method === name).pop()?.value ?? 'on'
      return { shadow: last('SetShadow'), glow: last('SetGlow') }
    }
    const floorNow = (calls: Call[]) => floorAt([...calls, { method: 'End', value: '' }], 'End')

    it('leaves them out of the capture and brings them back on screen afterwards', async () => {
      const { controller, calls } = fakeUnity({ TakeScreenshot: () => answer('screenshot', 'cGlu') })
      await controller.getScreenshot(512, 512)
      expect(floorAt(calls, 'TakeScreenshot')).toEqual({ shadow: 'off', glow: 'off' })
      expect(floorNow(calls)).toEqual({ shadow: 'on', glow: 'on' })
    })

    it('brings them back after a capture the renderer could not take', async () => {
      const { controller, calls } = fakeUnity({
        TakeScreenshot: () => answer('request-failed', { request: 'screenshot', reason: 'The preview is reloading' }),
      })
      await expect(controller.getScreenshot(512, 512)).rejects.toThrow()
      expect(floorNow(calls)).toEqual({ shadow: 'on', glow: 'on' })
    })

    it('keeps them off when the page has them off', async () => {
      const { instance, controller, calls } = fakeUnity({ TakeScreenshot: () => answer('screenshot', '') })
      initFloor(instance, false)
      await controller.getScreenshot(512, 512)
      expect(floorNow(calls)).toEqual({ shadow: 'off', glow: 'off' })
    })

    it('follows a change the page makes while a capture is in flight', async () => {
      const { instance, controller, calls } = fakeUnity({
        TakeScreenshot: () => {
          setFloor(instance, false)
          answer('screenshot', '')
        },
      })
      await controller.getScreenshot(512, 512)
      expect(floorNow(calls)).toEqual({ shadow: 'off', glow: 'off' })
    })

    it('keeps them off until the last of overlapping captures is done', async () => {
      const { controller, calls } = fakeUnity()
      const first = controller.getScreenshot(512, 512)
      const second = controller.getScreenshot(256, 256)
      answer('screenshot', 'YQ==')
      await first
      await second
      expect(floorAt(calls, 'TakeScreenshot')).toEqual({ shadow: 'off', glow: 'off' })
      expect(calls.filter((call) => call.method === 'SetShadow').map((call) => call.value)).toEqual(['off', 'on'])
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

  it('stops listening once answered', async () => {
    const removed = vi.spyOn(window, 'removeEventListener')
    const { controller } = fakeUnity({ GetMetrics: () => answer('metrics', {}) })
    await controller.getMetrics()
    expect(removed).toHaveBeenCalledWith('message', expect.any(Function))
  })
})

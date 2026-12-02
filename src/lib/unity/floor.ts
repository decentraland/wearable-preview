import { UnityInstance } from './render'

const hidden = new WeakMap<UnityInstance, boolean>()

/** Records the floor state an instance booted with, from its URL, without messaging it. */
export function initFloor(instance: UnityInstance, visible: boolean) {
  hidden.set(instance, !visible)
}

/** Shows or hides the floor shadow and glow, remembering the choice so a capture can restore it. */
export function setFloor(instance: UnityInstance, visible: boolean) {
  hidden.set(instance, !visible)
  sendFloor(instance, visible)
}

export function isFloorVisible(instance: UnityInstance) {
  return !hidden.get(instance)
}

/** Shows or hides the floor for a moment without changing what the page asked for. */
export function sendFloor(instance: UnityInstance, visible: boolean) {
  const value = visible ? 'on' : 'off'
  instance.SendMessage('JSBridge', 'SetShadow', value)
  instance.SendMessage('JSBridge', 'SetGlow', value)
}

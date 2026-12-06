import { captureException } from '../sentry'
import { UnityInstance } from './render'

export type Floor = { shadow: boolean; glow: boolean }

type FloorState = { wanted: Floor; captures: number }

const HIDDEN: Floor = { shadow: false, glow: false }
const states = new WeakMap<UnityInstance, FloorState>()

function stateOf(instance: UnityInstance): FloorState {
  let state = states.get(instance)
  if (!state) {
    state = { wanted: { shadow: true, glow: true }, captures: 0 }
    states.set(instance, state)
  }
  return state
}

// Guarded like sendUnityMessage, each on its own: a throw here would leave a capture count stuck.
function sendOne(instance: UnityInstance, method: 'SetShadow' | 'SetGlow', on: boolean) {
  try {
    instance.SendMessage('JSBridge', method, on ? 'on' : 'off')
  } catch (error) {
    console.error(`Failed to send ${method} to Unity:`, error)
    captureException(error, { method, on })
  }
}

function send(instance: UnityInstance, floor: Floor) {
  sendOne(instance, 'SetShadow', floor.shadow)
  sendOne(instance, 'SetGlow', floor.glow)
}

/** Records the floor the instance booted with, without messaging it. */
export function initFloor(instance: UnityInstance, floor: Floor) {
  stateOf(instance).wanted = floor
}

/** The floor the instance boots with: the `shadow` and `glow` params Unity reads from the page URL. */
export function floorFromUrl(url: string): Floor {
  const params = new URL(url).searchParams
  return { shadow: params.get('shadow') !== 'off', glow: params.get('glow') !== 'off' }
}

/** Applies the page's floor choice; during a capture it is only recorded, and applied once the capture ends. */
export function setFloor(instance: UnityInstance, floor: Floor) {
  const state = stateOf(instance)
  state.wanted = floor
  if (state.captures === 0) send(instance, floor)
}

/** Runs a capture with the floor hidden, then restores the page's choice once the last capture in flight settles. */
export async function withFloorHidden<T>(instance: UnityInstance, capture: () => Promise<T>): Promise<T> {
  const state = stateOf(instance)
  if (state.captures === 0) send(instance, HIDDEN)
  state.captures++
  try {
    return await capture()
  } finally {
    state.captures--
    if (state.captures === 0) send(instance, state.wanted)
  }
}

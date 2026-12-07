import { EmoteDefinition, EmoteWithBlobs, WearableDefinition, WearableWithBlobs } from '@dcl/schemas'
import { fromBlobs } from '../config'
import { isEmote } from '../emote'

/**
 * Converts items with blobs into the base64-encoded definition JSONs that the renderer accepts via
 * AddBase64. The blobs become object URLs, local to this document, that Unity downloads like any
 * other content URL.
 */
export function blobsToBase64Definitions(itemsWithBlobs: (WearableWithBlobs | EmoteWithBlobs)[]): string[] {
  return fromBlobs(itemsWithBlobs).map(definitionToBase64)
}

function definitionToBase64(definition: WearableDefinition | EmoteDefinition): string {
  // btoa alone throws on code points above 0xFF, so encode as UTF-8 bytes first (the renderer
  // decodes with Encoding.UTF8.GetString).
  const bytes = new TextEncoder().encode(JSON.stringify(definition))
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

/** Inverse of `blobsToBase64Definitions`'s encoding; also decodes plain-ASCII base64 from other callers. @throws {DOMException|SyntaxError} on malformed base64 or invalid JSON. */
export function base64ToDefinition(base64: string): WearableDefinition | EmoteDefinition {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
  return JSON.parse(new TextDecoder().decode(bytes))
}

/** The emote among the base64 definitions, if any; the last one wins as in the Babylon config. */
export function findBase64Emote(base64s: string[]): EmoteDefinition | null {
  for (let index = base64s.length - 1; index >= 0; index--) {
    try {
      const definition = base64ToDefinition(base64s[index])
      if (isEmote(definition)) return definition
    } catch {
      // Malformed entries are the renderer's problem to report; they carry no emote for us.
    }
  }
  return null
}

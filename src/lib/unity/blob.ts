import { EmoteDefinition, EmoteWithBlobs, WearableDefinition, WearableWithBlobs } from '@dcl/schemas'
import { fromBlob } from '../config'
import { isEmote } from '../emote'

// Singleton by design: the page hosts exactly one preview instance. A second concurrent instance
// would revoke this one's object URLs.
let previousObjectUrls: string[] = []

/**
 * Converts items with blobs into the base64-encoded definition JSONs that the renderer accepts via
 * AddBase64. The blobs become object URLs, local to this document, that Unity downloads like any
 * other content URL.
 */
export function blobsToBase64Definitions(itemsWithBlobs: (WearableWithBlobs | EmoteWithBlobs)[]): string[] {
  // Revoke the previous update's URLs once, before converting this one's items: callers hot-swap
  // models repeatedly (e.g. the builder's live preview) and every stale URL would pin its GLB in
  // memory, while revoking per item would break the earlier items of the same update.
  for (const url of previousObjectUrls) {
    URL.revokeObjectURL(url)
  }
  previousObjectUrls = []

  return itemsWithBlobs.map((itemWithBlobs) => {
    const definition = fromBlob(itemWithBlobs)
    const representations =
      'emoteDataADR74' in definition ? definition.emoteDataADR74.representations : definition.data.representations
    for (const representation of representations) {
      previousObjectUrls.push(...representation.contents.map((content) => content.url))
    }
    return definitionToBase64(definition)
  })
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

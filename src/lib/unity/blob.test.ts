import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  BodyShape,
  EmoteCategory,
  EmoteDefinition,
  WearableCategory,
  WearableDefinition,
  WearableWithBlobs,
} from '@dcl/schemas'
import { base64ToDefinition, blobsToBase64Definitions, findBase64Emote } from './blob'

const encode = (definition: object) => {
  const bytes = new TextEncoder().encode(JSON.stringify(definition))
  return btoa(String.fromCharCode(...bytes))
}

const emote = (loop: boolean, name = 'Wave'): EmoteDefinition =>
  ({
    id: `emote-${name}`,
    name,
    description: '',
    image: '',
    thumbnail: '',
    i18n: [],
    emoteDataADR74: {
      category: EmoteCategory.DANCE,
      tags: [],
      loop,
      representations: [{ bodyShapes: [BodyShape.MALE], mainFile: 'emote.glb', contents: [] }],
    },
  }) as unknown as EmoteDefinition

const wearable: WearableDefinition = {
  id: 'wearable-1',
  name: 'Hat',
  description: '',
  image: '',
  thumbnail: '',
  i18n: [],
  data: {
    category: WearableCategory.HAT,
    tags: [],
    hides: [],
    replaces: [],
    representations: [
      { bodyShapes: [BodyShape.MALE], mainFile: 'hat.glb', contents: [], overrideHides: [], overrideReplaces: [] },
    ],
  },
} as unknown as WearableDefinition

describe('base64ToDefinition', () => {
  it('round-trips a UTF-8 encoded definition', () => {
    const definition = emote(true, 'Saludo 👋')
    expect(base64ToDefinition(encode(definition))).toEqual(definition)
  })

  it('decodes plain-ASCII base64 produced with btoa alone', () => {
    expect(base64ToDefinition(btoa(JSON.stringify(wearable)))).toEqual(wearable)
  })
})

describe('findBase64Emote', () => {
  it('returns the emote so the controller can honor its loop flag', () => {
    const found = findBase64Emote([encode(wearable), encode(emote(true))])
    expect(found?.emoteDataADR74.loop).toBe(true)
  })

  it('prefers the last emote when several are present', () => {
    const found = findBase64Emote([encode(emote(true, 'First')), encode(emote(false, 'Last'))])
    expect(found?.name).toBe('Last')
  })

  it('returns null when only wearables are present', () => {
    expect(findBase64Emote([encode(wearable)])).toBeNull()
  })

  it('skips malformed entries', () => {
    expect(findBase64Emote([encode(emote(false)), 'not-base64!!'])?.emoteDataADR74.loop).toBe(false)
  })
})

describe('blobsToBase64Definitions', () => {
  const originalCreate = URL.createObjectURL
  const originalRevoke = URL.revokeObjectURL
  let created: number
  let revoked: string[]

  const itemWithBlobs = (id: string, files: string[]): WearableWithBlobs =>
    ({
      ...wearable,
      id,
      data: {
        ...wearable.data,
        representations: [
          {
            ...wearable.data.representations[0],
            contents: files.map((key) => ({ key, blob: new Blob([key]) })),
          },
        ],
      },
    }) as unknown as WearableWithBlobs

  beforeEach(() => {
    created = 0
    revoked = []
    URL.createObjectURL = () => `blob:test/${created++}`
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url)
    }
  })

  afterEach(() => {
    blobsToBase64Definitions([])
    URL.createObjectURL = originalCreate
    URL.revokeObjectURL = originalRevoke
  })

  it('converts every item and keeps the earlier items of the same update alive', () => {
    const base64s = blobsToBase64Definitions([
      itemWithBlobs('first', ['first.glb', 'first.png']),
      itemWithBlobs('second', ['second.glb']),
    ])

    expect(base64s.map((base64) => base64ToDefinition(base64).id)).toEqual(['first', 'second'])
    expect(
      base64s.map((base64) =>
        (base64ToDefinition(base64) as WearableDefinition).data.representations[0].contents.map(
          (content) => content.url,
        ),
      ),
    ).toEqual([['blob:test/0', 'blob:test/1'], ['blob:test/2']])
    expect(revoked).toEqual([])
  })

  it('revokes the whole previous update on the next one', () => {
    blobsToBase64Definitions([itemWithBlobs('first', ['first.glb']), itemWithBlobs('second', ['second.glb'])])
    blobsToBase64Definitions([itemWithBlobs('third', ['third.glb'])])

    expect(revoked).toEqual(['blob:test/0', 'blob:test/1'])
  })
})

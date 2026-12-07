import { describe, expect, it, vi } from 'vitest'
import {
  BodyShape,
  EmoteCategory,
  EmoteWithBlobs,
  PreviewType,
  WearableCategory,
  WearableWithBlobs,
} from '@dcl/schemas'
import { createConfig } from './config'

vi.mock('./api/peer', () => ({
  peerApi: { fetchItems: vi.fn(async () => [[], []]) },
}))

const wearableWithBlobs = (id: string): WearableWithBlobs =>
  ({
    id,
    name: id,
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
        {
          bodyShapes: [BodyShape.MALE],
          mainFile: 'hat.glb',
          contents: [{ key: 'hat.glb', blob: new Blob(['hat']) }],
          overrideHides: [],
          overrideReplaces: [],
        },
      ],
    },
  }) as unknown as WearableWithBlobs

const emoteWithBlobs: EmoteWithBlobs = {
  id: 'emote',
  name: 'Wave',
  description: '',
  image: '',
  thumbnail: '',
  i18n: [],
  emoteDataADR74: {
    category: EmoteCategory.DANCE,
    tags: [],
    loop: false,
    representations: [
      {
        bodyShapes: [BodyShape.MALE],
        mainFile: 'emote.glb',
        contents: [{ key: 'emote.glb', blob: new Blob(['emote']) }],
      },
    ],
  },
} as unknown as EmoteWithBlobs

describe('createConfig with blobs', () => {
  it('wears every blob item on the full avatar', async () => {
    URL.createObjectURL = () => 'blob:test'
    const config = await createConfig({
      blobs: [wearableWithBlobs('hat-1'), wearableWithBlobs('hat-2'), emoteWithBlobs],
      bodyShape: BodyShape.MALE,
      disableDefaultWearables: true,
      disableFace: true,
    })

    expect(config.type).toBe(PreviewType.AVATAR)
    expect(config.wearables.map((wearable) => wearable.id)).toEqual(['hat-1', 'hat-2'])
    expect(config.item?.id).toBe('emote')
  })
})

describe('createConfig object URLs', () => {
  it('revokes the previous update object URLs on the next one', async () => {
    let created = 0
    const revoked: string[] = []
    URL.createObjectURL = () => `blob:test/${created++}`
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url)
    }
    const options = { blob: wearableWithBlobs('hat-1'), blobs: [emoteWithBlobs], disableDefaultWearables: true }

    await createConfig(options)
    revoked.length = 0
    await createConfig(options)

    expect(revoked).toEqual(['blob:test/0', 'blob:test/1'])
  })
})

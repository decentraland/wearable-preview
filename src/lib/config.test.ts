import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BodyShape,
  EmoteCategory,
  EmoteWithBlobs,
  PreviewType,
  Rarity,
  WearableCategory,
  WearableDefinition,
  WearableWithBlobs,
} from '@dcl/schemas'

const { fetchItems } = vi.hoisted(() => ({ fetchItems: vi.fn() }))
vi.mock('./api/peer', () => ({ peerApi: { fetchItems } }))
vi.mock('./sentry', () => ({ captureException: vi.fn() }))

const { createConfig } = await import('./config')

const EYEBROWS_URN = 'urn:decentraland:matic:collections-v2:0x0000000000000000000000000000000000000001:0'
const HAT_URN = 'urn:decentraland:matic:collections-v2:0x0000000000000000000000000000000000000002:0'
const CONTRACT_ADDRESS = '0x0000000000000000000000000000000000000003'
const DEFAULT_EYEBROWS_URN = 'urn:decentraland:off-chain:base-avatars:eyebrows_00'

function definition(id: string, category: WearableCategory, mainFile: string): WearableDefinition {
  return {
    id,
    name: id,
    description: '',
    image: '',
    thumbnail: `https://peer.example/${id}/thumbnail.png`,
    i18n: [],
    data: {
      category,
      tags: [],
      replaces: [],
      hides: [],
      representations: [BodyShape.MALE, BodyShape.FEMALE].map((bodyShape) => ({
        bodyShapes: [bodyShape],
        mainFile,
        contents: [{ key: mainFile, url: `https://peer.example/${id}/${mainFile}` }],
        overrideHides: [],
        overrideReplaces: [],
      })),
    },
  } as unknown as WearableDefinition
}

function definitionFor(urn: string): WearableDefinition {
  if (urn === EYEBROWS_URN) return definition(urn, WearableCategory.EYEBROWS, 'eyebrows.png')
  if (urn === HAT_URN || urn.endsWith(`${CONTRACT_ADDRESS}:0`)) return definition(urn, WearableCategory.HAT, 'hat.glb')
  if (urn === BodyShape.MALE) return definition(urn, WearableCategory.BODY_SHAPE, 'body.glb')
  return definition(urn, WearableCategory.HAT, 'default.glb')
}

describe('createConfig', () => {
  beforeEach(() => {
    fetchItems.mockReset().mockImplementation((urns: string[]) => Promise.resolve([urns.map(definitionFor), []]))
  })

  describe('when a single wearable is requested with the wearable type', () => {
    describe('and the wearable is texture-only, like eyebrows', () => {
      it('should preview it as a texture with its thumbnail instead of a 3D model', async () => {
        const config = await createConfig({ type: PreviewType.WEARABLE, urns: [EYEBROWS_URN] })

        expect(config.type).toBe(PreviewType.TEXTURE)
        expect(config.item?.id).toBe(EYEBROWS_URN)
        expect(config.background.image).toBe(`https://peer.example/${EYEBROWS_URN}/thumbnail.png`)
      })

      describe('and the wearable has a rarity', () => {
        beforeEach(() => {
          fetchItems.mockImplementation((urns: string[]) =>
            Promise.resolve([
              urns.map((urn) =>
                urn === EYEBROWS_URN
                  ? {
                      ...definitionFor(urn),
                      rarity: Rarity.EPIC,
                      collectionAddress: '0x0000000000000000000000000000000000000001',
                    }
                  : definitionFor(urn),
              ),
              [],
            ]),
          )
        })

        it('should paint the background with the rarity color, like a texture item', async () => {
          const config = await createConfig({ type: PreviewType.WEARABLE, urns: [EYEBROWS_URN] })

          expect(config.background.color).toBe(Rarity.getColor(Rarity.EPIC))
        })

        it('should keep a background color the caller asked for', async () => {
          const config = await createConfig({ type: PreviewType.WEARABLE, urns: [EYEBROWS_URN], background: 'ff0000' })

          expect(config.background.color).toBe('ff0000')
        })
      })

      describe('and a contract item is the item shown', () => {
        it('should keep previewing the contract item in 3D', async () => {
          const config = await createConfig({
            type: PreviewType.WEARABLE,
            urns: [EYEBROWS_URN],
            contractAddress: CONTRACT_ADDRESS,
            itemId: '0',
          })

          expect(config.item?.id).toMatch(new RegExp(`${CONTRACT_ADDRESS}:0$`))
          expect(config.type).toBe(PreviewType.WEARABLE)
          expect(config.background.image).toBe(`https://peer.example/${config.item?.id}/thumbnail.png`)
        })
      })
    })

    describe('and the requested wearable is not found', () => {
      const MISSING_URN = 'urn:decentraland:matic:collections-v2:0x0000000000000000000000000000000000000004:0'

      beforeEach(() => {
        fetchItems.mockImplementation((urns: string[]) =>
          Promise.resolve([
            urns
              .filter((urn) => urn !== MISSING_URN)
              .map((urn) =>
                urn === DEFAULT_EYEBROWS_URN
                  ? definition(urn, WearableCategory.EYEBROWS, 'eyebrows.png')
                  : definitionFor(urn),
              ),
            [],
          ]),
        )
      })

      it('should not preview the default eyebrows that took its place as a texture', async () => {
        const config = await createConfig({ type: PreviewType.WEARABLE, urns: [MISSING_URN] })

        expect(config.item?.id).toBe(DEFAULT_EYEBROWS_URN)
        expect(config.type).toBe(PreviewType.WEARABLE)
      })

      it('should still preview the default eyebrows as a texture when they are the requested wearable', async () => {
        const config = await createConfig({ type: PreviewType.WEARABLE, urns: [DEFAULT_EYEBROWS_URN] })

        expect(config.item?.id).toBe(DEFAULT_EYEBROWS_URN)
        expect(config.type).toBe(PreviewType.TEXTURE)
      })
    })

    describe('and the wearable has a model', () => {
      it('should preview it as a 3D wearable', async () => {
        const config = await createConfig({ type: PreviewType.WEARABLE, urns: [HAT_URN] })

        expect(config.type).toBe(PreviewType.WEARABLE)
        expect(config.item?.id).toBe(HAT_URN)
      })
    })
  })
})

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
  beforeEach(() => {
    fetchItems.mockReset().mockResolvedValue([[], []])
  })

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
  beforeEach(() => {
    fetchItems.mockReset().mockResolvedValue([[], []])
  })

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

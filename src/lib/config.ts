import {
  Avatar,
  BodyShape,
  EmoteDefinition,
  EmoteRepresentationWithBlobs,
  EmoteWithBlobs,
  isStandard,
  Network,
  PreviewCamera,
  PreviewConfig,
  PreviewEmote,
  PreviewOptions,
  PreviewProjection,
  PreviewType,
  Rarity,
  WearableDefinition,
  WearableRepresentationWithBlobs,
  WearableWithBlobs,
} from '@dcl/schemas'

import { config } from '../config'
import { nftApi } from './api/nft'
import { peerApi } from './api/peer'
import { captureException } from './sentry'
import { createMemo } from './cache'
import { colorToHex, formatHex } from './color'
import { isEmote, getRandomSocialEmoteAnimation } from './emote'
import { getWearableRepresentationOrDefault, hasWearableRepresentation, isTexture } from './representation'
import {
  getDefaultCategories,
  getDefaultWearableUrn,
  getBodyShape,
  getWearableByCategory,
  isWearable,
  getFacialFeatureCategories,
  getNonFacialFeatureCategories,
} from './wearable'
import { computeZoom, getZoom } from './zoom'

/** `blobs` carries several unpublished items as files; it arrives only by an UPDATE message. */
export type PreviewOptionsWithBlobs = PreviewOptions & {
  blobs?: (WearableWithBlobs | EmoteWithBlobs)[]
}

const DEFAULT_PROFILE = 'default'
const QUANTITY_OF_PARTS_ON_SHORTENED_ITEMS_URN = 6
const THIRD_PARTY_URN_ID = 'collections-thirdparty'
const MAPPED_THIRD_PARTY_ITEM_FULL_URN_PROPERTIES_LENGTH = 10

type URNData = {
  assetUrn: string
  tokenId?: string
  network?: string
  contractAddress?: string
}

function getTokenIdAndAssetUrn(completeUrn: string): URNData {
  const urnProperties = completeUrn.split(':')
  const urnPropertiesLength = urnProperties.length

  let result: URNData | undefined

  if (
    completeUrn.includes(THIRD_PARTY_URN_ID) &&
    urnPropertiesLength === MAPPED_THIRD_PARTY_ITEM_FULL_URN_PROPERTIES_LENGTH
  ) {
    result = {
      assetUrn: urnProperties.slice(0, 7).join(':'),
      tokenId: urnProperties[9],
      contractAddress: urnProperties[8],
      network: urnProperties[7],
    }
  } else if (
    !completeUrn.includes(THIRD_PARTY_URN_ID) &&
    urnPropertiesLength > QUANTITY_OF_PARTS_ON_SHORTENED_ITEMS_URN
  ) {
    result = { assetUrn: urnProperties.slice(0, -1).join(':'), tokenId: urnProperties[urnPropertiesLength - 1] }
  }

  return result ?? { assetUrn: completeUrn, tokenId: undefined }
}

async function fetchItem(urn: string, peerUrl: string) {
  const [wearables, emotes] = await fetchURNs([urn], peerUrl)

  if (wearables.length === 1) {
    return wearables[0]
  }

  if (emotes.length === 1) {
    return emotes[0]
  }

  throw new Error(`Could not find wearable or emote for urn="${urn}"`)
}

function parseBase64s(base64s: string[]): [WearableDefinition[], EmoteDefinition[]] {
  const parsed = base64s.map((base64) => JSON.parse(atob(base64)))
  const wearables = parsed.filter(isWearable)
  const emotes = parsed.filter(isEmote)
  return [wearables, emotes]
}

function isValidNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && !isNaN(value)
}

function isValidAddress(address: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/g.test(address)
}

function isValidCIDv1(entity: string): boolean {
  return /^baf[a-z2-7]{56}$/.test(entity)
}

export function sanitizeProfile(profile: string | null | undefined): {
  type: 'address' | 'entity'
  value: string
} | null {
  if (!profile) {
    return null
  }

  if (profile === DEFAULT_PROFILE) {
    return { type: 'address', value: profile }
  }

  // Accept numbered default profiles. Eg: default1, default2, etc
  if (profile.startsWith(DEFAULT_PROFILE)) {
    return isNaN(Number(profile.replace(DEFAULT_PROFILE, ''))) ? null : { type: 'address', value: profile }
  }

  if (isValidAddress(profile)) {
    return { type: 'address', value: profile }
  }

  // for now it only supports CIDv1
  if (isValidCIDv1(profile)) {
    return { type: 'entity', value: profile }
  }

  return null
}

async function fetchProfileWearables(profile: Avatar | null, peerUrl: string) {
  if (!profile) {
    return []
  }
  const [wearables] = await fetchURNs(profile.avatar.wearables, peerUrl)
  return wearables
}

async function fetchURNs(urns: string[], peerUrl: string): Promise<[WearableDefinition[], EmoteDefinition[]]> {
  if (urns.length === 0) {
    return [[], []]
  }

  const sanitizedAssetUrns = urns
    .map((urn: string) => urn.replace(/^dcl:\/\/base-avatars\//, 'urn:decentraland:off-chain:base-avatars:'))
    .map((urn: string) => getTokenIdAndAssetUrn(urn).assetUrn)

  return peerApi.fetchItems(sanitizedAssetUrns, peerUrl)
}

async function fetchURLs(urls: string[]): Promise<[WearableDefinition[], EmoteDefinition[]]> {
  if (urls.length === 0) {
    return [[], []]
  }
  const promises = urls.map((url) =>
    fetch(url)
      .then((resp) => resp.json())
      .catch(),
  )
  const results = await Promise.all(promises)

  const wearables = results.filter(isWearable)
  const emotes = results.filter(isEmote)
  return [wearables, emotes]
}

export const profileMemo = createMemo<Avatar | null>()
export async function fetchProfile(profile: string, peerUrl: string) {
  return profileMemo.memo(profile, async () => {
    if (profile === DEFAULT_PROFILE) {
      return null
    }
    const resp = await peerApi
      .fetchProfile(profile, peerUrl)
      .then((profile) => (profile && profile.avatars.length > 0 ? profile.avatars[0] : null))
      .catch((error: Error) => {
        console.log(`Failed to load profile="${profile}"`, error)
        captureException(error, { phase: 'fetchProfile', profile })
      })
    return resp || null
  })
}

export async function fetchProfileEntity(profile: string, peerUrl: string) {
  return profileMemo.memo(profile, async () => {
    const resp = await peerApi
      .fetchProfileEntity(profile, peerUrl)
      .then((profile) => (profile && profile.avatars.length > 0 ? profile.avatars[0] : null))
      .catch((error: Error) => {
        console.log(`Failed to load profile="${profile}"`, error)
        captureException(error, { phase: 'fetchProfileEntity', profile })
      })
    return resp || null
  })
}

export async function fetchItemFromContract(options: {
  contractAddress: string
  itemId?: string | null
  tokenId?: string | null
  peerUrl: string
  marketplaceServerUrl: string
}) {
  const { contractAddress, itemId, tokenId, peerUrl, marketplaceServerUrl } = options
  if (!itemId && !tokenId) {
    throw new Error(`You need to provide an itemId or a tokenId`)
  }

  const network = config.get('NETWORK')
  let urn = `urn:decentraland:${network}:collections-v2:${contractAddress}:${itemId}`
  if (!itemId && !tokenId) {
    throw new Error(`You must provide either tokenId or itemId`)
  } else if (!itemId && tokenId) {
    const nft = await nftApi.fetchNFT(contractAddress, tokenId, marketplaceServerUrl)
    urn =
      nft.network !== Network.ETHEREUM
        ? `urn:decentraland:${network}:collections-v2:${contractAddress}:${nft.itemId}`
        : nft.image.split('contents/')[1].split('/thumbnail')[0] // since the Ethereum collections have a different URN, we extract it from the image path
  }
  return fetchItem(urn, peerUrl)
}

async function fetchWearablesAndEmotes(
  profile: Avatar | null,
  urns: string[],
  urls: string[],
  base64s: string[],
  blobDefinitions: (WearableDefinition | EmoteDefinition)[],
  bodyShape: BodyShape,
  includeDefaultWearables: boolean,
  includeFacialFeatures: boolean,
  peerUrl: string,
): Promise<[WearableDefinition[], EmoteDefinition[]]> {
  // gather wearables from profile, urns, urls and base64s
  const [wearablesFromProfile, [wearablesFromURNs, emotesFromURNs], [wearablesFromURLs, emotesFromURLs]] =
    await Promise.all([
      fetchProfileWearables(profile, peerUrl),
      fetchURNs([bodyShape, ...urns], peerUrl),
      fetchURLs(urls),
    ])
  const [wearablesFromBase64, emotesFromBase64] = parseBase64s(base64s)
  const wearablesFromBlobs = blobDefinitions.filter(isWearable)
  const emotesFromBlobs = blobDefinitions.filter(isEmote)

  // merge wearables and emotes from all sources
  let wearables = [
    ...wearablesFromProfile,
    ...wearablesFromURNs,
    ...wearablesFromURLs,
    ...wearablesFromBase64,
    ...wearablesFromBlobs,
  ]
  const emotes = [...emotesFromURNs, ...emotesFromURLs, ...emotesFromBase64, ...emotesFromBlobs]

  // filter out wearables that don't have a representation for the body shape
  wearables = wearables.filter((wearable) => hasWearableRepresentation(wearable, bodyShape))
  // fill default categories
  const defaultWearableUrns: string[] = []
  const categories =
    includeDefaultWearables && includeFacialFeatures
      ? getDefaultCategories()
      : includeDefaultWearables
        ? getNonFacialFeatureCategories()
        : includeFacialFeatures
          ? getFacialFeatureCategories()
          : []
  for (const category of categories) {
    const wearable = getWearableByCategory(wearables, category)
    if (!wearable) {
      const urn = getDefaultWearableUrn(category, bodyShape)
      if (urn) {
        defaultWearableUrns.push(urn)
      } else {
        throw new Error(`Could not get default URN for category="${category}"`)
      }
    }
  }
  if (defaultWearableUrns.length > 0) {
    const [defaultWearables] = await fetchURNs(defaultWearableUrns, peerUrl)
    wearables = [...wearables, ...defaultWearables]
  }

  return [wearables, emotes]
}

/**
 * Whether a wearable is one of the default wearables added to fill an empty category, rather than
 * one the caller asked for (a default URN the caller requested explicitly is not a filler).
 */
function isDefaultFiller(wearable: WearableDefinition, urns: string[], bodyShape: BodyShape) {
  const id = wearable.id.toLowerCase()
  const isDefault = getDefaultCategories().some(
    (category) => getDefaultWearableUrn(category, bodyShape).toLowerCase() === id,
  )
  return isDefault && !urns.some((urn) => urn.toLowerCase() === id)
}

export async function createConfig(options: PreviewOptionsWithBlobs = {}): Promise<PreviewConfig> {
  const { contractAddress, tokenId, itemId } = options

  const peerUrl = options.peerUrl || config.get('PEER_URL')
  const marketplaceServerUrl =
    options.marketplaceServerUrl || options.nftServerUrl || config.get('MARKETPLACE_SERVER_URL')

  // load item to preview
  let itemPromise: Promise<WearableDefinition | EmoteDefinition | void> = Promise.resolve()
  if (contractAddress) {
    itemPromise = fetchItemFromContract({ contractAddress, tokenId, itemId, peerUrl, marketplaceServerUrl })
  }

  // load profile
  const sanitizedProfile = sanitizeProfile(options.profile)
  const profilePromise = sanitizedProfile
    ? sanitizedProfile.type === 'address'
      ? fetchProfile(sanitizedProfile.value, peerUrl)
      : fetchProfileEntity(sanitizedProfile.value, peerUrl)
    : Promise.resolve(null)

  // await promises
  const [item, profile] = await Promise.all([itemPromise, profilePromise] as const)

  // use body shape from options, default to the profile one, if no profile default to the wearable bodyShape, if none, default to male
  const bodyShape =
    options.bodyShape ||
    (profile && (profile.avatar.bodyShape as BodyShape)) ||
    (item && isWearable(item) ? getBodyShape(item) : BodyShape.MALE)

  // use colors from options, default to profile, if none, use default values
  const skin = formatHex(options.skin || (profile && colorToHex(profile.avatar.skin.color)) || 'cc9b76')
  const hair = formatHex(options.hair || (profile && colorToHex(profile.avatar.hair.color)) || '000000')
  const eyes = formatHex(options.eyes || (profile && colorToHex(profile.avatar.eyes.color)) || '000000')

  // merge urns from profile (if any) and extra urns
  const urns = [...(options.urns || [])]

  // urls to load wearables from
  const urls = options.urls || []

  // wearables passed as base64
  const base64s = options.base64s || []

  const blobs = fromBlobs([...(options.blob ? [options.blob] : []), ...(options.blobs || [])])
  const blob = options.blob ? blobs.shift()! : null

  let wearables: WearableDefinition[] = []
  let emotes: EmoteDefinition[] = []
  let zoom = 1.75
  let type = PreviewType.WEARABLE
  let background: PreviewConfig['background'] = {
    color: '#4b4852', // grey
    transparent: options.disableBackground === true,
  }

  // if loading multiple wearables (either from URNs or URLs), or if wearable is emote, render full avatar
  if (
    urns.length > 0 ||
    urls.length > 0 ||
    base64s.length > 0 ||
    blobs.length > 0 ||
    (item && isEmote(item)) ||
    options.profile
  ) {
    type = PreviewType.AVATAR
    const [allWearables, allEmotes] = await fetchWearablesAndEmotes(
      profile,
      urns,
      urls,
      base64s,
      blobs,
      bodyShape,
      !options.disableDefaultWearables && !profile?.avatar,
      !options.disableFace,
      peerUrl,
    )
    wearables = allWearables
    emotes = allEmotes
  }

  if (item) {
    zoom = wearables.length > 0 ? zoom : getZoom(item)
    if (isWearable(item)) {
      const representation = getWearableRepresentationOrDefault(item)
      if (isTexture(representation) && type !== PreviewType.AVATAR) {
        type = PreviewType.TEXTURE
      }
    }
    background = {
      ...background,
      image: item.thumbnail,
    }
    if (isStandard(item)) {
      const color = Rarity.getColor(item.rarity)
      background = {
        ...background,
        image: item.thumbnail,
        color,
      }
    }
  }

  let emote = options.disableDefaultEmotes || isEmote(item) ? null : options.emote ? options.emote : PreviewEmote.IDLE
  if (options.emote && Object.values(PreviewEmote).includes(options.emote)) {
    emote = options.emote
  }

  let camera = PreviewCamera.INTERACTIVE
  if (options.camera && Object.values(PreviewCamera).includes(options.camera)) {
    camera = options.camera
  }
  let projection = PreviewProjection.PERSPECTIVE
  if (options.projection && Object.values(PreviewProjection).includes(options.projection)) {
    projection = options.projection
  }
  const autoRotateSpeed =
    typeof options.autoRotateSpeed === 'number' && !isNaN(options.autoRotateSpeed) ? options.autoRotateSpeed : 0.2
  const centerBoundingBox = !options.disableAutoCenter

  // wheel options
  let wheelZoom = 1
  let wheelPrecision = 100
  let wheelStart = 50
  if (isNumber(options.wheelZoom)) {
    wheelZoom = Math.max(options.wheelZoom!, 1) // min value 1
  }
  if (isNumber(options.wheelPrecision)) {
    wheelPrecision = Math.max(options.wheelPrecision!, 1) // min value 1
  }
  if (isNumber(options.wheelStart)) {
    wheelStart = 100 - Math.min(Math.max(options.wheelStart!, 0), 100) // value between 0 and 100
  }

  // custom background color
  if (options.background) {
    background.color = options.background
  }

  let cameraX = 0
  let cameraY = 0
  let cameraZ = 0
  switch (type) {
    case PreviewType.WEARABLE: {
      cameraX = -2
      cameraY = 2
      cameraZ = 2
      break
    }
    case PreviewType.AVATAR: {
      cameraX = 0
      cameraY = 1
      cameraZ = 3.5
      break
    }
  }

  if (isValidNumber(options.cameraX)) {
    cameraX = options.cameraX
  }
  if (isValidNumber(options.cameraY)) {
    cameraY = options.cameraY
  }
  if (isValidNumber(options.cameraZ)) {
    cameraZ = options.cameraZ
  }

  let customWearable: WearableDefinition | null = null

  /* When sending a fixed type wearable,
   * have to verify if the user is not sending more than one custom wearable
   * by default is fetched a baseBodyShape wearable
   * wearables[0] = { id: "urn:...:BaseMale" }
   */
  if (options?.type === PreviewType.WEARABLE && wearables.length >= 2) {
    customWearable = wearables[1]
    // A texture-only wearable (eyes, eyebrows, mouth) has no model to render on its own: preview it
    // as a texture, with its thumbnail and rarity color, like any texture item, instead of failing the
    // 3D render. Only when it is the item shown: a contract item or a blob takes precedence below.
    // And only when it was requested: if the requested URN wasn't found, wearables[1] is the default
    // eyebrows that filled its place, and showing them would hide that the item is missing.
    if (
      !item &&
      !blob &&
      !isDefaultFiller(customWearable, urns, bodyShape) &&
      isTexture(getWearableRepresentationOrDefault(customWearable, bodyShape))
    ) {
      type = PreviewType.TEXTURE
      background = {
        ...background,
        image: customWearable.thumbnail,
        // a background color the caller asked for wins over the rarity color, as it does for items
        ...(!options.background && isStandard(customWearable) ? { color: Rarity.getColor(customWearable.rarity) } : {}),
      }
    } else {
      type = options.type
    }
  }

  // the zoom scale values is used to achieve extra zoom. It was implemented as a separate option to don't break the behavior of the zoom property. By default is 1 and it makes no change to the regular zoom.
  const zoomScale =
    typeof options.zoomScale !== 'number' || isNaN(options.zoomScale) || options.zoomScale <= 0 ? 1 : options.zoomScale
  // Use provided socialEmote, or auto-detect from blockchain data if item is a social emote
  const socialEmote = options.socialEmote ?? getRandomSocialEmoteAnimation(isEmote(item) ? item : null) ?? undefined

  return {
    // item is the most important prop, if not preset we use the blob prop, and if none, we use the last emote from the list (if any)
    item: item ?? blob ?? customWearable ?? emotes.pop(),
    wearables,
    bodyShape,
    forceRender: profile?.avatar.forceRender || [],
    skin,
    hair,
    eyes,
    type,
    background,
    face: options.disableFace !== false,
    emote,
    camera,
    projection,
    autoRotateSpeed: options.disableAutoRotate ? 0 : autoRotateSpeed,
    centerBoundingBox,
    offsetX: options.offsetX || 0,
    offsetY: options.offsetY || 0,
    offsetZ: options.offsetZ || 0,
    cameraX,
    cameraY,
    cameraZ,
    zoom: (typeof options.zoom === 'number' ? computeZoom(options.zoom) : zoom) * zoomScale,
    wheelZoom,
    wheelPrecision,
    wheelStart,
    fadeEffect: !options.disableFadeEffect,
    showSceneBoundaries: !!options.showSceneBoundaries,
    showThumbnailBoundaries: !!options.showThumbnailBoundaries,
    panning: !!options.panning,
    lockAlpha: !!options.lockAlpha,
    lockBeta: !!options.lockBeta,
    lockRadius: !!options.lockRadius,
    socialEmote,
  }
}

function isNumber(value: number | null | undefined): boolean {
  return typeof value === 'number' && !isNaN(value)
}

function fromBlobRepresentation<T extends WearableRepresentationWithBlobs | EmoteRepresentationWithBlobs>(
  representation: T,
) {
  return {
    ...representation,
    contents: representation.contents.map((content) => ({
      key: content.key,
      url: URL.createObjectURL(content.blob),
    })),
  }
}

// Singleton by design: the page hosts exactly one preview, on one renderer. A second concurrent
// instance would revoke this one's object URLs.
let previousObjectUrls: string[] = []

/**
 * Converts one update's items with blobs. Revokes the previous
 * update's object URLs first: every stale URL pins its files in memory, and revoking per item would
 * break the earlier items of the same update.
 */
export function fromBlobs(
  itemsWithBlobs: (WearableWithBlobs | EmoteWithBlobs)[],
): (WearableDefinition | EmoteDefinition)[] {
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
    return definition
  })
}

export function fromBlob(itemWithBlobs: WearableWithBlobs | EmoteWithBlobs): WearableDefinition | EmoteDefinition {
  if ('emoteDataADR74' in itemWithBlobs) {
    return {
      ...itemWithBlobs,
      emoteDataADR74: {
        ...itemWithBlobs.emoteDataADR74,
        representations: itemWithBlobs.emoteDataADR74.representations.map(fromBlobRepresentation),
      },
    }
  }

  return {
    ...itemWithBlobs,
    data: {
      ...itemWithBlobs.data,
      representations: itemWithBlobs.data.representations.map(fromBlobRepresentation),
    },
  }
}

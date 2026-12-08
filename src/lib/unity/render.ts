import { IPreviewController, PreviewEmote } from '@dcl/schemas'
import { UnityPreviewConfig } from '../../hooks/useUnityConfig'
import { captureException } from '../sentry'
import { isEmote } from '../emote'
import { getSpringBoneParamsFromMetadata, isWearable } from '../wearable'
import { loadUnityInstance } from './loader'
import { watchAudioReady } from './audio'
import { createSceneController } from './scene'
import { floorFromUrl, initFloor } from './floor'
import { createEmoteController } from './emote'
import { createPhysicsController } from './physics'

export interface UnityInstance {
  SendMessage: (objectName: string, methodName: string, value: string) => void
  Quit?: () => void
  SetFullscreen?: (fullscreen: boolean) => void
  Module?: {
    canvas: HTMLCanvasElement
    SetFullscreen: (fullscreen: boolean) => void
  }
}

type RendererBuildConfig = {
  dataUrl: string
  frameworkUrl: string
  codeUrl: string
  symbolUrl: string
}

const COMPRESSED_RENDERER_BUILD: RendererBuildConfig = {
  dataUrl: '/unity/Build/avatar-preview-renderer.data.br',
  frameworkUrl: '/unity/Build/avatar-preview-renderer.framework.js.br',
  codeUrl: '/unity/Build/avatar-preview-renderer.wasm.br',
  symbolUrl: '/unity/Build/avatar-preview-renderer.symbols.json.br',
}

const UNCOMPRESSED_RENDERER_BUILD: RendererBuildConfig = {
  dataUrl: '/unity/Build/avatar-preview-renderer.data',
  frameworkUrl: '/unity/Build/avatar-preview-renderer.framework.js',
  codeUrl: '/unity/Build/avatar-preview-renderer.wasm',
  symbolUrl: '/unity/Build/avatar-preview-renderer.symbols.json',
}

// TEMP(QA): load the renderer from the unity-explorer #10757 Vercel preview. Revert before merging.
const QA_RENDERER_BASE = 'https://unity-explorer-kofuihqjn-decentraland1.vercel.app/Build'
const QA_RENDERER_BUILD: RendererBuildConfig = {
  dataUrl: `${QA_RENDERER_BASE}/avatar-preview-renderer.data`,
  frameworkUrl: `${QA_RENDERER_BASE}/avatar-preview-renderer.framework.js`,
  codeUrl: `${QA_RENDERER_BASE}/avatar-preview-renderer.wasm`,
  symbolUrl: `${QA_RENDERER_BASE}/avatar-preview-renderer.symbols.json`,
}

function getRendererBuildConfig(): RendererBuildConfig {
  return QA_RENDERER_BUILD
  if (process.env.NODE_ENV !== 'production' && import.meta.env.VITE_RENDERER_USE_UNCOMPRESSED === 'true') {
    console.log('[UNITY] Using uncompressed renderer build')
    return UNCOMPRESSED_RENDERER_BUILD
  }

  return COMPRESSED_RENDERER_BUILD
}

/**
 * Initializes Unity and creates the scene with the given configuration
 * @param canvas The canvas element where Unity will render
 * @param config The configuration for the preview (wearables, emote, etc.)
 */
export async function render(
  canvas: HTMLCanvasElement,
  config?: UnityPreviewConfig,
): Promise<IPreviewController & { unity: UnityInstance }> {
  let instance: UnityInstance | null = null

  try {
    const buildConfig = getRendererBuildConfig()

    // Initialize Unity instance
    watchAudioReady()
    instance = (await loadUnityInstance(
      canvas,
      `${QA_RENDERER_BASE}/avatar-preview-renderer.loader.js`,
      buildConfig.dataUrl,
      buildConfig.frameworkUrl,
      buildConfig.codeUrl,
      buildConfig.symbolUrl,
      '/emotes',
      'Decentraland',
      'AvatarPreviewRenderer',
      '2.2.2',
      true,
      [],
    )) as UnityInstance

    if (!instance) {
      throw new Error('Failed to load Unity instance')
    }

    const emoteDefinition = config?.itemDefinition && isEmote(config.itemDefinition) ? config.itemDefinition : null
    const socialEmote = config?.socialEmote || undefined
    const previewEmote = (config?.emote as PreviewEmote) || null

    initFloor(instance, floorFromUrl(window.location.href))
    const sceneController = createSceneController(instance)
    const emoteController = createEmoteController(instance, emoteDefinition, socialEmote, previewEmote)
    const physicsController = createPhysicsController(instance)

    // Apply spring bone params from wearable metadata if available (standalone preview)
    if (config?.itemDefinition && config.bodyShape && isWearable(config.itemDefinition)) {
      const springBonesParams = getSpringBoneParamsFromMetadata(config.itemDefinition, config.bodyShape)
      if (springBonesParams) {
        physicsController.setSpringBonesParams(config.itemDefinition.id, springBonesParams)
      }
    }

    return {
      scene: sceneController,
      emote: emoteController,
      physics: physicsController,
      unity: instance,
    }
  } catch (error) {
    console.error('Unity render failed:', error)
    if (instance?.Quit) {
      try {
        instance.Quit()
      } catch (e) {
        console.error('Error quitting Unity instance:', e)
        captureException(e, { phase: 'unityQuit' })
      }
    }
    throw error
  }
}

import equal from 'fast-deep-equal'
import { PreviewMessagePayload, PreviewMessageType } from '@dcl/schemas'
import { PreviewOptionsWithBlobs } from '../lib/config'
import { useMessage } from './useMessage'
import { useState } from 'react'

export const useOverrides = () => {
  const [overrides, setOverrides] = useState<PreviewOptionsWithBlobs>({})

  // receive message from parent window to update options
  useMessage((event) => {
    if (
      event.data &&
      event.data.type === PreviewMessageType.UPDATE &&
      typeof event.data.payload === 'object' &&
      typeof event.data.payload.options === 'object'
    ) {
      const options: PreviewOptionsWithBlobs = (event.data.payload as PreviewMessagePayload<PreviewMessageType.UPDATE>)
        .options
      // Blobs are cloned into new objects on every message and deep-equal treats any two as equal, so
      // an update carrying files always applies; the parent sends one only when its files change.
      if (options.blob || options.blobs || !equal(overrides, options)) {
        setOverrides(options)
      }
    }
  })

  return overrides
}

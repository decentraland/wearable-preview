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
      if (!equal(overrides, options)) {
        setOverrides(options)
      }
    }
  })

  return overrides
}

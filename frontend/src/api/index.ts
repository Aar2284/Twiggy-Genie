import { missingApiBaseUrl, usesMocks } from '../config'
import { createLiveClient } from './client'
import { createMockClient } from './mockClient'

export const api = usesMocks ? createMockClient() : createLiveClient()
export { missingApiBaseUrl, usesMocks }

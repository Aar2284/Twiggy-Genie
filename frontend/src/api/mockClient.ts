import type { ApiClient } from './client'

export function createMockClient(): ApiClient {
  return {
    async health() {
      return { status: 'ok', db: 'ok', version: 'mock', time: new Date().toISOString() }
    },
  }
}

export interface ApiClient {
  health(): Promise<{ status: string; db: string; version: string; time: string }>
}

export function createLiveClient(): ApiClient {
  return {
    async health() {
      throw new Error('Live client will be implemented in Phase F1')
    },
  }
}

export interface ParsedSSEEvent {
  event: string
  data: unknown
  id?: string
}

export async function streamSSE(
  _path: string,
  _options: RequestInit = {},
  _onEvent: (event: ParsedSSEEvent) => void,
  _signal?: AbortSignal,
): Promise<void> {
  throw new Error('SSE parser will be implemented in Phase F1')
}

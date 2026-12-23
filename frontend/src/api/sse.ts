import { API_BASE_URL } from '../config'
import { ApiError, getStoredToken, notifyUnauthorized, parseErrorResponse } from './http'

export interface ParsedSSEEvent<T = unknown> {
  event: string
  data: T
  id?: string
}

export interface StreamSSEOptions {
  method?: string
  body?: unknown
  signal?: AbortSignal
  token?: string | null
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === 'AbortError'
    : error instanceof Error && error.name === 'AbortError'
}

export function parseSSEFrame(frame: string): ParsedSSEEvent | null {
  const lines = frame.split(/\r?\n/)
  let event = 'message'
  let id: string | undefined
  const dataLines: string[] = []
  for (const line of lines) {
    if (!line || line.startsWith(':')) continue
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') event = value
    else if (field === 'data') dataLines.push(value)
    else if (field === 'id') id = value
  }
  if (dataLines.length === 0) return null
  let data: unknown
  try {
    data = JSON.parse(dataLines.join('\n'))
  } catch {
    return null
  }
  const parsed: ParsedSSEEvent = { event, data }
  if (id !== undefined) parsed.id = id
  return parsed
}

export async function streamSSE<T = unknown>(
  path: string,
  options: StreamSSEOptions,
  onEvent: (event: ParsedSSEEvent<T>) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!API_BASE_URL) {
    throw new ApiError('CONFIG_ERROR', 'VITE_API_BASE_URL is not configured', 0)
  }
  const effectiveSignal = signal ?? options.signal
  const token = options.token !== undefined ? options.token : getStoredToken()
  const headers: Record<string, string> = { Accept: 'text/event-stream' }
  const method = options.method ?? (options.body !== undefined ? 'POST' : 'GET')
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'omit',
      mode: 'cors',
      signal: effectiveSignal,
    })
  } catch (error) {
    if (isAbortError(error)) return
    throw new ApiError('NETWORK_ERROR', 'Cannot reach Twiggy API — check your connection.', 0)
  }

  if (!response.ok) {
    const apiError = await parseErrorResponse(response)
    if (response.status === 401) notifyUnauthorized(path)
    throw apiError
  }
  if (!response.body) {
    throw new ApiError('STREAM_ERROR', 'Response body is not readable', 0)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const dispatchFrame = (frame: string) => {
    const parsed = parseSSEFrame(frame)
    if (parsed) onEvent(parsed as ParsedSSEEvent<T>)
  }
  const drain = (flush = false) => {
    while (true) {
      const match = /\r?\n\r?\n/.exec(buffer)
      if (!match || match.index === undefined) break
      const frame = buffer.slice(0, match.index)
      buffer = buffer.slice(match.index + match[0].length)
      dispatchFrame(frame)
    }
    if (flush) {
      const rest = buffer.trim()
      buffer = ''
      if (rest) dispatchFrame(rest)
    }
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      drain()
    }
    buffer += decoder.decode()
    drain(true)
  } catch (error) {
    if (isAbortError(error)) return
    if (error instanceof ApiError) throw error
    throw new ApiError('NETWORK_ERROR', 'Stream interrupted — check your connection.', 0)
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // Stream already closed.
    }
  }
}

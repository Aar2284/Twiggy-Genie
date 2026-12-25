import { API_BASE_URL } from '../config'
import type { ApiErrorShape } from '../types/contract'

export const TOKEN_STORAGE_KEY = 'twiggy_token'
export const UNAUTHORIZED_EVENT = 'twiggy:unauthorized'

export class ApiError extends Error {
  code: string
  status: number
  details: Record<string, unknown>

  constructor(code: string, message: string, status = 0, details: Record<string, unknown> = {}) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.details = details
  }
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token)
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY)
    }
  } catch {
    // Storage can be unavailable in private modes; auth state still lives in memory.
  }
}

export function clearStoredToken(): void {
  setStoredToken(null)
}

const PUBLIC_PATHS = ['/api/auth/login', '/api/auth/signup', '/api/eval/token']

function isPublicPath(path: string): boolean {
  const pathname = path.split('?')[0]
  return PUBLIC_PATHS.some((item) => pathname === item)
}

export function notifyUnauthorized(path: string): void {
  if (isPublicPath(path)) return
  clearStoredToken()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
  }
}

export interface RequestOptions {
  signal?: AbortSignal
  token?: string | null
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === 'AbortError'
    : error instanceof Error && error.name === 'AbortError'
}

export async function parseErrorResponse(response: Response): Promise<ApiError> {
  let payload: Partial<ApiErrorShape> | null = null
  try {
    payload = (await response.json()) as ApiErrorShape
  } catch {
    payload = null
  }
  const error = payload?.error
  return new ApiError(
    error?.code ?? `HTTP_${response.status}`,
    error?.message ?? `Request failed with status ${response.status}`,
    response.status,
    error?.details ?? {},
  )
}

export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<T> {
  if (!API_BASE_URL) {
    throw new ApiError('CONFIG_ERROR', 'VITE_API_BASE_URL is not configured', 0)
  }
  const token = options.token !== undefined ? options.token : getStoredToken()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
      mode: 'cors',
      signal: options.signal,
    })
  } catch (error) {
    if (isAbortError(error)) throw error
    throw new ApiError('NETWORK_ERROR', 'Cannot reach Twiggy API — check your connection.', 0)
  }

  if (!response.ok) {
    const apiError = await parseErrorResponse(response)
    if (response.status === 401) notifyUnauthorized(path)
    throw apiError
  }
  if (response.status === 204) return undefined as T
  const text = await response.text()
  if (!text) return undefined as T
  return JSON.parse(text) as T
}

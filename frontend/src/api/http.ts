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

export async function request<T>(_path: string, _options: RequestInit = {}): Promise<T> {
  throw new ApiError('NOT_IMPLEMENTED', 'API client will be implemented in Phase F1')
}

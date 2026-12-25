import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadHttp() {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test')
  vi.resetModules()
  return import('../src/api/http')
}

function mockResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as Response
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('http request auth plumbing', () => {
  it('attaches bearer token and parses JSON responses', async () => {
    window.localStorage.setItem('twiggy_token', 'stored-token')
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, { user: { id: 'u1' } }))
    vi.stubGlobal('fetch', fetchMock)
    const { request } = await loadHttp()
    const result = await request<{ user: { id: string } }>('GET', '/api/auth/me')
    expect(result.user.id).toBe('u1')
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://api.test/api/auth/me')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer stored-token')
    expect(init.credentials).toBe('omit')
  })

  it('clears token and emits unauthorized on private 401', async () => {
    window.localStorage.setItem('twiggy_token', 'stored-token')
    const unauthorized = vi.fn()
    window.addEventListener('twiggy:unauthorized', unauthorized)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Invalid token', details: {} } }),
      ),
    )
    const { request } = await loadHttp()
    await expect(request('GET', '/api/cart')).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 })
    expect(window.localStorage.getItem('twiggy_token')).toBeNull()
    expect(unauthorized).toHaveBeenCalledTimes(1)
    window.removeEventListener('twiggy:unauthorized', unauthorized)
  })

  it('does not emit unauthorized for login 401', async () => {
    window.localStorage.setItem('twiggy_token', 'stored-token')
    const unauthorized = vi.fn()
    window.addEventListener('twiggy:unauthorized', unauthorized)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Invalid email or password', details: {} } }),
      ),
    )
    const { request } = await loadHttp()
    await expect(request('POST', '/api/auth/login', { email: 'a@b.com', password: 'x' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
    expect(window.localStorage.getItem('twiggy_token')).toBe('stored-token')
    expect(unauthorized).not.toHaveBeenCalled()
    window.removeEventListener('twiggy:unauthorized', unauthorized)
  })
})

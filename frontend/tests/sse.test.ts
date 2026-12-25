// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadSse() {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test')
  vi.resetModules()
  return import('../src/api/sse')
}

function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Response(body, { status, headers: { 'Content-Type': 'text/event-stream' } })
}

function jsonResponse(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('parseSSEFrame', () => {
  it('parses event, data and id and ignores comments', async () => {
    const { parseSSEFrame } = await loadSse()
    const parsed = parseSSEFrame(': ping\nid: 42\nevent: token\ndata: {"delta":"Hi"}')
    expect(parsed).toEqual({ event: 'token', data: { delta: 'Hi' }, id: '42' })
  })

  it('joins multi-line data and tolerates CRLF', async () => {
    const { parseSSEFrame } = await loadSse()
    const parsed = parseSSEFrame('event: preview\r\ndata: {"a":\r\ndata: 1}')
    expect(parsed).toEqual({ event: 'preview', data: { a: 1 } })
  })

  it('returns null for malformed or data-less frames', async () => {
    const { parseSSEFrame } = await loadSse()
    expect(parseSSEFrame('event: token')).toBeNull()
    expect(parseSSEFrame('data: not-json')).toBeNull()
  })
})

describe('streamSSE', () => {
  it('streams events split across chunks with auth and JSON body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      sseResponse([
        'ev',
        'ent: token\ndata: {"delta":"H',
        'i"}\n\n: ping\n\nevent: done\r\ndata: {"ok":true}\r\n\r\n',
      ]),
    )
    vi.stubGlobal('fetch', fetchMock)
    const { streamSSE } = await loadSse()
    const events: Array<{ event: string; data: unknown; id?: string }> = []

    await streamSSE(
      '/api/chat/stream',
      { method: 'POST', body: { message: 'hi' }, token: 'tok-123' },
      (event) => events.push(event),
    )

    expect(events).toEqual([
      { event: 'token', data: { delta: 'Hi' } },
      { event: 'done', data: { ok: true } },
    ])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://api.test/api/chat/stream')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('omit')
    expect(init.mode).toBe('cors')
    const headers = init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer tok-123')
    expect(headers.Accept).toBe('text/event-stream')
    expect(headers['Content-Type']).toBe('application/json')
    expect(init.body).toBe('{"message":"hi"}')
  })

  it('rejects non-2xx before streaming with the contract error shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ error: { code: 'CART_EMPTY', message: 'Cart is empty', details: { a: 1 } } }, 409),
      ),
    )
    const { streamSSE } = await loadSse()
    const onEvent = vi.fn()
    await expect(
      streamSSE('/api/chat/stream', { method: 'POST', body: { message: 'hi' }, token: 't' }, onEvent),
    ).rejects.toMatchObject({
      code: 'CART_EMPTY',
      message: 'Cart is empty',
      status: 409,
      details: { a: 1 },
    })
    expect(onEvent).not.toHaveBeenCalled()
  })

  it('returns a friendly network error when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const { streamSSE } = await loadSse()
    await expect(
      streamSSE('/api/chat/stream', { method: 'POST', body: { message: 'hi' }, token: 't' }, vi.fn()),
    ).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: 'Cannot reach Twiggy API — check your connection.',
    })
  })

  it('ignores AbortError cleanly', async () => {
    const abort = new Error('Aborted')
    abort.name = 'AbortError'
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort))
    const { streamSSE } = await loadSse()
    await expect(
      streamSSE('/api/chat/stream', { method: 'POST', body: { message: 'hi' }, token: 't' }, vi.fn()),
    ).resolves.toBeUndefined()
  })
})

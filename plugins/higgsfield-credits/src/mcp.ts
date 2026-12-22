// The smallest MCP client that can call one tool over streamable HTTP.
import { SignedOutError } from './errors'

export const MCP_URL = 'https://mcp.higgsfield.ai/mcp'
const PROTOCOL = '2025-06-18'
const TIMEOUT_MS = 20_000

interface RpcAnswer {
  id?: number
  result?: unknown
  error?: { message?: string }
}

// A server may answer with JSON or an event stream; a stream can stay open after our answer.
async function readAnswer(response: Response, id: number): Promise<RpcAnswer> {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) {
    return (await response.json()) as RpcAnswer
  }
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      buffer = (buffer + (done ? '\n\n' : decoder.decode(value, { stream: true }))).replace(/\r\n/g, '\n')
      const events = buffer.split('\n\n')
      buffer = events.pop()!
      for (const event of events) {
        const data = event
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n')
        if (!data) continue
        const message = JSON.parse(data) as RpcAnswer
        if (message.id === id) return message
      }
      if (done) throw new Error('Higgsfield closed the connection without answering.')
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

export async function callTool(accessToken: string, name: string): Promise<unknown> {
  let session: string | null = null
  let protocol: string | null = null

  async function post(body: { id?: number; method: string; params?: unknown }): Promise<unknown> {
    const response = await fetch(MCP_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(session ? { 'mcp-session-id': session } : {}),
        ...(protocol ? { 'mcp-protocol-version': protocol } : {})
      },
      body: JSON.stringify({ jsonrpc: '2.0', ...body }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 401) throw new SignedOutError()
      throw new Error(`Higgsfield answered with HTTP ${response.status}.`)
    }
    session = response.headers.get('mcp-session-id') ?? session
    if (body.id === undefined) {
      await response.body?.cancel()
      return null
    }
    const answer = await readAnswer(response, body.id)
    if (answer.error) throw new Error(`Higgsfield: ${answer.error.message ?? 'unknown error'}`)
    return answer.result
  }

  const hello = (await post({
    id: 1,
    method: 'initialize',
    params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'orca-higgsfield-credits', version: '0.5.0' } }
  })) as { protocolVersion?: string } | null
  protocol = hello?.protocolVersion ?? PROTOCOL
  await post({ method: 'notifications/initialized' })
  const result = (await post({ id: 2, method: 'tools/call', params: { name, arguments: {} } })) as { isError?: boolean } | null
  if (result?.isError) throw new Error("Higgsfield couldn't read your balance.")
  return result
}

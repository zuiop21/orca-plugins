// Runs the real worker, including its loopback sign-in, with Higgsfield's side of `fetch` faked.
import { afterEach, assert, beforeEach, mockHost, mountWorker, test, type MockHost, type TestWorker } from 'orca/testing'
import * as main from './worker'

const realFetch = globalThis.fetch
let worker: TestWorker | undefined
let credits = 100
let validToken = 'good'
let refreshWorks = true
let online = true
let stream = false
let requests: string[] = []

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

beforeEach(() => {
  credits = 100
  validToken = 'good'
  refreshWorks = online = true
  stream = false
  requests = []
  globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input)
    if (url.startsWith('http://127.0.0.1')) return realFetch(input, init)
    if (!online) throw new TypeError('fetch failed')
    if (url.endsWith('/oauth/register')) {
      requests.push('register')
      return json({ client_id: 'client' }, 201)
    }
    if (url.endsWith('/oauth/token')) {
      const body = init.body as URLSearchParams
      requests.push(body.get('grant_type')!)
      if (body.get('grant_type') === 'refresh_token' && !refreshWorks) return json({ error: 'invalid_grant' }, 400)
      return json({ access_token: validToken, refresh_token: 'r2', expires_in: 3600 })
    }
    if (url.endsWith('/token/revoke')) {
      requests.push('revoke')
      return json({})
    }
    const headers = init.headers as Record<string, string>
    if (headers.authorization !== `Bearer ${validToken}`) return json({ error: 'Unauthorized' }, 401)
    const call = JSON.parse(String(init.body))
    if (call.method === 'initialize') return json({ id: call.id, result: { protocolVersion: '2025-06-18' } }, 200, { 'mcp-session-id': 's1' })
    assert.equal(headers['mcp-session-id'], 's1')
    if (call.id === undefined) return new Response(null, { status: 202 })
    assert.equal(call.params.name, 'balance')
    requests.push('balance')
    const answer = { jsonrpc: '2.0', id: call.id, result: { content: [{ type: 'text', text: JSON.stringify({ credits, subscription_plan_type: 'plus' }) }] } }
    if (!stream) return json(answer)
    // Split mid-message and never closed, as a real event stream may be.
    const bytes = new TextEncoder().encode(`event: message\r\ndata: ${JSON.stringify(answer)}\r\n\r\n`)
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, 30))
        controller.enqueue(bytes.slice(30))
      }
    })
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
  }) as typeof fetch
})

afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  globalThis.fetch = realFetch
})

const session = (accessToken = 'good', expiresAt = Date.now() + 3_600_000): Record<string, string> => ({
  clientId: 'client',
  session: JSON.stringify({ clientId: 'client', accessToken, refreshToken: 'r1', expiresAt })
})

const capabilities = ['storage:own', 'secrets:own', 'workspace:write']
const item = (host: MockHost, id = 'credits'): Record<string, unknown> =>
  Object.assign({}, ...host.callsOf('statusBar.update').map((c) => c as { params: Record<string, unknown> }).map((c) => c.params ?? c).filter((p) => p.id === id))

async function until(check: () => boolean): Promise<void> {
  const end = Date.now() + 3000
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting')
    await new Promise((r) => setTimeout(r, 10))
  }
}

async function start(secrets: Record<string, string> = {}): Promise<MockHost> {
  const host = mockHost({ capabilities, secrets })
  worker = await mountWorker(main, { host })
  return host
}

test('shows credits, and a click reads them again', async () => {
  const host = await start(session())
  await until(() => item(host).text === '100 credits')
  assert.equal(item(host).tone, 'neutral')
  // No background reads: only the one at start until someone asks.
  assert.deepEqual(requests, ['balance'])
  credits = 15
  await worker!.command('refresh')
  assert.equal(item(host).text, '15 credits')
  assert.equal(item(host, 'refresh').visible, true)
  assert.equal(item(host, 'refresh').tone, 'neutral')
  assert.ok(host.callsOf('statusBar.update').some((c) => JSON.stringify(c).includes('Refreshing')))
  assert.equal(item(host).tone, 'warning')
  assert.match(String(item(host).tooltip), /^15 Higgsfield credits left/)
  assert.deepEqual(worker!.refusals, [])
})

test('reads an event stream that stays open', async () => {
  stream = true
  const host = await start(session())
  await until(() => item(host).text === '100 credits')
})

test('signs in through the browser, then shows credits', async () => {
  const host = await start()
  await until(() => item(host).text === 'sign in')
  let forged = 0
  main.deps.openBrowser = (url) => {
    const asked = new URL(url).searchParams
    const back = new URL(asked.get('redirect_uri')!)
    void (async () => {
      forged = (await realFetch(`${back}?code=evil&state=wrong`)).status
      back.searchParams.set('code', 'c')
      back.searchParams.set('state', asked.get('state')!)
      await realFetch(back)
    })()
  }
  await worker!.command('refresh')
  await until(() => item(host).text === '100 credits')
  assert.equal(forged, 404)
  assert.deepEqual(requests, ['register', 'authorization_code', 'balance'])
})

test('renews an expired or refused token and keeps the replacement', async () => {
  const host = await start(session('stale'))
  await until(() => item(host).text === '100 credits')
  assert.deepEqual(requests, ['refresh_token', 'balance'])
  assert.equal(JSON.parse(host.data().secrets.session as string).refreshToken, 'r2')
})

test('asks to sign in again when the sign-in has ended', async () => {
  refreshWorks = false
  const host = await start(session('stale'))
  await until(() => item(host).text === 'sign in')
  assert.match(String(item(host).tooltip), /expired/)
  assert.equal(host.data().secrets.session, undefined)
})

test('keeps the last balance and the sign-in while offline', async () => {
  const host = await start(session())
  await until(() => item(host).text === '100 credits')
  online = false
  await worker!.command('refresh')
  assert.match(String(item(host).text), /^100 credits$/)
  assert.equal(item(host).tone, 'warning')
  assert.match(String(item(host).tooltip), /^Couldn't reach Higgsfield/)
  assert.ok(host.data().secrets.session)
})

test('signing out forgets and revokes the sign-in', async () => {
  const host = await start(session())
  await until(() => item(host).text === '100 credits')
  await worker!.command('signOut')
  assert.equal(item(host).text, 'sign in')
  assert.equal(host.data().secrets.session, undefined)
  assert.equal(host.data().storage.reading, undefined)
  assert.equal(item(host, 'refresh').visible, false)
  assert.equal(requests.at(-1), 'revoke')
})

test('a click opens or closes the panel, which can refresh and sign out', async () => {
  const host = await start(session())
  await until(() => item(host).text === '100 credits')
  let opened = 0
  main.deps.openPanel = async () => void opened++
  await worker!.command('open')
  assert.equal(opened, 1)
  assert.equal(host.callsOf('commands.run').length, 0)
  // With the panel on screen it answers the ping, and the click closes the sidebar instead.
  host.respond('commands.run', { ran: true })
  const click = worker!.command('open')
  await until(() => worker!.posts.filter((p) => p.event === 'panel.ping').length === 2)
  await worker!.request('panel.pong')
  await click
  assert.equal(opened, 1)
  assert.equal(host.callsOf('commands.run').length, 1)
  credits = 60
  const view = await worker!.request('credits.refresh')
  assert.equal(view.reading?.credits, 60)
  assert.equal(JSON.stringify(worker!.posts).includes('good'), false)
  await worker!.request('account.signOut')
  assert.deepEqual(await worker!.request('view.get'), { status: 'signed-out', reading: null, error: null })
})

// Browser sign-in: OAuth authorization code with PKCE, answered on a loopback port.
import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { SignedOutError } from './errors'
import { MCP_URL } from './mcp'

const ISSUER = 'https://higgsfield.ai/_clerk'
const SCOPE = 'openid email offline_access'
const SIGN_IN_MS = 5 * 60_000

export interface Session {
  clientId: string
  accessToken: string
  refreshToken: string | null
  expiresAt: number
}

function post(path: string, body: URLSearchParams | string): Promise<Response> {
  return fetch(`${ISSUER}/oauth/${path}`, {
    method: 'POST',
    headers: { 'content-type': typeof body === 'string' ? 'application/json' : 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(20_000)
  })
}

async function requestToken(clientId: string, params: Record<string, string>, oldRefresh: string | null): Promise<Session> {
  const response = await post('token', new URLSearchParams({ client_id: clientId, resource: MCP_URL, ...params }))
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    if (body.error === 'invalid_grant' || body.error === 'invalid_client') throw new SignedOutError()
    throw new Error(`Higgsfield sign-in answered with HTTP ${response.status}.`)
  }
  if (typeof body.access_token !== 'string') throw new Error('Higgsfield sent no access token.')
  return {
    clientId,
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : oldRefresh,
    expiresAt: Date.now() + (typeof body.expires_in === 'number' ? body.expires_in : 3600) * 1000
  }
}

export async function refreshSession(session: Session): Promise<Session> {
  if (!session.refreshToken) throw new SignedOutError()
  return requestToken(session.clientId, { grant_type: 'refresh_token', refresh_token: session.refreshToken }, session.refreshToken)
}

export async function revokeSession(session: Session): Promise<void> {
  const token = session.refreshToken ?? session.accessToken
  const response = await post('token/revoke', new URLSearchParams({ client_id: session.clientId, token }))
  if (!response.ok) throw new Error(`Higgsfield answered with HTTP ${response.status}.`)
}

async function registerClient(redirectUri: string): Promise<string> {
  const response = await post(
    'register',
    JSON.stringify({
      client_name: 'Orca Higgsfield Credits',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPE
    })
  )
  const body = (await response.json().catch(() => ({}))) as { client_id?: unknown }
  if (!response.ok || typeof body.client_id !== 'string') throw new Error(`Higgsfield refused the sign-in (HTTP ${response.status}).`)
  return body.client_id
}

const page = (message: string): string =>
  `<!doctype html><meta charset="utf-8"><title>Higgsfield Credits</title><body style="font:16px system-ui;display:grid;place-items:center;height:90vh;color-scheme:light dark"><p>${message}</p>`

function waitForCode(server: Server, state: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(new Error('Sign-in was not finished.'))
    if (signal.aborted) return stop()
    signal.addEventListener('abort', stop, { once: true })
    server.on('request', (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      // Anything without our state is not Higgsfield answering this sign-in: ignore it.
      if (url.pathname !== '/callback' || url.searchParams.get('state') !== state) {
        response.writeHead(404).end()
        return
      }
      const issuer = url.searchParams.get('iss')
      const code = issuer === null || issuer === ISSUER ? url.searchParams.get('code') : null
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' })
      response.end(page(code ? 'You can close this tab and go back to Orca.' : 'Sign-in was cancelled. You can close this tab.'))
      if (code) resolve(code)
      else reject(new Error('Sign-in was cancelled.'))
    })
  })
}

/** Opens Higgsfield's sign-in page and resolves once the person has finished there. */
export async function signIn(knownClientId: string | null, openBrowser: (url: string) => void, cancel: AbortSignal): Promise<Session> {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(SIGN_IN_MS)])
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  try {
    const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`
    // Higgsfield accepts any loopback port for a registered client, so one registration lasts.
    const clientId = knownClientId ?? (await registerClient(redirectUri))
    const verifier = randomBytes(32).toString('base64url')
    const state = randomBytes(16).toString('base64url')
    const url = new URL(`${ISSUER}/oauth/authorize`)
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: SCOPE,
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: MCP_URL
    }).toString()
    const answer = waitForCode(server, state, signal)
    openBrowser(url.href)
    const code = await answer
    return await requestToken(clientId, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }, null)
  } finally {
    server.close()
  }
}

// Keeps the status bar and the panel current. Orca runs this for as long as the plugin is enabled.
import type { JsonValue } from 'orca'
import type { OrcaWorkerApi } from 'orca/worker'
import { formatCredits, nextReading, parseBalance, percentLeft, type Reading } from './balance'
import { openBrowser } from './browser'
import { openPanel } from './open-panel'
import { errorText, SignedOutError } from './errors'
import { callTool } from './mcp'
import { refreshSession, revokeSession, signIn, type Session } from './oauth'
import type { View } from './protocol'

/** Replaced in tests. */
export const deps = { openBrowser, openPanel }

const SESSION = 'session'
const CLIENT_ID = 'clientId'
const READING = 'reading'
const EXPIRY_MARGIN_MS = 60_000
const DEFAULT_MINUTES = 1
const PONG_MS = 300

let stop: (() => void) | undefined

export default function activate(orca: OrcaWorkerApi): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | null = null
  let signingIn: AbortController | null = null
  /** Rises on sign-in and sign-out, so a read that started before can't write its result after. */
  let account = 0
  let lastError: string | null = null
  let stopped = false

  const loadSession = async (): Promise<Session | null> => {
    const saved = await orca.secrets.get(SESSION)
    return saved ? (JSON.parse(saved) as Session) : null
  }
  const saveSession = (session: Session): Promise<void> => orca.secrets.set(SESSION, JSON.stringify(session))
  const loadReading = async (): Promise<Reading | null> => (await orca.storage.get(READING)) as Reading | null

  async function view(): Promise<View> {
    const [session, reading] = await Promise.all([loadSession(), loadReading()])
    const status = signingIn ? 'signing-in' : session ? 'signed-in' : 'signed-out'
    return { status, reading: status === 'signed-in' ? reading : null, error: lastError }
  }

  async function show(): Promise<void> {
    const now = await view()
    orca.panels.post('view.changed', now)
    const { status, reading, error } = now
    let item: { text: string; tone: 'neutral' | 'accent' | 'warning' | 'danger'; tooltip: string }
    if (status === 'signing-in') {
      item = { text: 'signing in…', tone: 'accent', tooltip: 'Finish signing in in your browser' }
    } else if (status === 'signed-out') {
      item = { text: 'sign in', tone: error ? 'warning' : 'neutral', tooltip: error ?? 'Click to sign in to Higgsfield' }
    } else if (!reading) {
      item = { text: error ? 'error' : '…', tone: error ? 'warning' : 'neutral', tooltip: error ?? 'Reading your credits…' }
    } else {
      const percent = percentLeft(reading)
      const time = new Date(reading.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      const facts = [`${formatCredits(reading.credits)} Higgsfield credits left`, `Updated ${time}`, 'Click for details']
      item = {
        text: `${formatCredits(reading.credits)} credits`,
        tone: percent <= 5 ? 'danger' : percent <= 20 || error ? 'warning' : 'neutral',
        tooltip: (error ? [error, ...facts] : facts).join(' · ')
      }
    }
    await orca.host.call('statusBar.update', { id: 'credits', ...item, tooltip: item.tooltip.slice(0, 256) })
  }

  async function renew(session: Session, startedAs: number): Promise<Session> {
    const renewed = await refreshSession(session)
    // Higgsfield may replace the refresh token, so keep the new one before using it.
    if (account === startedAs) await saveSession(renewed)
    return renewed
  }

  async function readBalance(startedAs: number): Promise<void> {
    let session = await loadSession()
    if (!session) return show()
    let error: string | null = null
    try {
      if (session.expiresAt - EXPIRY_MARGIN_MS < Date.now()) session = await renew(session, startedAs)
      let result: unknown
      try {
        result = await callTool(session.accessToken, 'balance')
      } catch (e) {
        if (!(e instanceof SignedOutError)) throw e
        session = await renew(session, startedAs)
        result = await callTool(session.accessToken, 'balance')
      }
      const balance = parseBalance(result)
      if (!balance) throw new Error("Higgsfield's balance came back in a form this plugin doesn't know.")
      if (account !== startedAs) return
      await orca.storage.set(READING, nextReading(await loadReading(), balance, Date.now()) as unknown as JsonValue)
    } catch (e) {
      if (account !== startedAs) return
      error = errorText(e)
      orca.log(`refresh failed: ${error}`)
      if (e instanceof SignedOutError) await orca.secrets.delete(SESSION)
    }
    lastError = error
    await show()
  }

  /** One read at a time: pressing refresh during a read waits for that read. */
  function refresh(): Promise<void> {
    if (stopped) return Promise.resolve()
    if (running) return running
    clearTimeout(timer)
    const mine = readBalance(account)
      .catch((e) => orca.log(`refresh failed: ${errorText(e)}`))
      .then(async () => {
        if (running === mine) running = null
        await schedule()
      })
    running = mine
    return mine
  }

  async function schedule(): Promise<void> {
    const saved = Number(await orca.settings.get('refreshMinutes'))
    const minutes = saved >= 1 && saved <= 120 ? saved : DEFAULT_MINUTES
    clearTimeout(timer)
    if (!stopped) timer = setTimeout(() => void refresh(), minutes * 60_000)
  }

  async function startSignIn(): Promise<void> {
    signingIn?.abort()
    const attempt = new AbortController()
    signingIn = attempt
    lastError = null
    try {
      await show()
      const session = await signIn(await orca.secrets.get(CLIENT_ID), deps.openBrowser, attempt.signal)
      if (signingIn !== attempt) return
      await orca.secrets.set(CLIENT_ID, session.clientId)
      // It may be another account: its credits must not be measured against the old one's.
      await orca.storage.delete(READING)
      await saveSession(session)
      account++
      running = null
    } catch (e) {
      if (signingIn !== attempt) return
      lastError = errorText(e)
      orca.log(`sign-in failed: ${lastError}`)
      // Higgsfield may have dropped our registration: register again next time.
      if (e instanceof SignedOutError) await orca.secrets.delete(CLIENT_ID)
    }
    signingIn = null
    await show()
    if (!lastError) await refresh()
  }

  // Not awaited: signing in takes as long as the person needs, and Orca times requests out.
  const beginSignIn = (): void => void startSignIn().catch((e) => orca.log(`sign-in failed: ${errorText(e)}`))

  let onPong: (() => void) | null = null
  let toggling = false

  /** A hidden panel's page is closed, so only a panel on screen answers. */
  function panelIsShowing(): Promise<boolean> {
    return new Promise((resolve) => {
      const done = (showing: boolean): void => {
        clearTimeout(timeout)
        onPong = null
        resolve(showing)
      }
      const timeout = setTimeout(() => done(false), PONG_MS)
      onPong = () => done(true)
      orca.panels.post('panel.ping', {})
    })
  }

  orca.panels.handle('panel.pong', () => {
    onPong?.()
    return { ok: true as const }
  })

  orca.commands.register('open', async () => {
    if (toggling) return
    toggling = true
    try {
      if (await panelIsShowing()) await orca.host.call('commands.run', { action: 'sidebar.right.toggle' })
      else await deps.openPanel()
    } finally {
      toggling = false
    }
  })

  orca.commands.register('refresh', async () => {
    if (await loadSession()) return void (await refresh())
    beginSignIn()
  })

  async function signOut(): Promise<void> {
    signingIn?.abort()
    signingIn = null
    lastError = null
    account++
    running = null
    const session = await loadSession()
    await orca.secrets.delete(SESSION)
    await orca.storage.delete(READING)
    await show()
    if (session) await revokeSession(session).catch((e) => orca.log(`revoke failed: ${errorText(e)}`))
  }
  orca.commands.register('signOut', signOut)

  orca.panels.handle('view.get', view)
  orca.panels.handle('credits.refresh', async () => {
    await refresh()
    return view()
  })
  orca.panels.handle('account.signIn', () => {
    beginSignIn()
    return { ok: true as const }
  })
  orca.panels.handle('account.signOut', async () => {
    await signOut()
    return { ok: true as const }
  })

  const settings = orca.settings.onDidChange(({ key }) => {
    if (key === 'refreshMinutes') schedule().catch((e) => orca.log(errorText(e)))
  })

  stop = () => {
    stopped = true
    clearTimeout(timer)
    signingIn?.abort()
    signingIn = null
    settings.dispose()
  }

  void refresh()
}

export function deactivate(): void {
  stop?.()
}

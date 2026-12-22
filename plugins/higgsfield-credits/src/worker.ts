// Keeps the status bar item current. Orca runs this for as long as the plugin is enabled.
import type { JsonValue } from 'orca'
import type { OrcaWorkerApi } from 'orca/worker'
import { formatCredits, meter, nextReading, parseBalance, percentLeft, type Reading } from './balance'
import { openBrowser } from './browser'
import { errorText, SignedOutError } from './errors'
import { callTool } from './mcp'
import { refreshSession, revokeSession, signIn, type Session } from './oauth'

/** Replaced in tests. */
export const deps = { openBrowser }

const SESSION = 'session'
const CLIENT_ID = 'clientId'
const READING = 'reading'
const EXPIRY_MARGIN_MS = 60_000
const DEFAULT_MINUTES = 1
/** Stands in for Higgsfield's logo: Orca lets plugins use only its own icons in the status bar. */
const NAME = '∿ Higgsfield'

let stop: (() => void) | undefined

export default function activate(orca: OrcaWorkerApi): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | null = null
  let signingIn: AbortController | null = null
  /** Rises on sign-in and sign-out, so a read that started before can't write its result after. */
  let account = 0
  let stopped = false

  const loadSession = async (): Promise<Session | null> => {
    const saved = await orca.secrets.get(SESSION)
    return saved ? (JSON.parse(saved) as Session) : null
  }
  const saveSession = (session: Session): Promise<void> => orca.secrets.set(SESSION, JSON.stringify(session))
  const loadReading = async (): Promise<Reading | null> => (await orca.storage.get(READING)) as Reading | null

  async function show(state: { error?: string; busy?: boolean } = {}): Promise<void> {
    const [session, reading] = await Promise.all([loadSession(), loadReading()])
    let item: { text: string; tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'; tooltip: string }
    if (signingIn) {
      item = { text: `${NAME}: signing in…`, tone: 'accent', tooltip: 'Finish signing in in your browser. Click to start over.' }
    } else if (!session) {
      item = { text: `${NAME}: sign in`, tone: state.error ? 'warning' : 'neutral', tooltip: state.error ?? 'Click to sign in to Higgsfield in your browser' }
    } else if (!reading) {
      item = { text: state.error ? `${NAME}: error` : `${NAME} …`, tone: state.error ? 'warning' : 'neutral', tooltip: state.error ?? 'Reading your credits…' }
    } else {
      const percent = percentLeft(reading)
      const time = new Date(reading.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      const facts = [
        `${formatCredits(reading.credits)} Higgsfield credits left`,
        `${percent}% of ${formatCredits(reading.peak)}, the most seen since your last top-up`,
        ...(reading.plan ? [`Plan: ${reading.plan}`] : []),
        `Updated ${time}, click to refresh`
      ]
      item = {
        text: `${NAME} ${meter(percent)} ${formatCredits(reading.credits)}`,
        tone: percent <= 5 ? 'danger' : percent <= 20 || state.error ? 'warning' : state.busy ? 'accent' : 'success',
        tooltip: (state.error ? [state.error, ...facts] : facts).join(' · ')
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

  async function readBalance(startedAs: number, pressed: boolean): Promise<void> {
    let session = await loadSession()
    if (!session) return show()
    // Only a press shows progress: the item must not flicker on every background read.
    await show({ busy: pressed })
    let error: string | undefined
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
    await show({ error })
  }

  /** One read at a time: pressing refresh during a read waits for that read. */
  function refresh(pressed = false): Promise<void> {
    if (stopped) return Promise.resolve()
    if (running) return running
    clearTimeout(timer)
    const mine = readBalance(account, pressed)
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
    let error: string | undefined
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
      error = errorText(e)
      orca.log(`sign-in failed: ${error}`)
      // Higgsfield may have dropped our registration: register again next time.
      if (e instanceof SignedOutError) await orca.secrets.delete(CLIENT_ID)
    }
    signingIn = null
    if (error) await show({ error })
    else await refresh()
  }

  orca.commands.register('refresh', async () => {
    if (await loadSession()) return void (await refresh(true))
    // Not awaited: signing in takes as long as the person needs, and Orca times commands out.
    startSignIn().catch((e) => orca.log(`sign-in failed: ${errorText(e)}`))
  })

  orca.commands.register('signOut', async () => {
    signingIn?.abort()
    signingIn = null
    account++
    running = null
    const session = await loadSession()
    await orca.secrets.delete(SESSION)
    await orca.storage.delete(READING)
    await show()
    if (session) await revokeSession(session).catch((e) => orca.log(`revoke failed: ${errorText(e)}`))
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

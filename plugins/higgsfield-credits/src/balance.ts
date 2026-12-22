// Reading a balance out of the MCP tool's answer, and drawing it.

export interface Balance {
  credits: number
  plan: string | null
}

/** The last balance read, and the highest one since the last top-up (what the meter is out of). */
export interface Reading extends Balance {
  peak: number
  at: number
}

// Most specific first. An answer with none of these is an error, never a guessed number.
const CREDIT_KEYS = ['credits', 'credit_balance', 'credits_remaining', 'remaining_credits', 'available_credits', 'total_credits', 'balance']
const PLAN_KEYS = ['subscription_plan_type', 'plan_type', 'plan_name', 'plan']

function toNumber(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value.replace(/,/g, '')) : value
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fromObject(value: unknown, depth = 0): Balance | null {
  if (!isRecord(value) || depth > 3) return null
  for (const key of CREDIT_KEYS) {
    const credits = toNumber(value[key])
    if (credits === null) continue
    const plan = PLAN_KEYS.map((k) => value[k]).find((v) => typeof v === 'string' && v !== '')
    return { credits, plan: typeof plan === 'string' ? plan : null }
  }
  // Only wrappers (`{ balance: {...} }`, `{ data: {...} }`), so an unrelated nested number can't win.
  for (const key of ['balance', 'credits', 'data', 'result', 'account', 'workspace']) {
    const found = fromObject(value[key], depth + 1)
    if (found) return found
  }
  return null
}

function fromText(text: string): Balance | null {
  try {
    return fromObject(JSON.parse(text))
  } catch {
    const match =
      /(\d[\d,]*(?:\.\d+)?)\s*(?:available\s+|remaining\s+)?credits?\b/i.exec(text) ??
      /(?:credits?|balance)[^\d\n]{0,20}(\d[\d,]*(?:\.\d+)?)/i.exec(text)
    const credits = toNumber(match?.[1])
    return credits === null ? null : { credits, plan: null }
  }
}

/** The balance in an MCP `tools/call` result, or null when it isn't in a form we know. */
export function parseBalance(result: unknown): Balance | null {
  if (!isRecord(result)) return null
  const structured = fromObject(result.structuredContent)
  if (structured) return structured
  for (const part of Array.isArray(result.content) ? result.content : []) {
    const found = isRecord(part) && typeof part.text === 'string' ? fromText(part.text) : null
    if (found) return found
  }
  return null
}

/** Higgsfield reports what is left, not what you started with. A rise means a top-up or renewal. */
export function nextReading(previous: Reading | null, balance: Balance, at: number): Reading {
  const rose = !previous || balance.credits > previous.credits
  return { ...balance, at, peak: rose ? balance.credits : previous.peak }
}

export function percentLeft({ credits, peak }: Reading): number {
  return peak > 0 ? Math.min(100, Math.round((credits / peak) * 100)) : 0
}

/** A solid bar on a thin track: the closest text gets to the meters Orca draws beside it. */
export function meter(percent: number, cells = 8): string {
  const filled = percent <= 0 ? 0 : Math.max(1, Math.round((percent / 100) * cells))
  return '▄'.repeat(filled) + '▁'.repeat(cells - filled)
}

export function formatCredits(credits: number): string {
  return credits.toLocaleString('en-US', { maximumFractionDigits: credits < 100 ? 1 : 0 })
}

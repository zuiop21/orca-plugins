// The panel <-> worker contract: src/panel.tsx and src/worker.ts both read it.
import type { Reading } from './balance'

/** What the panel shows. The sign-in itself never leaves the worker. */
export type View = {
  status: 'signed-out' | 'signing-in' | 'signed-in'
  reading: Reading | null
  error: string | null
}

declare module 'orca' {
  interface PluginRequests {
    'view.get': { output: View }
    'credits.refresh': { output: View }
    /** Opens the browser and answers at once; `view.changed` follows when the person is done. */
    'account.signIn': { output: { ok: true } }
    'account.signOut': { output: { ok: true } }
    /** The panel's answer to `panel.ping`. */
    'panel.pong': { output: { ok: true } }
  }
  interface PluginPanelEvents {
    'view.changed': View
    /** Orca doesn't tell a worker whether its panel is showing, so the worker asks the panel. */
    'panel.ping': Record<string, never>
  }
}

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

// Orca has no host method for this; its CLI is the supported way for a worker to show a panel.
// The CLI ships beside the app this worker runs in and is often missing from the app's own PATH.
function orcaCli(): string {
  const app = dirname(process.execPath)
  const shipped =
    process.platform === 'win32'
      ? join(app, 'resources', 'bin', 'orca.exe')
      : process.platform === 'darwin'
        ? join(app, '..', 'Resources', 'bin', 'orca')
        : join(app, 'resources', 'bin', 'orca-ide')
  return existsSync(shipped) ? shipped : process.platform === 'linux' ? 'orca-ide' : 'orca'
}

function open(pluginKey: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      orcaCli(),
      ['plugin', 'open', pluginKey, '--panel', 'credits', '--json'],
      { timeout: 10_000, windowsHide: true },
      (error, stdout) => (error ? reject(new Error(`Couldn't open the panel: ${stdout.slice(0, 300) || error.message}`)) : resolve())
    )
  })
}

/** Shows this plugin's panel in Orca's right sidebar. */
export function openPanel(): Promise<void> {
  // A worker isn't told its own key, and a copy installed from a folder is `local.`.
  return open('zuiop21.higgsfield-credits').catch((error) => open('local.higgsfield-credits').catch(() => Promise.reject(error)))
}

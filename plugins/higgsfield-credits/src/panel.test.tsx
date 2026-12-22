import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { View } from './protocol'

const view = (credits: number): View => ({ status: 'signed-in', reading: { credits, peak: 100, plan: 'plus', at: 0 }, error: null })

test('refreshes, follows the worker, and offers sign-in when signed out', async () => {
  const asked: string[] = []
  const host = mockHost({
    requests: {
      'view.get': () => view(100),
      'credits.refresh': () => view(40),
      'panel.pong': () => (asked.push('pong'), { ok: true as const }),
      'account.signIn': () => (asked.push('signIn'), { ok: true as const })
    }
  })
  const shown = await mount(panel, { host })
  await shown.post('panel.ping', {})
  await shown.press({ text: 'Refresh' })
  assert.ok(shown.find({ text: '40% of 100' }))
  await shown.post('view.changed', { status: 'signed-out', reading: null, error: null })
  await shown.press({ text: 'Sign in' })
  assert.deepEqual(asked, ['pong', 'signIn'])
  assert.deepEqual(shown.errors, [])
  assert.deepEqual(shown.warnings, [])
  await shown.unmount()
})

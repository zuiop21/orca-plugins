import { assert, test } from 'orca/testing'
import { formatCredits, meter, nextReading, parseBalance, percentLeft } from './balance'

const text = (value: string) => ({ content: [{ type: 'text', text: value }] })

test('reads the balance from the forms an MCP tool can answer in', () => {
  assert.deepEqual(parseBalance({ structuredContent: { credits: 1240.5, subscription_plan_type: 'plus' } }), { credits: 1240.5, plan: 'plus' })
  assert.deepEqual(parseBalance(text('{"balance":{"credits":"12","plan":"pro"}}')), { credits: 12, plan: 'pro' })
  assert.deepEqual(parseBalance(text('Pro plan, 1,240 credits')), { credits: 1240, plan: null })
  assert.deepEqual(parseBalance(text('Credits: 0')), { credits: 0, plan: null })
})

test('never guesses a balance', () => {
  for (const result of [null, {}, text('hello 42'), text('{"user_id":42}'), { structuredContent: { usage: { credits: 9 } } }]) {
    assert.equal(parseBalance(result), null)
  }
})

test('measures against the most seen since the last top-up', () => {
  const first = nextReading(null, { credits: 100, plan: null }, 1)
  const spent = nextReading(first, { credits: 25, plan: null }, 2)
  assert.equal(percentLeft(spent), 25)
  const toppedUp = nextReading(spent, { credits: 60, plan: null }, 3)
  assert.equal(toppedUp.peak, 60)
  assert.equal(percentLeft(nextReading(null, { credits: 0, plan: null }, 1)), 0)
})

test('draws the meter', () => {
  assert.equal(meter(100), '▄▄▄▄▄▄▄▄')
  assert.equal(meter(50), '▄▄▄▄▁▁▁▁')
  assert.equal(meter(1), '▄▁▁▁▁▁▁▁')
  assert.equal(meter(0), '▁▁▁▁▁▁▁▁')
  assert.equal(formatCredits(1240.5), '1,241')
  assert.equal(formatCredits(9.25), '9.3')
})

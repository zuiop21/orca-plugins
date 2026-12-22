import { defineCheck } from 'orca/testing'
import type { View } from './protocol'

const answer = (view: View) => ({ requests: { 'view.get': () => view } })
const reading = { credits: 312, peak: 1200, plan: 'plus', at: 0 }

export default defineCheck({
  signedOut: answer({ status: 'signed-out', reading: null, error: null }),
  signingIn: answer({ status: 'signing-in', reading: null, error: null }),
  credits: answer({ status: 'signed-in', reading, error: null }),
  offline: answer({ status: 'signed-in', reading, error: "Couldn't reach Higgsfield." })
})

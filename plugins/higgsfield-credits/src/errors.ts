/** The saved sign-in no longer works: the person has to sign in again. */
export class SignedOutError extends Error {
  constructor() {
    super('Your Higgsfield sign-in expired.')
  }
}

export function errorText(error: unknown): string {
  if (error instanceof Error && error.name === 'TimeoutError') return 'Higgsfield took too long to answer.'
  // Node's fetch reports every network failure as this TypeError.
  if (error instanceof TypeError && error.message === 'fetch failed') return "Couldn't reach Higgsfield."
  return error instanceof Error ? error.message : String(error)
}

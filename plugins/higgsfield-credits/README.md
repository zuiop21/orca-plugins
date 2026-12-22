# Higgsfield Credits

Shows your Higgsfield credits in Orca's status bar:

```
∿ Higgsfield  1,240 credits  ⟳
```

- **Sign in:** click **Higgsfield** and finish in your browser. No API key is needed.
- **Refresh:** press ⟳ beside the credits, or the credits themselves. Credits are also read once when Orca starts and when you sign in, never in the background.
- **Sign out:** run **Higgsfield Credits: Sign out** from the command palette.

Hover over the credits to see your plan and when they were last read. The number turns amber at 20% and red at 5% of the highest balance seen since your last top-up. If a refresh fails, the last balance stays, in amber, and the tooltip says why.

## Access

The plugin runs its own code on your computer and talks only to `higgsfield.ai`. It has its own sign-in, separate from Claude's Higgsfield connection, which is kept in Orca's encrypted secret store. It calls one read-only Higgsfield tool, `balance`, and never starts a generation.

Orca's own refresh button covers only its built-in meters, and plugins can't see it being pressed. Needs Orca 1.4.300 or later, which can show plugin items on the left of the status bar. Orca 1.4.253 to 1.4.299 gets version 0.1.0, on the right.

This is an unofficial plugin. The Higgsfield name and logo belong to Higgsfield.

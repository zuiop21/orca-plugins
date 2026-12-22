# Higgsfield Credits

Shows your Higgsfield credits in Orca's status bar:

```
Higgsfield ▰▰▰▰▱▱ 1,240  ⟳
```

- **Sign in:** click **Higgsfield: sign in** and finish in your browser. No API key is needed.
- **Refresh:** click ⟳ or the credits. They also refresh every 5 minutes, which you can change in the plugin's settings.
- **Sign out:** run **Higgsfield Credits: Sign out** from the command palette.

Higgsfield reports only what you have left, so the meter compares it with the highest balance seen since your last top-up. It turns amber at 20% and red at 5%. If a refresh fails, the last balance stays in amber and the tooltip says why.

## Access

The plugin runs its own code on your computer and talks only to `higgsfield.ai`. It has its own sign-in, separate from Claude's Higgsfield connection, which is kept in Orca's encrypted secret store. It calls one read-only tool, `balance`, and never starts a generation.

Orca's own refresh button covers only its built-in meters, so this plugin adds one. Needs Orca 1.4.300 or later, which can show plugin items on the left of the status bar. Orca 1.4.253 to 1.4.299 gets version 0.1.0, on the right.

This is an unofficial plugin. The Higgsfield name and logo belong to Higgsfield.

# Higgsfield Credits

Shows your Higgsfield credits in Orca's status bar:

```
∿ Higgsfield  1,240 credits  ⟳
```

- **Sign in:** click **Higgsfield**, press **Sign in** in the panel, and finish in your browser. No API key is needed.
- **Details:** click it to open a panel in the right sidebar with a meter, your plan, and a refresh button. Click again to close the sidebar.
- **Refresh:** press ⟳ beside the credits, or **Refresh** in the panel. Credits are also read once when Orca starts and when you sign in, never in the background.
- **Sign out:** press **Sign out** in the panel.

Higgsfield reports only what you have left, so the meter compares it with the highest balance seen since your last top-up. The number in the status bar turns amber at 20% and red at 5%. If a refresh fails, the last balance stays, in amber, and the tooltip says why.

## Access

The plugin runs its own code on your computer and talks only to `higgsfield.ai`. It has its own sign-in, separate from Claude's Higgsfield connection, which is kept in Orca's encrypted secret store. It opens its panel with Orca's own command-line tool, and uses its permission to act in Orca's window only to close the sidebar. It calls one read-only Higgsfield tool, `balance`, and never starts a generation.

Orca's own refresh button covers only its built-in meters, and plugins can't see it being pressed. Needs Orca 1.4.300 or later, which can show plugin items on the left of the status bar. Orca 1.4.253 to 1.4.299 gets version 0.1.0, on the right.

This is an unofficial plugin. The Higgsfield name and logo belong to Higgsfield.

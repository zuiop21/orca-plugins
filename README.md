# orca-plugins

Plugins for the [Orca](https://onorca.dev) IDE. Each one is installed, updated and removed on its own.

| Plugin | What it does |
| --- | --- |
| [Higgsfield Credits](plugins/higgsfield-credits) | Your Higgsfield credits in the status bar, with a refresh button |

## Install

Add this catalog to Orca once. Nothing is installed until you pick a plugin.

1. Open **Settings → Plugins → ⋯ → Catalog sources…**
2. Git URL: `https://github.com/zuiop21/orca-plugins.git`, Git ref: `main`, then **Add source**.
3. Pick the plugin you want and install it, or run `orca plugin install zuiop21.<plugin-id>`.

To install one plugin without the catalog, use **Add plugin → Git URL** with the plugin's id after `#`, such as `https://github.com/zuiop21/orca-plugins.git#higgsfield-credits`. The URL without `#` can't be installed, because this repository holds several plugins.

To download a single plugin instead, take its zip from [Releases](https://github.com/zuiop21/orca-plugins/releases), unzip it, and run `orca plugin install <folder>`.

## Add or update a plugin

Each plugin is a folder in `plugins/` named after its id.

1. Create it with `orca plugin create ./plugins/<id>`, or edit one and raise `version` in its `orca-plugin.json`.
2. Run `orca plugin test ./plugins/<id>` and `orca plugin check ./plugins/<id>`.
3. Commit, then run `node scripts/release.mjs <id> --publish`. It lists the version in the catalog, pushes, and creates that plugin's own GitHub release.

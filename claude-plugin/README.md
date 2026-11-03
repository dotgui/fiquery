# figuery for Claude Code

A Claude Code plugin: the figuery skill, the figuery MCP server, and the figuery Figma plugin. Ask Claude Code for design changes in plain words, and it makes them in your open Figma file with [figuery](../README.md) (jQuery for Figma).

**Install and use:** [docs/claude-code.md](../docs/claude-code.md).

```bash
claude plugin marketplace add /path/to/figuery     # or <owner>/figuery from GitHub
claude plugin install figuery@figuery
```

Then, in the Figma desktop app, import `figma-plugin/manifest.json` from this folder (**Plugins → Development → Import plugin from manifest…**) and open it.

`server/figuery-mcp.mjs`, `figma-plugin/code.js` and `skills/figuery/references/cheatsheet.md` are built by `npm run build:claude-plugin` at the repo root. They're committed so the plugin installs with no build step.

# fiquery for Claude Code

A Claude Code plugin: the fiquery skill, the fiquery MCP server, and the fiquery Figma plugin. Ask Claude Code for design changes in plain words, and it makes them in your open Figma file with [fiquery](../README.md) (jQuery for Figma).

**Install and use:** [docs/claude-code.md](../docs/claude-code.md).

```bash
claude plugin marketplace add jinsoncjohny/fiquery
claude plugin install fiquery@fiquery
```

Then, in the Figma desktop app, import `figma-plugin/manifest.json` from this folder (**Plugins → Development → Import plugin from manifest…**) and open it.

`server/fiquery-mcp.mjs`, `figma-plugin/code.js` and `skills/fiquery/references/cheatsheet.md` are built by `npm run build:claude-plugin` at the repo root. They're committed so the plugin installs with no build step.

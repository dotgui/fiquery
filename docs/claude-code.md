# fiquery in Claude Code

Install the fiquery plugin, open one panel in Figma, and ask Claude Code for design changes in plain words:

> "Disable every button on the checkout screen."
> "Make a copy of Product showing the added-to-cart state."
> "Sketch a login screen using our components."
> "Find every hard-coded purple and bind it to color/primary."

Claude reads the screen, writes a few lines of fiquery, and runs them in your open file. If a script fails, everything it did is undone, and Claude fixes it from the error's hint. For changes you can see, Claude looks at a picture of the result before telling you it's done.

## What's in the plugin

| Part | What it does |
|---|---|
| **The fiquery skill** | Teaches Claude the language (a one-page cheat sheet) and the loop: read, write, run, check. |
| **The fiquery MCP server** | Gives Claude four tools: `fiquery_status`, `fiquery_read`, `fiquery_run` and `fiquery_shot`. It runs on your computer and listens on `localhost:3055`. |
| **The fiquery Figma plugin** | A panel you open in Figma. It connects to the server and runs Claude's scripts with fiquery loaded. It's also a playground, where you can type fiquery yourself. |

Nothing leaves your computer except what Claude Code itself sends to the model: the scripts run in your Figma app, and the server only listens on localhost.

## Install

### 1. In Claude Code

From GitHub:

```bash
claude plugin marketplace add jinsoncjohny/fiquery
claude plugin install fiquery@fiquery
```

Or from a local clone:

```bash
claude plugin marketplace add /path/to/fiquery
claude plugin install fiquery@fiquery
```

Inside a session, `/plugin marketplace add …` and `/plugin install fiquery@fiquery` do the same. Start a new session (or run `/reload-plugins`) to load it.

To try it without installing: `claude --plugin-dir /path/to/fiquery/claude-plugin`.

### 2. In Figma (once)

You need the **Figma desktop app**, because plugins in development can't run in the browser.

1. **Plugins → Development → Import plugin from manifest…**
2. Choose `claude-plugin/figma-plugin/manifest.json` in your clone of the fiquery repo.

No build step is needed: the plugin's `code.js` and the server are committed, prebuilt.

### 3. Each time

1. Open your design file.
2. **Plugins → Development → fiquery**.
3. Leave the panel open. It says **Connected to Claude Code** once Claude Code is running with the plugin.

Then ask Claude Code for a change. If the panel isn't open, Claude tells you how to open it.

## The tools

| Tool | Reads or changes | What it does |
|---|---|---|
| `fiquery_status` | reads | Whether Figma is connected; the file, page, selection and top-level screens, with ids |
| `fiquery_read` | reads | `outline` or `lint` a layer; list the file's `components`, `variables` or `styles` |
| `fiquery_run` | changes | Runs a script, all or nothing, in place or on a copy beside the original (`copyOf`) |
| `fiquery_shot` | reads | A PNG of a layer, so Claude can see the result |

The tools show up in Claude Code as `mcp__plugin_fiquery_fiquery__fiquery_run` and so on. You can pre-approve the read-only ones in your permissions, and keep `fiquery_run` asking each time if you want to review every script.

## Good to know

- **One session at a time.** The Figma panel talks to one server, on port 3055. If a second Claude Code session tries to use fiquery, it's told another session has it, and takes over a few seconds after the first one closes. Set `FIQUERY_PORT` in the environment to use a different port, but then change `ui.html` and the Figma manifest to match.
- **Selection.** When Claude doesn't name a layer, `fiquery_run` works inside your selection (or the whole page when nothing is selected). Selecting the screen you're talking about is the easiest way to point at it.
- **Undo.** Every script is one run, and a failed one is rolled back. Figma's own undo still works for the ones that succeed.
- **Copies for ideas.** Ask for "a copy", "a variation" or "a proposal" and Claude works on a duplicate beside the original.

## Troubleshooting

| You see | Do this |
|---|---|
| The panel says *Looking for Claude Code…* | Start a Claude Code session with the plugin installed. The server starts with the session, and the panel connects within a few seconds. |
| Claude says the plugin isn't open | Open **Plugins → Development → fiquery** in the Figma desktop app, in the file you want changed. |
| Claude says another session is using the port | Close the other Claude Code session, or wait for it to finish. |
| The plugin isn't under **Development** | Import it first: **Plugins → Development → Import plugin from manifest…** |
| Scripts work on the wrong screen | Select the screen in Figma, or name it in your request. |

## For fiquery developers

The plugin lives in [claude-plugin/](../claude-plugin):

```
.claude-plugin/marketplace.json      the repo as a marketplace, with one plugin
claude-plugin/
  .claude-plugin/plugin.json         the plugin
  .mcp.json                          starts the server: node ${CLAUDE_PLUGIN_ROOT}/server/fiquery-mcp.mjs
  skills/fiquery/SKILL.md            the skill
  skills/fiquery/references/cheatsheet.md   generated from REFERENCE
  server/server.ts → fiquery-mcp.mjs        the MCP server (built, committed)
  figma-plugin/code.ts → code.js, ui.html, manifest.json   the Figma plugin (built, committed)
```

```bash
npm run build:claude-plugin   # rebuild the server, the Figma plugin and the cheat sheet
node test/claude-plugin.test.mjs
```

The test runs the whole chain: an MCP client starts the built server, and the built Figma plugin runs against the fake Figma file, connected through the same WebSocket bridge as its panel. Bump `version` in `claude-plugin/.claude-plugin/plugin.json` whenever the built files change, or people who installed from GitHub won't get the update.

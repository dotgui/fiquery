# figuery documentation

figuery is jQuery for Figma: find layers with `$(kind, filters)`, then change every match with short, chainable calls. It was built so AI agents can edit Figma files in a few lines instead of a page of Plugin API code.

## Read in this order

1. **[Why figuery exists](why.md):** the problem with raw Plugin API scripts, the traps, and the numbers.
2. **[Getting started](getting-started.md):** the playground plugin, your own plugin, and your first script.
3. **[Concepts](concepts.md):** collections, the queue and `await`, chaining, and callbacks.

## Guides

| Guide | What it covers |
|---|---|
| [Finding layers](finding.md) | kinds, filters, how values match, ids, where it looks, and moving around |
| [Changing layers](changing.md) | `.set()`, the shortcuts, text, sizing and auto layout, and functions as values |
| [Components and instances](components.md) | properties by readable name, variants, swaps, making components, and adding properties |
| [Tokens and styles](tokens-and-styles.md) | binding variables, modes, styles, and creating tokens |
| [Adding layers and markup](layers-and-markup.md) | your components as tags, `$.screen()`, append, overlay, duplicate, and wrap |
| [Reading a design](reading.md) | getters, the outline (line by line), lint, and listing the file |
| [Errors and safety](safety.md) | errors with hints, atomic scopes and rollback, and the undo history |
| [Using figuery with AI agents](agents.md) | the full loop: prompt, check, run, retry, verify |
| [figuery in Claude Code](claude-code.md) | the Claude Code plugin: install, the tools, troubleshooting |

## Look things up

- **[Side by side](side-by-side.md):** thirteen everyday tasks, Plugin API on the left, figuery on the right
- **[Measurements](measurements.md):** lines and tokens, task by task
- **[API reference](reference.md):** every method, filter and option, tersely

## Examples

- [examples/compare](../examples/compare): each side-by-side task as two runnable files, checked by `test/examples.test.mjs`
- [claude-plugin](../claude-plugin): the Claude Code plugin (skill, MCP server, and the Figma plugin, which is also a playground where you type figuery and run it on your selection)

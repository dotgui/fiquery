# figuery

**jQuery for Figma.** Find layers with one consistent call, `$(kind, filters)`, then change every match with short, chainable methods. Figma's Plugin API traps are handled inside, so a change that takes 10–20 careful lines of plugin code takes one or two.

It was built so **AI agents can edit Figma files cheaply and reliably**: instead of a model writing every Plugin API script from scratch, it writes a few lines of figuery. Each line is a bigger step, so there's less code to write and less to get wrong.

<table>
<tr><th>Figma Plugin API</th><th>figuery</th></tr>
<tr>
<td valign="top">

```js
for (const node of screen.findAllWithCriteria({ types: ['INSTANCE'] })) {
  const main = await node.getMainComponentAsync()
  const set = main && main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : main
  if (!set || set.name !== 'Button') continue
  const state = set.componentPropertyDefinitions.State
  if (!state || !state.variantOptions.includes('Disabled')) throw new Error('Button has no State=Disabled')
  node.setProperties({ State: 'Disabled' })
}
```

</td>
<td valign="top">

```js
$('instance', { of: 'Button' })
  .props({ State: 'Disabled' })
```

</td>
</tr>
</table>

## Why it exists

When an AI model edits a Figma file today, it writes raw Plugin API code. That goes wrong in predictable ways:

- **It's long.** Finding "every Button" means walking the tree, reading each instance's main component, and going up to its component set. A model pays output tokens for every line, and output tokens are the slow, expensive part.
- **It's full of traps.** Text won't change until its fonts are loaded. Paints are read-only. Fill sizing fails until the layer is in its parent. Property keys look like `Label#4:0`. New variants pile up at 0,0. A model that misses one of these gets an error and has to try again.
- **It's too big to teach.** Figma's API typings come to about 126,000 tokens. Nobody can put that in a prompt, so a model works from memory, and its memory includes the traps.

figuery fixes all three. A model learns it from a **1,300-token cheat sheet** that can go in every prompt and stay cached. Each figuery line does a whole step, and the traps are handled inside the library. When a script does fail, everything it changed is undone, and the error comes back with a hint saying how to fix it.

More in [docs/why.md](docs/why.md).

## How much it saves

Thirteen everyday changes, written once in the Plugin API (carefully, with every trap handled) and once in figuery. Both versions of every pair are run against a test file and checked to end in the same state.

| | Plugin API | figuery | |
|---|---|---|---|
| Lines | 161 | 21 | **7.7× fewer** |
| Tokens | 2,339 | 336 | **7.0× fewer, 86% saved** |
| To learn it | 126,349 tokens (typings) | 1,276 tokens (cheat sheet) | **~100× smaller** |

- All thirteen, side by side: [docs/side-by-side.md](docs/side-by-side.md)
- How these numbers are counted (lines and tokens exclude comments; tokens use `o200k_base`): [docs/measurements.md](docs/measurements.md)
- To regenerate them: `npm run measure`

## A taste

```js
const $ = figuery()

$('instance', { of: 'Button' }).props({ State: 'Disabled' })           // every Button, disabled
$('text', { name: 'Price*' }).set({ fontWeight: 700 })                 // every price, bold
$('any', { fill: '#6c5ce7' }).bind('fill', 'color/primary')            // hard-coded colour → token
$('#12:40').toComponent('Footer').addVariants({                         // a component with variants
  'State=Default': null,
  'State=Disabled': (v) => v.find('instance', { of: 'Button' }).props({ State: 'Disabled' }),
})
$('#12:34').duplicate('Checkout / Paid')                                // a new screen beside it…
  .find('frame', { name: 'Footer' })
  .append('<row gap="8"><text value="Paid ✓"/></row>')                 // …with real layers from markup
const outline = await $('#12:34').outline()                            // a compact read, for a model
```

## Sketching screens with your own components

Any component in the file can be used as a tag. Its attributes set its properties and variants, and the words inside go to its text property. `$.screen()` makes a new frame, placed to the right of everything on the page:

```js
$.screen('Checkout', `
  <Header title="Checkout"/>
  <col gap="12" p="16" w="fill">
    <text value="Pay for your order" font-size="20" font-weight="600"/>
    <CartItem name="Air Max 90" price="$120"/>
    <Button Style="Primary" w="fill">Pay $120</Button>
  </col>`, { gap: 16 })
```

These are real instances of your design system's components, not drawings of them. Writing the same thing in the Plugin API takes about 40 lines (see [task 13](docs/side-by-side.md#sketch-a-new-checkout-screen-from-the-files-own-components)). More in [Adding layers and markup](docs/layers-and-markup.md).

## Use it from Claude Code

The figuery plugin for Claude Code bundles a skill, an MCP server and a Figma plugin, so you can ask for design changes in plain words and Claude makes them in your open file with figuery:

```bash
claude plugin marketplace add /path/to/figuery     # or <owner>/figuery from GitHub
claude plugin install figuery@figuery
```

Then, once, in the Figma desktop app: **Plugins → Development → Import plugin from manifest…** and choose `claude-plugin/figma-plugin/manifest.json`. Open it with **Plugins → Development → figuery**, and ask Claude Code something like *"disable every button on the checkout screen"* or *"sketch a login screen with our components"*. Full guide: [docs/claude-code.md](docs/claude-code.md).

## Install the library

```bash
npm install figuery
```

| Import | What it is |
|---|---|
| `figuery` | The library: `figuery()` gives you a `$`. |
| `figuery/agent` | For AI agents: the cheat sheet, an all-or-nothing script runner, reads, and checks. |
| `figuery/global` | One script, no bundler: sets `globalThis.figuery`. |

figuery runs in a Figma plugin's main thread, and needs nothing but the `figma` global. [Getting started](docs/getting-started.md) shows how to set up a plugin.

## Documentation

**Start here**
- [Why figuery exists](docs/why.md): the problem, the traps, and where it came from
- [Getting started](docs/getting-started.md): running it in Figma, step by step
- [Concepts](docs/concepts.md): collections, the queue, `await`, and chaining

**Guides**, each with worked examples:
- [Finding layers](docs/finding.md): kinds, filters, and matching values
- [Changing layers](docs/changing.md): `.set()`, text, sizing, and auto layout
- [Components and instances](docs/components.md): properties, variants, and swaps
- [Tokens and styles](docs/tokens-and-styles.md): variables, modes, and styles
- [Adding layers and markup](docs/layers-and-markup.md): append, overlay, duplicate, and markup
- [Reading a design](docs/reading.md): outline, lint, and getters
- [Errors and safety](docs/safety.md): hints, rollback, and the undo history
- [Using figuery with AI agents](docs/agents.md): the full loop, from prompt to run
- [figuery in Claude Code](docs/claude-code.md): install the plugin and ask for changes in plain words

**Look things up**
- [Side by side](docs/side-by-side.md): thirteen tasks, Plugin API next to figuery
- [Measurements](docs/measurements.md)
- [API reference](docs/reference.md)

## Developing

```bash
npm install
npm run build          # dist/: ESM, the global script, and types
npm test               # the library, the agent runner, and every side-by-side pair, against a fake Figma file
npm run measure        # recount the side-by-side examples; rewrites docs/measurements.md and docs/side-by-side.md
npm run build:claude-plugin   # the Claude Code plugin: MCP server, Figma plugin, skill cheat sheet
```

figuery began inside Popover (`dotgui/popover`), a Figma design assistant, where it replaced a JSON command format as the way the model changes designs.

## License

MIT

# fiquery

**jQuery for Figma.** Find layers with one consistent call, `$(kind, filters)`, then change every match with short, chainable methods. Figma's Plugin API traps are handled inside, so a change that takes 10–20 careful lines of plugin code takes one or two.

It was built so **AI agents can edit Figma files cheaply and reliably**: instead of a model writing every Plugin API script from scratch, it writes a few lines of fiquery. Each line is a bigger step, so there's less code to write and less to get wrong.

<table>
<tr><th>Figma Plugin API</th><th>fiquery</th></tr>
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

fiquery fixes all three. A model learns it from a **1,300-token cheat sheet** that can go in every prompt and stay cached. Each fiquery line does a whole step, and the traps are handled inside the library. When a script does fail, everything it changed is undone, and the error comes back with a hint saying how to fix it.

More in [docs/why.md](docs/why.md).

## How much it saves

Thirteen everyday changes, written once in the Plugin API (carefully, with every trap handled) and once in fiquery. Both versions of every pair are run against a test file and checked to end in the same state.

| | Plugin API | fiquery | |
|---|---|---|---|
| Lines | 161 | 21 | **7.7× fewer** |
| Tokens | 2,339 | 336 | **7.0× fewer, 86% saved** |
| To learn it | 126,349 tokens (typings) | 1,276 tokens (cheat sheet) | **~100× smaller** |

- All thirteen, side by side: [docs/side-by-side.md](docs/side-by-side.md)
- How these numbers are counted (lines and tokens exclude comments; tokens use `o200k_base`): [docs/measurements.md](docs/measurements.md)
- To regenerate them: `npm run measure`

## More before and after

A few more of the thirteen. Each pair is tested to end in the same state.

### Bind every hard-coded brand purple to the color/primary variable

Paints are read-only, and binding a variable returns a new paint you have to put back. `.bind` rebuilds them for you.

<table>
<tr><th>Figma Plugin API</th><th>fiquery</th></tr>
<tr>
<td valign="top">

```js
const primary = (await figma.variables.getLocalVariablesAsync('COLOR')).find((v) => v.name === 'color/primary')
if (!primary) throw new Error('no variable color/primary')
const to255 = (x) => Math.round(x * 255)
const isBrand = (p) => p.type === 'SOLID' && to255(p.color.r) === 0x6c && to255(p.color.g) === 0x5c && to255(p.color.b) === 0xe7
for (const node of [screen, ...screen.findAll()]) {
  if (!('fills' in node) || node.fills === figma.mixed || !node.fills.some(isBrand)) continue
  // Paints are read-only, and binding returns a new paint: rebuild the list and reassign it.
  node.fills = node.fills.map((p) => (isBrand(p) ? figma.variables.setBoundVariableForPaint(p, 'color', primary) : p))
}
```

</td>
<td valign="top">

```js
$('any', { fill: '#6c5ce7' }).bind('fill', 'color/primary')
```

</td>
</tr>
</table>

### Change the checkout button's label

Text properties have keys like `Label#4:0`, and editing the text layer inside an instance does nothing. `.props` takes the readable name.

<table>
<tr><th>Figma Plugin API</th><th>fiquery</th></tr>
<tr>
<td valign="top">

```js
const button = await figma.getNodeByIdAsync('12:58')
// The label is a component property: its key is "Label#<id>", and editing the text layer directly is ignored.
const key = Object.keys(button.componentProperties).find((k) => k.replace(/#[^#]*$/, '') === 'Label')
if (!key) throw new Error(`no property Label (it has: ${Object.keys(button.componentProperties).join(', ')})`)
button.setProperties({ [key]: 'Pay now' })
```

</td>
<td valign="top">

```js
$('#12:58').props({ Label: 'Pay now' })
```

</td>
</tr>
</table>

### Turn the footer into a component with a Disabled variant

`combineAsVariants` stacks every variant at 0,0. `.addVariants` lays them out and fits the set around them.

<table>
<tr><th>Figma Plugin API</th><th>fiquery</th></tr>
<tr>
<td valign="top">

```js
const footer = await figma.getNodeByIdAsync('12:40')
const base = figma.createComponentFromNode(footer)
base.name = 'State=Default'
const disabled = base.clone()
disabled.name = 'State=Disabled'
for (const inst of disabled.findAllWithCriteria({ types: ['INSTANCE'] })) {
  const main = await inst.getMainComponentAsync()
  const set = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : main
  if (set.name === 'Button') inst.setProperties({ State: 'Disabled' })
}
const parent = base.parent
const set = figma.combineAsVariants([base, disabled], parent, parent.children.indexOf(base))
set.name = 'Footer'
// combineAsVariants piles the variants at 0,0: lay them out, then fit the set around them.
let x = 40
for (const v of set.children) { v.x = x; v.y = 40; x += v.width + 40 }
set.resizeWithoutConstraints(x, Math.max(...set.children.map((v) => v.height)) + 80)
```

</td>
<td valign="top">

```js
$('#12:40').toComponent('Footer').addVariants({
  'State=Default': null,
  'State=Disabled': (v) => v.find('instance', { of: 'Button' }).props({ State: 'Disabled' }),
})
```

</td>
</tr>
</table>

### Design-system audit: every frame in the file that was detached from Button

A detached frame only remembers its component's id, which you look up one at a time across every page. `detachedFrom` does that for you.

<table>
<tr><th>Figma Plugin API</th><th>fiquery</th></tr>
<tr>
<td valign="top">

```js
await figma.loadAllPagesAsync()
const found = []
for (const page of figma.root.children) {
  for (const frame of page.findAllWithCriteria({ types: ['FRAME'] })) {
    const info = frame.detachedInfo
    if (!info || info.type !== 'local') continue
    const main = await figma.getNodeByIdAsync(info.componentId)
    const set = main && main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : main
    if (set && set.name === 'Button') found.push(frame.id)
  }
}
return found
```

</td>
<td valign="top">

```js
return $('frame', { detachedFrom: 'Button', within: 'file' }).ids()
```

</td>
</tr>
</table>

All thirteen, with line and token counts: [docs/side-by-side.md](docs/side-by-side.md).

## A taste

```js
const $ = fiquery()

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

### The markup speaks .gui

fiquery's markup uses the layout vocabulary of [`.gui`](docs/layers-and-markup.md#markup-and-gui), a markup format for interface designs: `<col>`, `<row>`, `<text value="…">`, `<instance>`, `<img>`, and the short attributes `w`, `h`, `p`, `gap`, `align`, `fill` and `radius`. A model that already writes `.gui` screens can write fiquery markup without learning anything new, and a full `.gui` importer (with tokens, modes and assets) can plug in through the `builder` option:

```js
$.screen('Login', `
  <col gap="16" p="24" w="fill">
    <text value="Welcome back" font-size="24" font-weight="700"/>
    <Input label="Email" w="fill"/>
    <Button Style="Primary" w="fill">Sign in</Button>
  </col>`)
```

## Use it from Claude Code

The fiquery plugin for Claude Code bundles a skill, an MCP server and a Figma plugin, so you can ask for design changes in plain words and Claude makes them in your open file with fiquery:

```bash
claude plugin marketplace add jinsoncjohny/fiquery
claude plugin install fiquery@fiquery
```

Then, once, in the Figma desktop app: **Plugins → Development → Import plugin from manifest…** and choose `claude-plugin/figma-plugin/manifest.json`. Open it with **Plugins → Development → fiquery**, and ask Claude Code something like *"disable every button on the checkout screen"* or *"sketch a login screen with our components"*. Full guide: [docs/claude-code.md](docs/claude-code.md).

## Install the library

```bash
npm install fiquery
```

| Import | What it is |
|---|---|
| `fiquery` | The library: `fiquery()` gives you a `$`. |
| `fiquery/agent` | For AI agents: the cheat sheet, an all-or-nothing script runner, reads, and checks. |
| `fiquery/global` | One script, no bundler: sets `globalThis.fiquery`. |

fiquery runs in a Figma plugin's main thread, and needs nothing but the `figma` global. [Getting started](docs/getting-started.md) shows how to set up a plugin.

## Documentation

**Start here**
- [Why fiquery exists](docs/why.md): the problem, the traps, and where it came from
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
- [Using fiquery with AI agents](docs/agents.md): the full loop, from prompt to run
- [fiquery in Claude Code](docs/claude-code.md): install the plugin and ask for changes in plain words

**Look things up**
- [Side by side](docs/side-by-side.md): thirteen tasks, Plugin API next to fiquery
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

fiquery began inside Popover (`dotgui/popover`), a Figma design assistant, where it replaced a JSON command format as the way the model changes designs.

## License

MIT

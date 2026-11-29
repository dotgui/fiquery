# Getting started

fiquery runs inside a Figma plugin, in the plugin's main thread (the part that can see `figma`, not the UI iframe). There are three ways to get it there.

## 0. From Claude Code

If you just want Claude to change your designs, install the Claude Code plugin and skip the rest of this page: [fiquery in Claude Code](claude-code.md).

## 1. The playground plugin (the fastest way to try it)

[claude-plugin/figma-plugin](../claude-plugin/figma-plugin) is a small plugin with a text box: type fiquery, press ⌘↵, and it runs on your selection. It's the easiest way to learn the API, because every mistake comes back with a hint, and a failed script changes nothing.

1. Open the **Figma desktop app** (development plugins need the desktop app) and any design file.
2. **Plugins → Development → Import plugin from manifest…**, and choose `claude-plugin/figma-plugin/manifest.json`. It's prebuilt, so there's nothing to build first.
3. **Plugins → Development → fiquery**.
4. Select a frame, and try:
   ```js
   $('text').set({ fontWeight: 700 })
   ```
   Then **Outline selection** to see the frame the way a model sees it.

What the playground gives your script:
- `$` looks inside the selected layer, or the whole page when nothing is selected.
- `screen` is the selected layer as a collection: `screen.find('text')`, `screen.overlay(…)`.
- **On a copy** runs the script on a duplicate beside the selection, so you can try something without touching the original.
- `return` a value to see it, for example `return $('instance').main().names()`.

Things to try:

```js
// Everything that's an instance, and what of
return $('instance').main().names()

// Every hard-coded colour on the screen
return $('any', { fill: /^#/ }).names()

// A toast, pinned to the bottom
screen.overlay('<instance component="Toast" message="Saved"/>', 'bottom', 24)

// A new screen built from your components (use names from the file)
$.screen('Sketch', '<text value="Hello" font-size="24"/><Button>Continue</Button>', { gap: 16, p: 24 })
```

## 2. In your own plugin, with a bundler

```bash
npm install fiquery
```

```ts
// code.ts, bundled with esbuild, Vite, webpack or similar
import { fiquery } from 'fiquery'

const $ = fiquery()

$('text', { name: 'Price*' }).set({ fontWeight: 700 })
$('instance', { of: 'Button' }).props({ State: 'Disabled' })

await $.settle()   // wait for everything queued
figma.closePlugin()
```

`await $.settle()` matters: calls are queued and run in order, and closing the plugin before they finish would cut them off. See [Concepts](concepts.md#the-queue).

A minimal `manifest.json`:

```json
{
  "name": "My plugin",
  "id": "my-plugin",
  "api": "1.0.0",
  "main": "dist/code.js",
  "editorType": ["figma"]
}
```

A minimal build:

```bash
npx esbuild code.ts --bundle --format=iife --target=es2017 --outfile=dist/code.js
```

## 3. Without a bundler

`dist/fiquery.global.js` is a single script that sets `globalThis.fiquery`. Figma loads one main file, so put it in front of your own code:

```bash
cat node_modules/fiquery/dist/fiquery.global.js code.js > dist/code.js
```

```js
// code.js
const $ = fiquery()
$('text').set({ fontWeight: 700 })
$.settle().then(() => figma.closePlugin())
```

The agent tools are on `fiquery.agent` (`fiquery.agent.runScript`, `fiquery.agent.REFERENCE`…).

## Your first script, line by line

```js
const $ = fiquery({ root: figma.currentPage.selection[0] })
```
Makes a `$` that looks inside the selected layer. Leave out `root` to look in the whole page.

```js
$('text', { name: 'Price*' })
```
Finds every text layer whose name starts with "Price". `'Price*'` is a wildcard, and names ignore case.

```js
  .set({ fontWeight: 700, color: '#111111' })
```
Makes them bold and dark. fiquery loads the fonts, finds the family's bold style, and replaces the paint.

```js
const count = await $('text', { name: 'Price*' }).count()
```
Getters give back a promise; `await` it for the value.

## Things to know

- **Fonts load by themselves.** You never call `figma.loadFontAsync`.
- **Empty matches are fine.** `$('text', { name: 'Nope' }).hide()` does nothing and adds a warning to `$.report()`.
- **`documentAccess: "dynamic-page"`.** Some filters (`of`, `style`, `remote`, `detachedFrom`, and `fill` with a variable) use Figma's synchronous reads. They work unless your manifest sets `documentAccess: "dynamic-page"`.
- **Raw nodes are always there.** `await $('#12:34')` gives you an array of real Figma nodes, and `.get(0)` gives you the first one.

Next: [Concepts](concepts.md).

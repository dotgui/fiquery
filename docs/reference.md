# Reference

Every method, filter and option, tersely. For explanations and worked examples, start with the [guides](README.md).

## Contents

- [The model](#the-model)
- [Finding](#finding)
- [Moving around](#moving-around)
- [Changing](#changing)
- [Components and instances](#components-and-instances)
- [Tokens and styles](#tokens-and-styles)
- [Adding and removing layers](#adding-and-removing-layers)
- [Reading](#reading)
- [Everything else](#everything-else)
- [Safety](#safety)
- [For AI agents](#for-ai-agents)
- [What fiquery handles for you](#what-fiquery-handles-for-you)
- [Not covered yet](#not-covered-yet)
- [Notes](#notes)

## The model

jQuery's model, kept:
- **Collections.** `$(…)` makes a collection. Setters change every layer in it and return it, so calls chain. Getters read the first layer.
- **Callbacks.** `.each(function (i) { $(this)… })`. A function as a value gets `(index, old)`, with `this` set to the layer.
- **The stack.** Traversal returns a new collection, and `.end()` steps back to the one before.
- **Plugins.** `$.fn.extend({ … })` adds your own methods.
- **Empty matches.** An empty match does nothing, and it's reported as a warning.

**One difference: Figma is async.** Fonts, components and variables load asynchronously, so every call is queued and runs in the order it was made. A script reads top to bottom, as jQuery does. `await` a chain to wait for it, or a getter to get its value:

```js
const label = await $('#1:2').text()
const buttons = await $('instance', { of: 'Button' }).count()
```

To create a `$`:

```js
import { fiquery } from 'fiquery'

const $ = fiquery()                           // looks in the current page
const $ = fiquery({ root: someFrame })        // or inside a layer
const $ = fiquery({ atomic: true })           // journal changes so $.rollback() can undo them
const $ = fiquery({ builder })                // build markup your own way (e.g. a design-file importer)
```

## Finding

One call, the same everywhere:

```js
$(kind, filters)
```

| Kind | |
|---|---|
| `any` | every layer |
| `frame` `group` `section` `text` | as in Figma |
| `instance` `component` `componentSet` | as in Figma |
| `rectangle` `ellipse` `line` `vector` `polygon` `star` `boolean` `slice` | shapes |
| `image` | any layer showing a picture |
| `page` | pages |

| Filter | Means |
|---|---|
| `name` | the layer's name in the layers panel |
| `id` | the layer's id |
| `key` | a component's, set's or style's library key |
| `text` | its words: a text layer's characters, or the text inside a layer |
| `of` | instances: the component it's an instance of (name, set name, key or id) |
| `props` | component properties and variants by readable name: `{ State: 'Disabled', Label: 'Pay*' }` |
| `style` | uses this text, colour, stroke, effect or grid style |
| `fill`, `stroke` | painted with `'#hex'` or `'$variable'` |
| `variable` | bound to this variable anywhere |
| `visible`, `locked` | `true` or `false` (its own setting) |
| `nested` | inside another instance |
| `remote` | from a library |
| `detached`, `detachedFrom` | a frame that was an instance (of this component) |
| `has` | contains a match: `['instance', { of: 'Icon' }]` or `'image'` |
| `within` | where to look: `'selection'`, `'page'`, `'file'`, `'#id'`, a layer or a collection |
| `where` | any test: `node => …` |
| *a Figma property* | its own name: `{ layoutMode: 'VERTICAL' }`, `{ opacity: 0.5 }` |

Values match the same way for every filter:
- a plain value must match exactly; names and text ignore case
- `'Price*'` uses wildcards
- `/regex/` is a regular expression
- `['A', 'B']` matches any of these

```js
$('instance', { of: 'Button', props: { State: 'Default' } })
$('component', { key: 'a1b2c3…' })
$('text', { style: 'Body/16 Bold' })
$('text', { text: '*Total*' })
$('image', { within: 'selection' })
$('frame', { detachedFrom: 'Button' })            // design-system audit
$('#12:34')                                       // an id
$('text')                                         // a kind alone
```

**Where it looks:**
- Layers are searched in the root (the page, or the layer the `$` was made with), the root included.
- Components and component sets are searched in the whole file.
- `within` overrides either.

**Typos fail.** A misspelt filter fails with the list of filters. An old-style selector string such as `'text[name=Price]'` fails with the `(kind, filters)` form to use instead.

**Speed.** The kind goes to Figma's own fast search by type first (`findAllWithCriteria`), and the filters check what's left.

## Moving around

Every method that selects takes the same `(kind?, filters?)`, and an id works in place of a kind:

```js
.find(kind, filters)        // inside these layers (not the layers themselves)
.children  .parent  .parents  .closest  .siblings  .next  .prev  .nextAll  .prevAll
.filter(kind, filters | fn)  .not(kind, filters | fn)  .has(kind, filters)  .is(kind, filters)
.first()  .last()  .eq(i)  .slice(a, b)  .add(…)  .end()  .addBack()
.get(i)  .toArray()  .count()  .ids()  .names()  .map(fn)  .each(fn)  .index()  .page()
```

```js
$('frame', { name: 'Footer' }).find('instance', { of: 'Button' })
$.selection().find('instance').main().names()     // the components a selection uses, each once
$('#12:58').closest('frame', { name: 'Card*' })
```

## Changing

`.set({ … })` changes every match. Keys can be designers' words or Figma's own property names.

| Group | Keys |
|---|---|
| paint | `fill` (also `color`, `background`): `'#hex'`, `'rgb()'`, `'linear-gradient(…)'`, `'url(…)'`, `'$variable'` (bound) or a fill style's name; `stroke`; `border: '1 solid #ddd'`; `strokeWidth`; `strokeAlign`; `dash` |
| shape | `radius` (one value, or four; also `cornerRadius`), `cornerSmoothing`, `opacity`, `rotation`, `blend`, `overflow`, `visible` |
| effects | `shadow: '0 4 12 rgba(0,0,0,.2)'` (several by commas, `inset`, or an effect style's name), `blur`, `backgroundBlur` |
| size | `width` / `height`: px, `'fill'` or `'hug'`; `minWidth`, `maxWidth`, `minHeight`, `maxHeight`; `x`, `y` |
| auto layout | `direction`: `'horizontal'`, `'vertical'`, `'grid'` or `'none'` (also `layoutMode`); `gap` (a number or `'auto'`; also `itemSpacing`); `rowGap`; `padding: '12 16'`; `paddingTop`…; `align: 'top-left'` or `'center'`…; `justify`; `alignItems`; `wrap`; `position: 'absolute'` |
| text | `fontFamily`; `fontWeight` (700 becomes the family's Bold); `fontStyle`; `fontSize`; `lineHeight` (`24`, `'150%'` or `'auto'`); `letterSpacing`; `textAlign`; `verticalAlign`; `textCase`; `textDecoration`; `textResize`; `paragraphSpacing`; `maxLines`; `truncate`; `textStyle`. On a frame, these apply to its text layers. |

**Bound values:** `'$space/4'` on a number binds that variable. A function as a value gets `(index, old)`.

**Shortcuts:** `.text()`, `.fill()`, `.stroke()`, `.radius()`, `.opacity()`, `.shadow()`, `.blur()`, `.font()`, `.width()`, `.height()`, `.size()`, `.pos()`, `.layout()`, `.sizing()`, `.absolute()`, `.constraints()`, `.show()`, `.hide()`, `.toggle()`, `.lock()`, `.rotate()`, `.scale()`, `.mask()`, `.name()`.

**Text:**
- `.text('…')` sets a text layer, an instance's text property, or a frame's first text layer.
- `.range(0, 5).set({ fontWeight: 700, color: '#f00', link: 'https://…' })` styles part of a text layer.
- `.replaceText(/old/, 'new')` keeps the rest as it is.

**Raw Figma properties:** `.attr('name', value)`, also called `.prop`. `.data('key', value)` stores plugin data as JSON.

## Components and instances

```js
.props({ Label: 'Pay', 'Show icon': false, State: 'Hover', 'Badge/Count': 3 })   // readable names; variants too; "/" reaches a nested instance
.props()                                   // read them all: { Label: 'Pay', State: 'Hover', … }
.swap('Icon/Heart')  .swap('Button', { Style: 'Secondary' })
.main()                                    // the components these are instances of (a variant's set), each once
.instances()  .detachInstance()  .resetOverrides()  .copyOverrides(from)
.toComponent('Card', { description })      // the component (auto layout kept)
.addVariants({ 'State=Default': null, 'State=Hover': v => v.set({ fill: '#eee' }) })   // one per variant, laid out in a grid (≤ 30)
.combine('Name')                           // components in the collection into one set
.addProp('Label', 'text' | 'bool' | 'swap', default, 'text', { name: 'Label' })     // wired to its layers in every variant
.propDefs()  .description('…')
.replaceWithInstance('Card', { Title: '…' })   // same place, size and sizing
$.instance('Button', { props: { Label: 'Pay' } }).appendTo('#12:40')
```

## Tokens and styles

```js
.bind('fill', 'color/primary')   .bind({ gap: 'space/4', padding: 'space/6', radius: 'radius/md' })   .unbind('fill')
.mode('Theme', 'Dark')           .mode('Theme')     // read
.textStyle('Body/16 Bold')  .fillStyle(name)  .strokeStyle(name)  .effectStyle(name)  .gridStyle(name)   // no argument reads
$.createVariable('Colors', 'brand/500', 'color', { Light: '#6c5ce7', Dark: '#a29bfe' })
$.createStyle('paint', 'Brand/Primary', '#6c5ce7')
$.createStyle('text', 'Body/16', { fontFamily: 'Inter', fontSize: 16, lineHeight: '150%' })
$.createStyle('effect', 'Shadow/md', '0 4 12 rgba(0,0,0,.12)')
```

Variables are found locally first, then in the libraries the file can use (imported by key).

## Adding and removing layers

```js
.append(content)  .prepend  .before  .after  .appendTo(target)  .prependTo  .insertBefore  .insertAfter
.replaceWith(content)  .wrap('<row gap="8"/>' | { padding: 12 })  .unwrap()
.remove(kind?, filters?)  .empty()      // remove(kind, filters) keeps to the collection's own layers that match, as in jQuery
.clone()                                   // Figma's clone: the same parent
.duplicate('Checkout / Paid')              // beside it, clear of anything in the way: a new screen
.overlay(content?, 'bottom' | 'top' | 'center' | 'top-right' …, offset)    // pinned over a layer, out of its auto layout
.group('Name')  .ungroup()  .flatten()  .boolean('union' | 'subtract' | 'intersect' | 'exclude')  .outlineStroke()  .order('front' | 'back' | n)
```

**Content** can be markup, a collection, a layer or layers. With several targets, the later ones get copies, as in jQuery.

**Markup** builds real layers:
- tags: `<frame>`, `<row>` and `<col>` (auto layout), `<text value="…">`, `<rect>`, `<ellipse>`, `<line>`, `<img src>`, `<svg>`, `<instance component="Button" label="Pay"/>`
- **component tags:** a capitalised tag is a component in the file: `<Button State="Disabled">Pay</Button>`. Attributes set its properties and variants by readable name, and the words inside go to its text property. Use `<instance component="Icon/Heart"/>` for names that can't be tags.
- attributes: as in `.set()`, plus `.gui`'s short ones (`w`, `h`, `p`)

Pass `builder` to `fiquery()` to build markup your own way: a design-system importer can plug in there, so markup comes out with your components, variables and styles. Return `null` to fall back to the built-in builder.

```js
$('#12:40').append('<row gap="8" p="12" w="fill"><instance component="Button" label="Pay"/></row>')
$('#12:34').overlay('<instance component="Toast" message="Saved"/>', 'bottom', 96)
```

## Reading

```js
await $('#12:34').outline(8, { max: 3500 })   // one line per layer: #id kind "name" W×H [layout] sizing fill text style "of Component" props
await $('#12:34').lint()                      // zero sizes, empty or clipped text, parts cut off, fill inside hug; then loose colours, no text style, default names, detached, contrast, tap size
await $('#12:34').lint({ system: false })     // the layout checks only
await $('#12:34').set('fill')                 // a value: '#ffffff' or '$color/bg'
await $.components('Button')                  // the file's components and sets, with their properties
await $.variables()
await $.styles()
await $('#12:34').cssCode()                   // Figma's CSS
```

The outline is built for agents: compact, with ids to act on, and kinds named as `$()` takes them.

## Everything else

- **Grids:** `.grid({ rows, cols, gap })` and `.cell(row, col, { rowSpan, colSpan })` for grid auto layout; `.layoutGrid({ columns: 12, gutter: 24, margin: 32 })`.
- **Pictures and export:** `.image(url | bytes, 'fill' | 'fit' | 'crop' | 'tile')`, `.export({ format: 'PNG', scale: 2 })`.
- **Prototyping:** `.navigateTo('#12:80', { trigger: 'click', transition: 'smart', duration: 300 })`, `.reactions([...])`.
- **Dev Mode:** `.annotate('**Tap** opens the cart', { category: 'Interaction' })`, `.devStatus('ready')`.
- **New screens:** `$.screen(name, markup?, options?)` makes a vertical auto layout frame (390 wide and white unless `options` say otherwise; `options` take the same keys as `.set()`), placed to the right of everything on the page, with the markup inside.
- **The canvas:** `$.selection()`, `$.page(name)`, `.select()` (switches page if needed), `.zoom()`.
- **Utilities:** `$.root(layer)`, `$.component(spec)`, `$.variable(name)`, `$.style(name, type)`, `$.create(kind, values)`, `$.notify()`, `$.on(event, fn)`, `$.color()`, `$.extend()`, `$.each()`.

## Safety

- **Atomic scopes.** With `fiquery({ atomic: true })`, every change is journalled and removals wait. `$.rollback()` puts changes back and removes new layers; `$.commit()` makes removals final.
- **Waiting and reporting.** `$.settle()` waits for everything queued and gives the first error. `$.report()` lists what was made and changed, a log, warnings and the error.
- **Errors with hints:**
  - `no property "Lable"` (It has: Label, Show icon)
  - `"Button" has no variant State=Pressed` (Its variants: State=Default|Disabled)
  - `#1:2 can't fill width` (Its parent needs auto layout to fill.)
  - `no filter "nmae"` (Filters: name, text, …)
- **One undo step.** `$.transaction(fn)` makes the whole change one step in Figma's undo.

## For AI agents

`fiquery/agent`: the cheat sheet, `runScript`, `readLayer`, `shot`, and script checks. See [agents.md](agents.md).

## What fiquery handles for you

- **Fonts and text:**
  - Every font a text layer uses is loaded before it changes.
  - A weight is matched to the family's style name: 700 becomes "Bold", 600 "Semi Bold" or "SemiBold", whichever the font has.
  - Text a component property drives is set through the property, because Figma ignores a direct edit.
- **Sizing:**
  - Fill and hug are set once a layer is in its parent.
  - Layout comes first, then size (`resize` resets sizing), then sizing.
- **Paints and variables:**
  - Paints are replaced, never mutated.
  - A paint bound to a variable is a new paint, so it is reassigned.
- **Components:**
  - Property keys are readable (`Label`, not `Label#12:0`).
  - Variant values match in any case, and a swap property takes a component's name.
  - Definitions are read from the set, never from a variant.
  - `combineAsVariants` piles variants at 0,0, so they're laid out in a grid.
- **Copies:** in a copy, the original's ids find the copy's layers, so you can work on a duplicate with ids you read from the original.

## Not covered yet

- **Vector network editing:** through `.attr()` only.
- **Slots, measurements, dev resources, relaunch data.**
- **Other editors:** FigJam, Slides and Buzz node types.
- **Beta and plan-gated features:** shaders, motion, the beta effects (noise, texture, glass), video.

## Notes

- **Running scripts.** Figma's `new Function` takes plain ASCII parameter names only. To run model-written scripts, pass `$` under another name and set it inside: `new Function('fq', '"use strict"; const $ = fq; …')`.
- **Some filters read synchronously.** `of`, `style`, `remote`, `detachedFrom`, and `fill` with a variable use Figma's sync reads. Those work unless your manifest sets `documentAccess: "dynamic-page"`.

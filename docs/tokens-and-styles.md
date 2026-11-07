# Tokens and styles

Design tokens are Figma **variables** (colours, numbers, strings and booleans, with a value per **mode** such as Light and Dark). **Styles** are the older, named presets for text, paint, effects and grids. figuery lets you use both by name.

## Binding variables

```js
$('#12:40').bind('fill', 'color/surface')
$('#12:40').bind({ gap: 'space/4', padding: 'space/6', radius: 'radius/md' })
$('#12:40').unbind('fill')
```

Or inline in `.set()`, with a `$` in front:

```js
$('#12:40').set({ fill: '$color/surface', gap: '$space/4', radius: '$radius/md' })
```

What you can bind: `fill`, `stroke`, `gap`, `padding` (all four sides, or `paddingTop`…), `radius` (all four corners), `width`, `height`, `opacity`, `strokeWidth`, and the other numeric fields Figma allows.

What figuery handles for you:
- Variables are found by name: local ones first, then the libraries the file can use (imported by key).
- A colour binding builds a new paint and puts it back, because Figma's paints are read-only and binding returns a new one.
- `radius` and `padding` bind every corner and side, which is what Figma's own guidance recommends.

## Modes

```js
$('#12:34').mode('Theme', 'Dark')       // show this screen in dark mode
await $('#12:34').mode('Theme')         // read: 'Dark'
```

A wrong name comes back with the modes there are:

```
"Theme" has no mode "Night"
  Its modes: Light, Dark.
```

## Styles

```js
$('text', { name: 'Price*' }).textStyle('Body/16 Bold')
$('#12:40').fillStyle('Surface/Raised')
$('#12:40').effectStyle('Shadow/md')
$('#12:40').strokeStyle('Border/Subtle')
$('#12:34').gridStyle('12 columns')

await $('#12:51').textStyle()      // read: 'Body/16 Bold'
```

A style's name also works as a value in `.set()`: `.set({ fill: 'Surface/Raised', shadow: 'Shadow/md' })`.

## Listing what the file has

```js
await $.variables()        // collections, their modes and variables
await $.variables('color') // only names containing "color"
await $.styles()           // text, fill and effect styles
```

```
Theme [Light, Dark]: color/primary, color/surface, color/text
text: Body/16, Body/16 Bold, Heading/24
fill: Surface/Raised
effect: Shadow/md
```

## Creating tokens and styles

```js
// A variable, with a value per mode. The collection and modes are made if they're missing.
await $.createVariable('Colors', 'brand/500', 'color', { Light: '#6c5ce7', Dark: '#a29bfe' })
await $.createVariable('Spacing', 'space/4', 'number', 16)
await $.createVariable('Colors', 'color/primary', 'color', { Light: '$brand/500', Dark: '$brand/500' })  // an alias

// Styles
await $.createStyle('paint', 'Brand/Primary', '#6c5ce7')
await $.createStyle('text', 'Body/16', { fontFamily: 'Inter', fontSize: 16, lineHeight: '150%' })
await $.createStyle('effect', 'Shadow/md', '0 4 12 rgba(0,0,0,.12)')
```

## Settings, renaming and removing

A variable's settings go with its values. Each is optional:

```js
$.createVariable('Colors', 'brand/500', 'color', { Light: '#6c5ce7', Dark: '#a29bfe' }, {
  description: 'Primary actions and links',   // the "how to use" text in the Variables panel
  scopes: ['fill', 'stroke'],                 // where it can be picked (or Figma's names: ALL_FILLS, GAP…)
  code: { web: 'var(--brand-500)', ios: 'Color.brand500' },  // what Dev Mode shows
  hidden: false,                              // true keeps it out of the published library
})
```

Scopes in designer words: `fill`, `frame-fill`, `shape-fill`, `text-fill`, `stroke`, `effect`, `radius`, `size`, `gap`, `stroke-width`, `effect-size`, `opacity`, `text`, `font-family`, `font-style`, `font-weight`, `font-size`, `line-height`, `letter-spacing`, `paragraph-spacing`, `paragraph-indent`, `all`.

`$.createStyle` updates a style that already has the name rather than making a second one.

```js
$.renameVariable('lavender/9', 'brand/9', 'radix')   // keeps its values and every binding
$.removeVariable('old/grey')
$.renameCollection('radix', 'Brand')
$.removeCollection('Scratch')                        // and all its variables
$.renameMode('Brand', 'Mode 1', 'Light')
$.removeMode('Brand', 'High contrast')               // a collection keeps one mode at least
$.renameStyle('Body/16', 'Body/Regular')
$.removeStyle('Old/Shadow')
```

In an all-or-nothing script, removals happen only when it finishes, and renames and setting changes are put back if it fails, so a failed script leaves the file as it was. A name that isn't there fails with the closest ones.

## Finding by token

Filters work with tokens too:

```js
$('any', { fill: '$color/primary' })      // painted with this variable
$('any', { variable: 'space/*' })         // bound to any spacing variable
$('text', { style: 'Body/16 Bold' })      // using this text style
$('any', { fill: /^#/ })                  // hard-coded colours (not bound)
```

## Recipes

**Bind every hard-coded brand purple to the token:**
```js
$('any', { fill: '#6c5ce7' }).bind('fill', 'color/primary')
```

**Every card on tokens:**
```js
$('frame', { name: 'Card*' }).set({ fill: '$color/surface', padding: '$space/4', radius: '$radius/md', gap: '$space/2' })
```

**A dark copy of a screen, beside it:**
```js
$('#12:34').duplicate('Product / Dark').mode('Theme', 'Dark')
```

**An audit of hard-coded colours:**
```js
return $('any', { fill: /^#/ }).map(function () { return `${this.name}` })
```

**Move every Body/14 text up to Body/16:**
```js
$('text', { style: 'Body/14' }).textStyle('Body/16')
```

Next: [Adding layers and markup](layers-and-markup.md).

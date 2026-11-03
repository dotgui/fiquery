# Changing layers

`.set({ … })` changes every layer in a collection. Keys can be designers' words (CSS-like) or Figma's own property names, whichever comes to mind first.

```js
$('frame', { name: 'Card*' }).set({ fill: '#ffffff', radius: 12, padding: '16 20', shadow: '0 4 12 rgba(0,0,0,.08)' })
$('frame', { name: 'Card*' }).set({ cornerRadius: 12, itemSpacing: 8 })   // Figma's names work too
```

## What `.set()` takes

### Paint

| Key | Values |
|---|---|
| `fill` (also `color`, `background`) | `'#6c5ce7'`, `'#6c5ce780'`, `'rgb(108 92 231)'`, `'linear-gradient(90deg, #fff, #000)'`, `'url(https://…)'`, `'$color/primary'` (bound to the variable), or a fill style's name |
| `stroke` | the same values |
| `border` | `'1 solid #dddddd'` |
| `strokeWidth`, `strokeAlign`, `dash` | numbers; `'inside'`, `'outside'`, `'center'`; a dash pattern |

On a text layer, `color` and `fill` both set the text colour.

### Shape and effects

| Key | Values |
|---|---|
| `radius` (also `cornerRadius`) | `12`, or four values `'12 12 0 0'` |
| `cornerSmoothing`, `opacity`, `rotation`, `blend`, `overflow`, `visible` | as in Figma |
| `shadow` | `'0 4 12 rgba(0,0,0,.2)'`; several separated by commas; `inset`; or an effect style's name |
| `blur`, `backgroundBlur` | a radius |

### Size and position

| Key | Values |
|---|---|
| `width`, `height` | a number, `'fill'` (fill the parent) or `'hug'` (hug the contents) |
| `minWidth`, `maxWidth`, `minHeight`, `maxHeight` | numbers |
| `x`, `y` | numbers |

### Auto layout

| Key | Values |
|---|---|
| `direction` (also `layoutMode`) | `'horizontal'`, `'vertical'`, `'grid'` or `'none'` |
| `gap` (also `itemSpacing`) | a number, or `'auto'` (space between) |
| `rowGap` | a number (when wrapping) |
| `padding` | `12`, `'12 16'` or `'12 16 8 16'`; also `paddingTop`… |
| `align` | where the children sit: `'top-left'`, `'center'`, `'bottom-right'`… |
| `justify`, `alignItems` | CSS-style: `'space-between'`, `'center'`, `'start'`, `'end'` |
| `wrap` | `true` or `false` |
| `position` | `'absolute'` takes the layer out of its parent's auto layout |

### Text

| Key | Values |
|---|---|
| `fontFamily`, `fontSize`, `fontStyle` | as you'd expect |
| `fontWeight` | `400`, `600`, `700`… matched to the family's own style names |
| `lineHeight` | `24`, `'150%'` or `'auto'` |
| `letterSpacing` | `0.5`, `'2%'`, `'0.02em'` |
| `textAlign`, `verticalAlign` | `'left'`, `'center'`, `'right'`, `'justified'`; `'top'`, `'center'`, `'bottom'` |
| `textCase`, `textDecoration` | `'uppercase'`, `'lowercase'`, `'capitalize'`; `'underline'`, `'strikethrough'` |
| `textResize`, `paragraphSpacing`, `maxLines`, `truncate` | as in Figma |
| `textStyle` | a text style's name |

**On a frame, text keys apply to the text layers inside it:**

```js
$('#12:40').set({ fontWeight: 600 })     // every text layer in the footer
```

## Shortcuts

Shorter ways to say common things, all chainable:

```js
.text('Pay now')                    .fill('#111111')        .stroke('#dddddd')
.radius(12)       .opacity(0.5)     .shadow('0 2 8 #0002')  .blur(4)
.font({ family: 'Inter', weight: 600, size: 16 })
.width(320)       .height('hug')    .size(320, 'hug')       .pos(24, 24)
.layout({ direction: 'vertical', gap: 12, padding: 16 })
.sizing('fill', 'hug')              .absolute()             .constraints('stretch', 'max')
.show()  .hide()  .toggle()         .lock()  .unlock()
.rotate(45)       .scale(2)         .mask()                 .name('Card / Default')
```

## Text

```js
$('#12:50').text('Air Max 90')            // a text layer
$('#12:58').text('Pay now')               // an instance: its text property
$('frame', { name: 'Card' }).text('Hi')   // a frame: its first text layer
```

**Part of a text layer:**
```js
$('#12:50').range(0, 3).set({ fontWeight: 700, color: '#e5484d' })
$('#12:50').range(10).set({ link: 'https://example.com' })     // from 10 to the end
```

**Find and replace, keeping the styling:**
```js
$('text').replaceText(/\$(\d+)/, '€$1')
```

What figuery handles for you:
- Every font the layer uses is loaded before it changes.
- `fontWeight: 700` becomes the family's "Bold", whatever it's called ("Bold", "Bold 700"…); 600 becomes "Semi Bold" or "SemiBold", whichever the font has.
- Text that a component property drives is set through the property, because Figma ignores a direct edit there.

## Sizing and auto layout

```js
$('#12:40').set({ direction: 'horizontal', gap: 8, padding: '12 16', align: 'center' })
$('#12:58').set({ width: 'fill' })      // fill the footer's width
$('#12:40').set({ height: 'hug' })      // hug its contents
```

What figuery handles for you:
- **Order.** Layout is set first, then the size (`resize` resets sizing), then fill or hug.
- **Fill and hug wait for a parent.** Figma only allows them on a layer inside auto layout. When you set them on a new layer, figuery applies them once the layer is placed.
- **Errors explain why.** `#1:2 can't fill width` comes with the hint `Its parent needs auto layout to fill.`

## Values from functions

A function as a value gets `(index, old value)`, with `this` set to the layer:

```js
$('text', { name: 'Step*' }).text((i) => `Step ${i + 1}`)
$('frame', { name: 'Bar*' }).set({ width: (i) => 40 + i * 40 })
```

## Bound values

`'$name'` binds a variable instead of setting a raw value:

```js
$('#12:40').set({ fill: '$color/surface', gap: '$space/4', padding: '$space/6', radius: '$radius/md' })
```

More in [Tokens and styles](tokens-and-styles.md).

## Reading a value

`.set('key')` with no value reads it from the first layer, in the same words:

```js
await $('#12:51').set('fill')        // '#6c5ce7', or '$color/primary' when it's bound
await $('#12:40').set('gap')         // 8
```

## Raw Figma properties and plugin data

```js
$('#12:34').attr('clipsContent', false)           // any property, by Figma's name (also .prop)
await $('#12:34').attr('layoutWrap')              // read one
$('#12:34').data('status', { reviewed: true })    // plugin data, stored as JSON
await $('#12:34').data('status')                  // { reviewed: true }
```

## Recipes

**Every price bold and brand-coloured:**
```js
$('text', { name: 'Price*' }).set({ fontWeight: 700, color: '$color/primary' })
```

**Cards with more breathing room:**
```js
$('frame', { name: 'Card*' }).set({ padding: '20 24', gap: 12 })
```

**A row of buttons spread across the width:**
```js
$('#12:40').set({ direction: 'horizontal', justify: 'space-between', width: 'fill' })
```

**Prices in euros:**
```js
$('text', { name: 'Price*' }).replaceText('$', '€')
```

**Hide every promo on every screen of the page:**
```js
$('frame', { name: 'Promo*', within: 'page' }).hide()
```

Next: [Components and instances](components.md).

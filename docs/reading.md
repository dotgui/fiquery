# Reading a design

Before you (or a model) can change a screen, you have to see it. figuery has reads for that: some for people, and some shaped for models.

## Getters

Getters read the first layer in a collection, and give back a promise:

```js
await $('#12:50').text()          // 'Air Max 90'
await $('#12:58').props()         // { Style: 'Primary', State: 'Default', Label: 'Add to cart' }
await $('#12:51').set('fill')     // '#6c5ce7', or '$color/primary' when it's bound
await $('#12:51').textStyle()     // 'Body/16 Bold'
await $('#12:34').mode('Theme')   // 'Light'
await $('#12:34').attr('layoutMode')
await $('#12:34').data('status')
```

These read every layer:

```js
await $('text').count()
await $('text').ids()
await $('text').names()
await $('text').map(function () { return this.characters.length })
```

## The outline

```js
await $('#12:34').outline()
```

One line per layer, indented by depth, with what a model needs to act on it:

```
#12:34 frame "Product" 390×844 [V gap16 p24,20 a:min/min] fill:#ffffff
  #12:50 text "Title" 350×29 fill/hug "Air Max 90" style:"Heading/24"
  #12:51 text "Price" 350×22 fill/hug fill:#6c5ce7 "$120" Inter Bold 18
  #12:55 frame "Promo" 350×64 [H gap8 p12 a:min/center] fill/hug fill:#6c5ce7 r12
  #12:40 frame "Footer" 390×80 [H gap8 p16,20 a:max/center] fill/fixed
    #12:58 instance "Add to cart" 120×44 hug/hug of Button {Style=Primary, State=Default} Label="Add to cart"
  #12:56 frame "Badge" 64×24 hidden
```

How to read a line:

| Part | Means |
|---|---|
| `#12:58` | the id: `$('#12:58')` acts on it |
| `instance` | the kind, as `$()` takes it |
| `"Add to cart"` | the name |
| `120×44` | width × height |
| `@24,24` | position, shown only when the layer isn't placed by auto layout |
| `[V gap16 p24,20 a:min/min]` | auto layout: **V**ertical, **H**orizontal or **G**rid; the gap; the padding; the alignment |
| `fill/hug` | how it sizes inside auto layout: width/height, each `fill`, `hug` or `fixed` |
| `fill:#6c5ce7` | its fill: a colour, `$variable`, or `"Style name"` |
| `stroke:…` `r12` `o50%` | stroke, corner radius, opacity |
| `"$120"` | a text layer's words |
| `Inter Bold 18` or `style:"Body/16"` | its font, or its text style |
| `of Button {Style=Primary, State=Default}` | an instance's component and variant |
| `Label="Add to cart"` | its other properties |
| `hidden` | not visible |

**Options:**

```js
await $('#12:34').outline(3)                       // only 3 levels deep (the default is 8)
await $('#12:34').outline(8, { max: 3500 })        // at most about 3,500 characters
await $('#12:34').outline(8, { offset: 120 })      // carry on from line 120
```

When an outline is cut short, its last line says where to carry on: `… 84 more (offset 120)`.

**Why it looks like this.** Every line starts with the id the model will act on, and names the kind the way `$()` takes it. It's dense: a typical screen fits in a few hundred tokens, whereas the same information as JSON takes several times as many.

## Lint

```js
await $('#12:34').lint()
```

```
#12:61 "Empty" has no text
#12:62 "Description" may be clipped (fixed box, more text than fits)
#12:63 "Badge" sticks out of a clipping parent
#12:64 "Spacer" is 0×44
#12:65 "Row" fills a parent that hugs it
```

It looks for things that are often mistakes: zero sizes, empty text, text that won't fit, layers cut off by a clipping parent, and a layer set to fill a parent that hugs it.

After those it lists what's off the file's design system: a colour that isn't a variable or style, and text with no text style (both only on a screen that uses them elsewhere), Figma's default names (`Frame 12`), detached components, text with too little contrast against a plain background (4.5:1, or 3:1 for large text), and buttons, switches and the like smaller than 24×24. Layers inside instances are the component's, so they're left out. `.lint({ system: false })` reads the layout checks only. `figuery/agent`'s `runScript` lints every layer a script made or changed, so a model hears about these straight away.

## The file

```js
await $.components()        // every component and set, with its properties
await $.components('Card')  // names containing "Card"
await $.variables()         // variable collections, modes and variables
await $.styles()            // text, fill and effect styles
```

```
set "Button" #3:1 {Style=Primary|Secondary, State=Default|Disabled, Label:text}
component "Toast" #9:1 {Message:text}
```

## Code and pictures

```js
await $('#12:34').cssCode()                         // Figma's CSS for the layer
await $('#12:34').export({ format: 'PNG', scale: 2 })  // bytes
await $('#12:34').export({ format: 'SVG_STRING' })     // an SVG string
```

For models, `figuery/agent` has `shot({ id, max })`, which gives back a base64 PNG at a size you choose.

## Recipes

**What's on this screen, for a prompt:**
```js
const outline = await $('#12:34').outline(8, { max: 3500 })
```

**Which components a screen uses:**
```js
await $('#12:34').find('instance').main().names()
```

**All the words on a screen:**
```js
await $('#12:34').find('text').map(function () { return this.characters })
```

**Which layers still use hard-coded colours:**
```js
await $('#12:34').find('any', { fill: /^#/ }).names()
```

Next: [Errors and safety](safety.md).

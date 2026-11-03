# Finding layers

Every search in figuery has the same shape:

```js
$(kind, filters)
```

The **kind** says what sort of layer to find, and the **filters** narrow it down. The same two arguments work everywhere: in `$()`, `.find()`, `.filter()`, `.not()`, `.is()`, `.has()`, `.closest()`, `.parents()`, `.children()`, `.siblings()`…

## Kinds

| Kind | Finds |
|---|---|
| `any` | every layer |
| `frame` `group` `section` `text` | as in Figma |
| `instance` `component` `componentSet` | as in Figma (`set` works too) |
| `rectangle` `ellipse` `line` `vector` `polygon` `star` `boolean` `slice` | shapes (`rect` works too) |
| `image` | any layer showing a picture, whatever its type |
| `page` | pages |

A kind alone finds every layer of that kind: `$('text')`.

## Filters

| Filter | Matches | Example |
|---|---|---|
| `name` | the name in the layers panel | `{ name: 'Price*' }` |
| `id` | the layer's id | `{ id: '12:34' }` |
| `text` | a text layer's words, or the words anywhere inside a layer | `{ text: '*Total*' }` |
| `of` | instances of a component (by name, set name, key or id) | `{ of: 'Button' }` |
| `props` | instance properties and variants, by readable name | `{ props: { State: 'Default' } }` |
| `style` | layers using a text, colour, stroke, effect or grid style | `{ style: 'Body/16 Bold' }` |
| `fill`, `stroke` | painted with a colour or a variable | `{ fill: '#6c5ce7' }`, `{ fill: '$color/primary' }` |
| `variable` | bound to a variable anywhere | `{ variable: 'space/*' }` |
| `key` | a component's, set's or style's library key | `{ key: 'a1b2c3…' }` |
| `visible`, `locked` | the layer's own setting | `{ visible: false }` |
| `nested` | inside another instance | `{ nested: false }` |
| `remote` | from a library | `{ remote: true }` |
| `detached`, `detachedFrom` | frames that used to be instances (of this component) | `{ detachedFrom: 'Button' }` |
| `has` | contains a match | `{ has: ['instance', { of: 'Icon' }] }` |
| `within` | where to look | `{ within: 'selection' }` |
| `where` | any test you write | `{ where: (node) => node.width > 300 }` |
| any Figma property | that property, by Figma's name | `{ layoutMode: 'VERTICAL' }`, `{ opacity: 0.5 }` |

Filters combine: a layer has to pass every one.

```js
$('instance', { of: 'Button', props: { State: 'Default' }, visible: true })
```

A misspelt filter fails straight away, and the error lists the real ones:

```
no filter "nmae"
  Filters: name, id, key, text, of, props, style, fill, stroke, variable, visible, …
```

## How values match

The same rules apply to every filter:

| You write | It matches |
|---|---|
| `'Price'` | exactly "Price". Names and text ignore case, so "price" matches too |
| `'Price*'` | a wildcard: "Price", "Price old", "Price / Sale" |
| `/^Price \d+$/` | a regular expression |
| `['Title', 'Total']` | any of these (each can be a wildcard or a regex) |

```js
$('text', { name: ['Title', 'Subtitle'] })
$('frame', { name: /^Card \d+$/ })
$('any', { fill: ['#000000', '#111111'] })
```

## Ids

Ids look like `12:34`, as Figma shows them. Put a `#` in front:

```js
$('#12:34')
$('#12:34, #12:58')
$('frame', { name: 'Footer' }).find('#12:58')
```

Ids are the most precise way to point at a layer, and they're what `.outline()` prints, so a model can read a screen and then act on exactly the layers it saw.

**Ids in copies.** When you work on a copy made by `.duplicate()` (or `runScript({ copyOf })`), the original's ids find the copy's layers. You can read ids from the original and use them on the copy.

## Where it looks

- **Layers** are searched in the root (the page, or the layer `$` was made with), the root included.
- **Components and component sets** are searched in the whole file.
- **`within`** overrides either:

| `within` | Looks in |
|---|---|
| `'selection'` | the selected layers |
| `'page'` | the current page |
| `'file'` | every page (loads them all first) |
| `'#12:34'`, a layer, or a collection | inside it |

```js
$('image', { within: 'selection' })
$('frame', { detachedFrom: 'Button', within: 'file' })
```

## Moving around

Once you have a collection, you can move from it:

```js
.find(kind, filters)          // inside these layers (not including them)
.children(kind?, filters?)    // direct children
.parent()  .parents(kind?, filters?)  .closest(kind, filters)
.siblings()  .next()  .prev()  .nextAll()  .prevAll()
```

And narrow it:

```js
.filter(kind, filters)   .filter(fn)         // keep the matches
.not(kind, filters)      .not(fn)            // drop the matches
.has(kind, filters)                          // keep those containing a match
.first()  .last()  .eq(i)  .slice(a, b)
.add(other)  .end()  .addBack()
```

And ask about it:

```js
await $('#12:58').is('instance', { of: 'Button' })   // true or false
await $('text').count()
await $('text').ids()      // ['12:50', '12:51', …]
await $('text').names()
await $('#12:58').index()  // its position among its siblings
```

## Recipes

**Every button inside the footer:**
```js
$('frame', { name: 'Footer' }).find('instance', { of: 'Button' })
```

**The card a layer sits in:**
```js
$('#12:58').closest('frame', { name: 'Card*' })
```

**Frames that hold an icon:**
```js
$('frame', { has: ['instance', { of: 'Icon*' }] })
```

**Which components a selection uses, each once:**
```js
await $.selection().find('instance').main().names()
```

**Hard-coded colours (not bound to a variable):**
```js
$('any', { fill: /^#/ })
```

**Layers bound to any spacing token:**
```js
$('any', { variable: 'space/*' })
```

**A design-system audit:**
```js
await $('frame', { detachedFrom: 'Button', within: 'file' }).ids()   // detached copies of Button
await $('instance', { remote: false, of: 'Button' }).count()         // local Buttons
```

**Anything you can test:**
```js
$('text', { where: (n) => n.characters.length > 80 })    // long text
$('frame', { where: (n) => n.width > 1200 })            // desktop-sized frames
```

## Speed

The kind goes to Figma's own fast search by type (`findAllWithCriteria`) first, and the filters only check what's left. So `$('text', { name: 'Price*' })` is much faster than `$('any', { name: 'Price*' })` on a big file. Give the kind when you know it.

## Old-style selector strings

Earlier versions took CSS-like selectors such as `'text[name^=Price]'`. Those now fail, and the error shows the form to use:

```
"text[name=Price]" isn't a kind of layer
  Find with $(kind, filters): $('text', { name: 'Price*' }), $('instance', { of: 'Button' }). Kinds: any, frame, …
```

Next: [Changing layers](changing.md).

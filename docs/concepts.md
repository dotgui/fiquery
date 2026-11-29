# Concepts

If you know jQuery, you know most of fiquery. This page covers the model, and the one way it differs from jQuery: Figma is asynchronous, so every call is queued.

## `$` and its root

```js
import { fiquery } from 'fiquery'

const $ = fiquery()                       // looks in the current page
const $ = fiquery({ root: frame })        // looks inside one layer (a screen, say)
const $ = fiquery({ atomic: true })       // records every change, so $.rollback() can undo it
```

Each `fiquery()` call gives you a fresh `$` with its own queue, root and record of changes. You can change the root later with `$.root(layer)`.

Components and component sets are the exception: they're searched in the whole file, whatever the root is, because that's where they live.

## Collections

`$(…)` makes a **collection**: an ordered list of layers.

```js
$('text', { name: 'Price*' })       // every matching layer
$('#12:34')                         // one layer, by id
$('#12:34, #12:35')                 // several ids
$(node)                             // a Figma node
$([a, b])                           // several
$(otherCollection)                  // another collection
$('<row gap="8"/>')                 // new layers, built from markup
```

**Setters change every layer** in the collection and return the collection, so calls chain:

```js
$('text', { name: 'Price*' }).set({ fontWeight: 700 }).show()
```

**Getters read the first layer:**

```js
await $('text', { name: 'Price*' }).text()     // the first price's words
await $('#12:58').props()                      // { Style: 'Primary', State: 'Default', Label: 'Add to cart' }
```

**Some getters read all of them:** `.count()`, `.ids()`, `.names()`, `.map(fn)`.

## The queue

Much of Figma's API is asynchronous: fonts, components, variables and styles all load in the background. If fiquery made you `await` every call, scripts would be littered with `await`, and a forgotten one would mean silent bugs.

Instead, **every call is queued and runs in the order you wrote it.** A script reads top to bottom, just as it would in jQuery:

```js
$('#12:50').text('First')
$('#12:50').text('Second')
const now = await $('#12:50').text()     // 'Second'
```

You only `await` when you want something back:

| You write | You get |
|---|---|
| `$('…').set(…)` | The collection, right away. The change happens in order. |
| `await $('…').set(…)` | The layers (an array of Figma nodes), once the change is done. |
| `await $('…').text()` | The value. |
| `await $.settle()` | Waits for everything queued. Gives back the first error, or `null`. |

**When it matters:** before `figma.closePlugin()`, before reading the file with the raw API, and at the end of a script whose result you need. `fiquery/agent`'s `runScript` settles for you.

## Traversal and the stack

Methods that select return a **new** collection. `.end()` steps back to the one before:

```js
$('frame', { name: 'Footer' })
  .find('instance', { of: 'Button' }).props({ State: 'Disabled' })
  .end()                                      // back to the footer
  .set({ background: '#fafafa' })
```

Every method that selects takes the same `(kind, filters)` as `$()` does. See [Finding layers](finding.md).

## Callbacks

`.each` gives you each layer as `this`, and its index:

```js
$('text', { name: 'Step*' }).each(function (i) {
  $(this).text(`Step ${i + 1}`)
})
```

A **function as a value** gets `(index, old value)`:

```js
$('text', { name: 'Price*' }).text((i, old) => old.replace('$', '€'))
$('frame', { name: 'Card*' }).set({ width: (i, old) => old + 16 })
```

## Your own methods

```js
$.fn.extend({
  danger() { return this.set({ fill: '#e5484d', color: '#ffffff' }) },
})

$('instance', { of: 'Badge' }).danger()
```

Inside a method, `this` is the collection. Return it (or a setter's result) so the call chains.

## Empty matches

An empty match is not an error. Like jQuery, fiquery does nothing:

```js
$('text', { name: 'Nope' }).hide()     // nothing happens
```

But it is recorded, because "nothing happened" is usually something you want to know:

```js
$.report().warnings     // ['$(\'text\', { name: "Nope" }) matched nothing']
```

## What happened: `$.report()`

```js
await $.settle()
$.report()
// {
//   made: ['31:4'],                  layers this $ created
//   changed: ['16:1', '17:1'],       layers it changed
//   log: ['css #16:1 #17:1', …],     what it did, step by step
//   warnings: ['… matched nothing'],
//   error: null, hint: null
// }
```

## Errors

A call that can't do what it was asked fails with a message, and a hint that says what *is* there:

```
"Add to cart" has no property "Lable"
  It has: Style, State, Label.
```

After an error, the calls queued after it don't run. `await $.settle()` gives you the error, and `$.report()` includes it. To undo what ran before it, use an atomic `$`. See [Errors and safety](safety.md).

## Getting at the raw API

```js
const nodes = await $('text', { name: 'Price*' })    // Figma nodes
const node = await $('#12:34').get(0)                // the first one
$('#12:34').attr('clipsContent', false)              // any Figma property, by its own name
```

Next: [Finding layers](finding.md).

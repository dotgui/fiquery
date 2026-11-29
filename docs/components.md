# Components and instances

Components are where the Plugin API is at its most awkward: property keys like `Label#4:0`, variants that are components of their own, definitions you can only read on the set, and variants that pile up at 0,0 when combined. fiquery lets you work with them by the names you see in Figma's properties panel.

## A quick model of Figma components

- A **component** is a reusable design. An **instance** is a copy of one that stays linked to it.
- A **component set** groups **variants**: one component per combination, such as `Style=Primary, State=Disabled`.
- Components have **properties**: variants (`State`), text (`Label`), booleans (`Show icon`) and instance swaps (`Icon`).

In fiquery, "the component" of an instance means what designers mean: the set, if there is one.

## Setting properties

```js
$('#12:58').props({ Label: 'Pay', 'Show icon': false, State: 'Hover' })
```

- Names are the ones in the properties panel: `Label`, not `Label#4:0`.
- Variants and other properties go in the same call. Changing `State` keeps the other variant values (`Style` stays `Primary`).
- Variant values match in any case: `state: 'hover'` works.
- A swap property takes a component's name: `{ Icon: 'Icon/Heart' }`.

**A property of an instance inside it** uses `/`:

```js
$('#12:60').props({ 'Badge/Count': 3, 'Avatar/Size': 'Small' })
```

**On every instance at once:**

```js
$('instance', { of: 'Button', props: { Style: 'Primary' } }).props({ Size: 'Large' })
```

Mistakes come back with what's there:

```
"Add to cart" has no property "Lable"
  It has: Style, State, Label.

couldn't set State on "Add to cart": no variant State=Pressed
  Check the values with .propDefs().
```

## Reading properties

```js
await $('#12:58').props()           // { Style: 'Primary', State: 'Default', Label: 'Add to cart' }
await $('#12:58').props('Label')    // 'Add to cart'
await $('#12:58').propDefs()        // the definitions: types, defaults, variant options
await $.components('Button')        // the file's components, one line each, with their properties
```

`$.components()` prints something like:

```
set "Button" #3:1 {Style=Primary|Secondary, State=Default|Disabled, Label:text}
component "Toast" #9:1 {Message:text}
```

## Swapping

```js
$('#12:61').swap('Icon/Heart')                         // another component
$('#12:58').swap('Button', { Style: 'Secondary' })     // a variant of another set
```

## From an instance to its component

```js
await $('#12:58').main().names()          // ['Button']: the set, as designers mean it
$('#12:58').main({ variant: true })       // the exact variant component
$('component', { name: 'Toast' }).instances()          // every instance of it
```

Also: `.detachInstance()`, `.resetOverrides()`, `.copyOverrides(from)`.

## Placing instances

Three ways, from the most direct to the most expressive:

```js
// 1. $.instance, then put it somewhere
$.instance('Button', { variant: { Style: 'Secondary' }, props: { Label: 'Cancel' } }).appendTo('#12:40')

// 2. A component tag in markup
$('#12:40').append('<Button Style="Secondary">Cancel</Button>')

// 3. A layer replaced by an instance, in the same place, size and sizing
$('#12:70').replaceWithInstance('Card', { Title: 'Air Max 90' })
```

Component tags are covered fully in [Adding layers and markup](layers-and-markup.md#your-components-as-tags).

Where components are found: local components first, by name, set name, key or id, in the whole file. Library components can be found by key.

## Making components

### A layer into a component

```js
$('#12:40').toComponent('Footer', { description: 'The checkout footer' })
```

The layer is turned into a component where it is, keeping its auto layout.

### Variants

```js
$('#12:40').toComponent('Footer').addVariants({
  'State=Default': null,
  'State=Disabled': (v) => v.find('instance', { of: 'Button' }).props({ State: 'Disabled' }),
  'State=Loading': (v) => v.find('text', { name: 'Label' }).text('Paying…'),
})
```

- Each key is a variant's name. Each value is `null` (an unchanged copy) or a function that gets the new variant as a collection to change.
- The result is the component set, with the variants laid out in a grid (not piled at 0,0) and the set fitted around them.
- Keep it to about 30 variants. Past that, split by a main property, or use boolean and swap properties instead.

### Combining existing components

```js
$('component', { name: ['Size=Small', 'Size=Large'] }).combine('Avatar')
```

### Adding properties

```js
$('component', { name: 'Card' })
  .addProp('Title', 'text', 'Card title', 'text', { name: 'Title' })       // wired to the Title text layer
  .addProp('Show badge', 'bool', true, 'instance', { of: 'Badge' })        // wired to the badge's visibility
  .addProp('Icon', 'swap', 'Icon/Star', 'instance', { of: 'Icon*' })        // wired to the icon instance
```

The last two arguments find the layers to wire the property to, as `(kind, filters)`. On a set, every variant is wired. A property that isn't wired to a layer does nothing in Figma.

```js
$('component', { name: 'Card' }).description('A product card for lists')
```

## Recipes

**Disable every button on a screen:**
```js
$('instance', { of: 'Button' }).props({ State: 'Disabled' })
```

**Every primary button becomes secondary, labels kept:**
```js
$('instance', { of: 'Button', props: { Style: 'Primary' } }).props({ Style: 'Secondary' })
```

**Swap every heart icon for a star:**
```js
$('instance', { of: 'Icon/Heart' }).swap('Icon/Star')
```

**Which components a screen uses:**
```js
await $('#12:34').find('instance').main().names()
```

**Replace look-alikes with the real component:**
```js
$('frame', { detachedFrom: 'Button' }).replaceWithInstance('Button')
```

**A hover state for a card component:**
```js
$('component', { name: 'Card' }).addVariants({
  'State=Default': null,
  'State=Hover': (v) => v.set({ shadow: '0 8 24 rgba(0,0,0,.12)' }),
})
```

Next: [Tokens and styles](tokens-and-styles.md).

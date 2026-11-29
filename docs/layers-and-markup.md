# Adding layers and markup

fiquery can add layers in two ways: by moving or copying layers you already have, and by building new ones from **markup**, a small XML that describes layers the way HTML describes a page. Markup is the quickest way to try out a screen using your own design system's components.

## Your components as tags

Any component in the file can be used as a tag, by its name:

```js
$('#12:40').append('<Button Style="Secondary" State="Default">Cancel</Button>')
```

- **The tag is the component's name.** A capitalised tag that isn't one of the built-in tags (below) is looked up in the file: `<Button>`, `<Toast>`, `<CartItem>`.
- **Attributes set its properties and variants**, by the names in Figma's properties panel, in any case: `Style="Secondary"`, `label="Pay"`, `show-icon="false"`.
- **Words inside go to its text property:** `<Button>Pay $120</Button>`.
- **Layout attributes still work:** `<Button w="fill">Pay</Button>` fills its parent's width.
- **Names that can't be tags** (with spaces, slashes or a lower-case first letter) use `<instance component="Icon/Heart"/>`.

These are real instances of your components, linked to them like any other instance.

## New screens: `$.screen()`

```js
$.screen('Checkout', `
  <Header title="Checkout"/>
  <col gap="12" p="16" w="fill">
    <text value="Pay for your order" font-size="20" font-weight="600"/>
    <CartItem name="Air Max 90" price="$120"/>
    <CartItem name="Socks" price="$12"/>
    <row gap="8" w="fill">
      <Button Style="Secondary" w="fill">Back</Button>
      <Button w="fill">Pay $132</Button>
    </row>
  </col>`, { gap: 16 })
```

`$.screen(name, markup, options)`:
- makes a vertical auto layout frame, **390 wide and white** unless `options` say otherwise;
- places it **to the right of everything on the page**, lined up with the top, so it never lands on top of other work;
- builds the markup inside it;
- gives back the new screen as a collection, so you can keep going: `.select()`, `.zoom()`, `.find(…)`.

`options` take the same keys as `.set()`: `{ width: 1440, gap: 24, padding: 32, fill: '$color/bg' }`.

This is the quickest way to sketch a screen from an existing design system: no new components, no drawing, just the parts the file already has.

## Built-in tags

| Tag | Makes |
|---|---|
| `<frame>` | a frame (no fill unless you give one) |
| `<row>`, `<col>` | an auto layout frame, horizontal or vertical, hugging its contents |
| `<text value="…">` or `<text>…</text>` | a text layer |
| `<rect>`, `<ellipse>`, `<line>`, `<polygon>`, `<star>` | shapes |
| `<img src="https://…" fit="fill">` | a rectangle showing a picture |
| `<svg …>…</svg>` | layers from SVG |
| `<section>`, `<component>` | as in Figma |
| `<instance component="…">` | an instance (see above) |

## Attributes

Attributes take the same keys as `.set()`, in CSS spelling (`font-size`, `font-weight`, `corner-radius`) or camelCase, plus a few short ones:

| Short | Means |
|---|---|
| `w`, `h` | width and height: a number, `fill` or `hug` |
| `p` | padding: `p="12"`, `p="12 16"` |
| `gap` | the gap between children |
| `align` | `align="center"`, `align="top-left"`… |
| `name` | the layer's name |

```html
<row gap="8" p="12 16" align="center" w="fill" fill="#fafafa" radius="12" name="Note">
  <text value="Free returns" font-size="12" font-weight="600" color="$color/text-muted"/>
</row>
```

Values starting with `$` bind variables, as in `.set()`.

## Putting layers somewhere

```js
.append(content)       // inside, at the end
.prepend(content)      // inside, at the start
.before(content)       // just before, as a sibling
.after(content)        // just after, as a sibling
.replaceWith(content)  // in its place

// Or the other way round: the content first, then where it goes
$('<Toast message="Saved"/>').appendTo('#12:34')
$('#12:58').insertAfter('#12:51')     // moves an existing layer
```

**Content** can be markup, a collection, a layer, or a list of layers. With several targets, the first gets the content and the rest get copies, as in jQuery:

```js
$('frame', { name: 'Card*' }).append('<Badge>New</Badge>')   // a badge on every card
```

## Pinned on top: `.overlay()`

```js
screen.overlay('<Toast message="Saved"/>', 'bottom', 24)    // 24px from the bottom
$('#12:34').overlay('<Dialog title="Delete?"/>', 'center')
$('#12:70').overlay('<Badge>3</Badge>', 'top-right', 8)
```

The layer is pinned over its host and taken out of the host's auto layout, so it doesn't push anything around. That's what toasts, banners, dialogs and badges need. Positions: `top`, `bottom`, `center`, `left`, `right` and the corners (`top-right`…).

## Copies

```js
$('#12:34').duplicate('Checkout / Paid')   // a new screen beside it, clear of anything in the way
$('#12:58').clone()                        // Figma's clone: same parent, right after the original
```

`.duplicate()` is for new screens and states. In the copy, the original's ids still work:

```js
const paid = $('#12:34').duplicate('Checkout / Paid')
paid.find('#12:58').props({ Label: 'Paid ✓', State: 'Disabled' })   // #12:58 is the original button's id
paid.find('#12:55').hide()
```

## Wrapping, grouping and removing

```js
$('#12:58').wrap('<row gap="8" p="12"/>')       // in a new auto layout frame
$('#12:58').wrap({ padding: 12 })               // the same, from options
$('#12:90').unwrap()                            // children up a level, the wrapper removed

$('rect', { name: 'Shape*' }).group('Shapes')   .ungroup()
$('vector').flatten()   .boolean('union')   .outlineStroke()
$('#12:58').order('front')                      // or 'back', or an index

$('#12:55').remove()                                  // this layer
$('#12:34').find('text', { name: 'Debug*' }).remove() // matching layers inside it
$('text').remove('text', { name: 'Debug*' })          // only the layers in the collection that match (as in jQuery)
$('#12:40').empty()                                   // all its children
```

## Your own builder

Markup is built by fiquery's own builder unless you give it one:

```js
const $ = fiquery({
  builder: async (markup, { parent }) => {
    // Build the layers your way (a design-file importer, say) and return them,
    // or return null to let fiquery's own builder do it.
  },
})
```

Popover, where fiquery started, plugs in its `.gui` design-file importer here, so markup comes out bound to the design system's variables and styles as well as its components.

## Markup and .gui

`.gui` is a markup format for interface designs: a `.gui` file is a package holding `design.guix` (XML under a `<gui>` root), a preview image and its assets. fiquery's markup borrows its layout vocabulary, so the two read the same:

| In both | Means |
|---|---|
| `<col>`, `<row>` | auto layout, vertical or horizontal, hugging its contents unless given `w`/`h` |
| `<frame>`, `<rect>`, `<ellipse>`, `<img>` | the same layers |
| `<text value="…">` | a text layer |
| `<instance component="…">` | an instance of a component |
| `w`, `h` (`fill`, `hug` or a number), `p`, `gap`, `align`, `fill`, `radius` | size, padding, spacing, alignment, fill and corners |

That means:

- **A model that writes `.gui` already writes fiquery markup.** The tags and attributes above are all it needs for `.append()`, `.overlay()` and `$.screen()`.
- **fiquery adds your components as tags.** `<Button Style="Primary">Pay</Button>` is an instance of the file's own Button, which `.gui` spells `<instance>`.
- **Whole `.gui` files need an importer.** The built-in builder covers layout, text, shapes and instances. It doesn't read the `<gui>` root, tokens and modes, `<grid>`, `<segment>` text or packaged assets. Give fiquery a `.gui` importer as its `builder` (above) and markup comes out bound to the file's variables and styles, as Popover does.

## Recipes

**A toast on a copy of a screen:**
```js
$('#12:34').duplicate('Product / Saved').overlay('<Toast message="Saved to bag"/>', 'bottom', 96)
```

**A note under a button:**
```js
$('#12:58').after('<text value="Free returns within 30 days" font-size="12"/>')
```

**A row of three cards:**
```js
$('#12:34').append(`<row gap="16" w="fill">
  <ProductCard title="Air Max 90" price="$120" w="fill"/>
  <ProductCard title="Air Force 1" price="$110" w="fill"/>
  <ProductCard title="Dunk Low" price="$100" w="fill"/>
</row>`)
```

**A login screen, sketched from the design system:**
```js
$.screen('Login', `
  <Logo/>
  <col gap="12" w="fill">
    <TextField label="Email" w="fill"/>
    <TextField label="Password" w="fill"/>
  </col>
  <Button w="fill">Sign in</Button>
  <Button Style="Link">Forgot password?</Button>`, { gap: 24, padding: 32 })
```

Next: [Reading a design](reading.md).

# Errors and safety

A model will get things wrong sometimes. figuery is built so that when it does, the file isn't damaged and the model learns exactly what to fix.

## Errors that say what's there

Every error has a **message** (what went wrong) and a **hint** (what is there instead, or what to do). Real examples:

| Script | Message | Hint |
|---|---|---|
| `.props({ Lable: 'x' })` | `"Add to cart" has no property "Lable"` | `It has: Style, State, Label. For a layer inside it, use .find(…).text() or .set().` |
| `.props({ State: 'Pressed' })` | `couldn't set State on "Add to cart": no variant State=Pressed` | `Check the values with .propDefs().` |
| `$('text', { nmae: 'x' })` | `no filter "nmae"` | `Filters: name, id, key, text, of, props, style, fill, stroke, …` |
| `$('text[name=Price]')` | `"text[name=Price]" isn't a kind of layer` | `Find with $(kind, filters): $('text', { name: 'Price*' }) …` |
| `.props(…)` on a text layer | `#15:1 is a text, not an instance` | `props() sets an instance's component properties; use .set() or .text() for other layers.` |
| `.mode('Theme', 'Night')` | `"Theme" has no mode "Night"` | `Its modes: Light, Dark.` |
| `.textStyle('Heading/XL')` | `no text style "Heading/XL"` | `Some there are: Body/16 Bold.` |
| `.swap('Nope')` | `no component "Nope"` | `List them with $.components() (names, keys and props).` |

The hint is what makes a retry work: a model that sees `It has: Style, State, Label` fixes the name on its next try, rather than guessing again.

In code, errors are `FigueryError`s, with `.message` and `.hint`:

```js
const error = await $.settle()
if (error) console.log(error.message, error.hint)
```

## After an error

Calls are queued, and once one fails, **the calls after it don't run**. That stops a script carrying on from a broken state, for example styling a layer it failed to create.

## All or nothing: atomic scopes

```js
const $ = figuery({ atomic: true })

$('#12:50').text('Changed')
$('#12:58').props({ Lable: 'x' })        // fails

const error = await $.settle()
if (error) await $.rollback()            // the text is put back
else $.commit()
```

With `atomic: true`:
- every change is recorded, with what was there before;
- layers you remove are only hidden until `$.commit()`, so they can come back;
- `$.rollback()` puts every change back and removes every layer the script made;
- `$.commit()` makes the removals final.

`figuery/agent`'s `runScript` does this for you: a script that fails is rolled back completely, and the result says `rolledBack: true`.

## Empty matches

Finding nothing isn't an error, but it is reported:

```js
$('text', { name: 'Nope' }).hide()
await $.settle()
$.report().warnings     // ['$(\'text\', { name: "Nope" }) matched nothing']
```

For a model, "your script ran but matched nothing" is often the most useful thing to hear. `runScript` returns these warnings, and Popover treats a script that changed nothing as a failure.

## One step in Figma's undo

```js
await $.transaction(async () => {
  $('text', { name: 'Price*' }).set({ fontWeight: 700 })
  $('instance', { of: 'Button' }).props({ State: 'Disabled' })
})
```

The whole change becomes one ⌘Z for the designer.

## Working on a copy

The safest change is one that doesn't touch the original:

```js
const copy = $('#12:34').duplicate('Product / Proposal')
copy.find('#12:58').props({ Style: 'Secondary' })
```

With `runScript`, pass `copyOf`. The copy is made beside the original, the script works on it (with the original's ids), and if the script fails, the copy is removed.

## No raw API in agent scripts

`runScript` gives a script `$` and `screen`, and sets `figma` to `undefined`. A model can't reach past figuery to the raw API, so everything it does is recorded and can be rolled back.

```js
await runScript({ script: 'figma.currentPage.name = "x"' })
// { ok: false, error: "Cannot read properties of undefined (reading 'currentPage')", … }
```

## What was done: `$.report()`

```js
{
  made: ['31:4'],
  changed: ['16:1', '17:1'],
  log: ['css #16:1 #17:1', 'overlay bottom → #31:4'],
  warnings: [],
  error: null,
  hint: null,
}
```

Next: [Using figuery with AI agents](agents.md).

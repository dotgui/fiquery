# Why fiquery exists

## The short version

AI models are good at writing code and bad at Figma's Plugin API. fiquery gives them a smaller, safer language in which each line does a whole step. They write less, so it costs less and runs faster, and there are fewer ways to get it wrong.

## The problem

When an AI model edits a Figma file, it does so by writing a script against the Plugin API, the same API plugins use. That works, but it has three costs.

### 1. The scripts are long

The Plugin API is low level. Something a designer says in five words takes a page of code:

> "Disable every button on this screen."

Doing that means finding every instance on the screen, asking each one for its main component, going up to the component set (because a variant is a component of its own), checking the set is called "Button", reading the set's property definitions (reading them on a variant throws), making sure "Disabled" is one of the values, and then calling `setProperties`. That's eight lines and 112 tokens. In fiquery:

```js
$('instance', { of: 'Button' }).props({ State: 'Disabled' })
```

A model pays for every token it writes. Output tokens are the slowest and most expensive part of a request, so a 7× shorter script is roughly a 7× cheaper, faster answer.

### 2. The API is full of traps

Most Plugin API mistakes don't come from bad logic. They come from rules you only learn by hitting them:

| Trap | What happens |
|---|---|
| Changing text before its fonts are loaded | `Cannot write to node with unloaded font` |
| Setting `fontWeight` | There isn't one. Weight is part of the style name, and families spell it differently: "Bold", "Bold 700", "SemiBold", "Semi Bold" |
| Editing `node.fills[0].color` | Paints are read-only. You build a new array and assign it |
| Binding a colour variable | `setBoundVariableForPaint` returns a *new* paint, which you have to put back |
| Setting a text property | Its key is `Label#4:0`, not `Label`, and editing the text layer inside the instance is silently ignored |
| Reading `componentPropertyDefinitions` on a variant | It throws. You have to read it on the set |
| `layoutSizingHorizontal = 'FILL'` | Fails unless the layer is already inside an auto layout parent |
| `resize()` after setting sizing modes | Resets them to fixed |
| `combineAsVariants` | Piles every variant at 0,0, and leaves the set the wrong size |
| `clone()` | Every layer in the copy gets a new id, so ids you read before no longer work |
| A script that fails halfway | Leaves the file half-changed |

A careful person learns these once. A model meets them over and over, because it works from what it remembers of the API, and that memory is a blend of old docs, forum answers and code that never ran. Every trap it falls into means an error, another request and another script.

fiquery handles every trap in that table for you. The [side-by-side page](side-by-side.md) shows each one in a real task, with the plain version written the careful way.

### 3. The API is too big to teach

Figma's API typings come to about **126,000 tokens**. You can't put that in a prompt, so you can't teach a model the API in the moment. You can only hope it remembers correctly.

fiquery's whole surface fits in a **cheat sheet of about 1,300 tokens** (`REFERENCE` in `fiquery/agent`). It's small enough to go in every prompt. Because it's the same text every time, it stays in the prompt cache, so after the first request it costs almost nothing.

## How fiquery approaches it

**One way to find things.** Every search is `$(kind, filters)`, and every method that selects (`.find`, `.filter`, `.closest`, `.has`…) takes the same two arguments. A model that has seen one example can write the rest.

**jQuery's model.** Collections, chaining, `.each`, `.end()`, `$.fn.extend`: jQuery is one of the most widely written JavaScript libraries, so models already know its shape. fiquery borrows that shape instead of inventing a new one.

**Designers' words.** `.set({ fill: '#6c5ce7', radius: 12, padding: '12 16', width: 'fill', fontWeight: 700 })`. These are CSS-like names a model already knows, and they're translated into Figma's own. Figma's own names (`cornerRadius`, `itemSpacing`) work too.

**Big steps.** `.toComponent()`, `.addVariants()`, `.duplicate()`, `.overlay()`, `$.screen()` and markup with your components as tags (`<Button State="Disabled">Pay</Button>`) each do in one call what takes ten or forty lines of plugin code.

**Mistakes you can recover from.**
- Errors say what's there: `"Add to cart" has no property "Lable"`, with the hint `It has: Style, State, Label.`
- Run through `fiquery/agent`, a failing script is undone completely, so the file is never left half-changed.
- An empty match isn't an error, but it is reported, so a model can tell that "nothing happened".

**Reads written for models.** `.outline()` gives one compact line per layer, with the id to act on, the kind as `$()` names it, sizes, layout, the component and its properties. A model can read a screen and change it in the same vocabulary.

## How it came about

fiquery grew out of Popover, a Figma design assistant, in three steps:

1. **Full redesigns.** Every change, however small, regenerated the whole screen as a design file. "Make the price bold" rebuilt everything.
2. **JSON commands.** The model wrote small commands such as `{"op": "overlay", …}`. That was cheaper, but every new kind of change needed a new command, and the commands couldn't be combined.
3. **fiquery.** The model writes a short script in a language it already half-knows. Any change the API can make is a few calls away, and the calls combine freely.

In Popover, on the cheapest model available: adding a toast to a copy of a screen took one line (with a one-line fix from the check step) and 12 seconds; turning a footer into a component with a disabled variant took one line and 17 seconds.

## The numbers

Across the 13 tasks in [side-by-side.md](side-by-side.md):

| | Plugin API | fiquery |
|---|---|---|
| Lines | 161 | 21 |
| Tokens | 2,339 | 336 |
| What a model reads to learn it | 126,349 tokens | 1,276 tokens |

That's 7× fewer tokens to write a change, and about 100× less to read to learn the API. How these numbers are counted is in [measurements.md](measurements.md).

## When not to use it

- **Very large batch jobs.** fiquery queues every call and checks filters in JavaScript. For tens of thousands of layers, a hand-tuned plugin loop is faster.
- **Vector editing.** Vector networks are only reachable through `.attr()`.
- **Editors other than Figma Design.** FigJam, Slides and Buzz node types aren't covered yet.
- **Beta and plan-gated features**, such as shaders, motion and the beta effects. See [Not covered yet](reference.md#not-covered-yet).

You can still mix the two: `$('…').get(0)` gives you the raw node whenever you need the Plugin API directly.

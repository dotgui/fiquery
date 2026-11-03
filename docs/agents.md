# Using figuery with AI agents

This is what figuery was built for: a model reads a screen, writes a few lines of figuery, and the change happens in Figma. If the script fails, it's undone, and the model gets the error and a hint to fix it. `figuery/agent` has everything that loop needs.

## The loop

```
┌──────────────── your app or server ───────────────┐      ┌──────────── the Figma plugin ────────────┐
│                                                   │      │                                          │
│  1. ask the plugin for the screen  ───────────────┼─────▶│  readLayer({ what: 'outline', id })      │
│                                    ◀──────────────┼──────│                                          │
│  2. prompt: REFERENCE + outline + the request     │      │                                          │
│  3. model answers; scriptIn(answer)               │      │                                          │
│  4. scriptProblems(script, outline)               │      │                                          │
│     → problems? back to the model, once           │      │                                          │
│  5. send the script  ─────────────────────────────┼─────▶│  runScript({ script, within, copyOf })   │
│                      ◀────────────────────────────┼──────│  → ok, or error + hint (rolled back)     │
│  6. failed? send error + hint to the model, once  │      │                                          │
│  7. optional check: a picture and the lint  ──────┼─────▶│  shot({ id }), result.lint               │
└───────────────────────────────────────────────────┘      └──────────────────────────────────────────┘
```

The model call happens wherever your API key lives: the plugin's UI, or your server. The script runs in the plugin's main thread, where `figma` is. They talk over `figma.ui.postMessage` / `parent.postMessage`, as in [the figuery Figma plugin](../claude-plugin/figma-plugin), which bridges to Claude Code this way. In Claude Code, the [figuery plugin](claude-code.md) does this whole loop for you.

## 1. What the model reads

```js
import { REFERENCE } from 'figuery/agent'
```

`REFERENCE` is the whole of figuery, as one page for a prompt: about 1,300 tokens. It covers finding, changing, components, tokens, markup and `$.screen`, with worked examples. Put it in the system prompt **unchanged on every call**, so it stays in the prompt cache.

Then give the model the screen, and what's in the file:

```js
const outline = await readLayer({ what: 'outline', id: screenId })   // in the plugin
const components = await $.components()                              // in the plugin: the components it can use
```

A prompt that works well:

```
<system>
${REFERENCE}

Answer with one ```js block: a figuery script for the change. Use ids from the outline.
</system>

<user>
The screen:
${outline}

Components in the file:
${components}

The change: ${request}
</user>
```

## 2. Reading the answer

```js
import { scriptIn, headerIn } from 'figuery/agent'

const script = scriptIn(answer)    // the ```js block, or "script" in a JSON answer
const header = headerIn(answer)    // a JSON object before the block, if you asked for one
```

Asking for a short JSON header before the script (`{"summary": "…", "copy": true}`) is a cheap way to get the model to say what it's about to do, and whether it should work on a copy.

## 3. Checking before running

```js
import { scriptProblems } from 'figuery/agent'

const problems = scriptProblems(script, outline)
// [] when it's fine, otherwise for example:
// ["the script isn't valid JavaScript: Unexpected token ')'",
//  "no layer #9:9 on the screen",
//  "this markup isn't well-formed (<text> is never closed): <row><text value=\"x\"></row>"]
```

These checks cost nothing and catch the commonest slips, such as an invented id or broken markup, before anything touches the file. Send the problems back to the model once.

## 4. Running it

```js
import { runScript } from 'figuery/agent'

const result = await runScript({
  script,
  within: screenId,               // $ looks inside this layer; `screen` is it as a collection
  copyOf: screenId,               // optional: work on a copy beside it
  copyName: 'Product / Proposal',
})
```

`runScript`:
- gives the script `$` and `screen`, and **not** the raw `figma` API;
- runs it **atomically**: if anything fails, every change is undone and new layers (and the copy) are removed;
- with `copyOf`, works on a copy beside the original, where the original's ids find the copy's layers;
- accepts `builder`, to build markup your own way (see [Adding layers and markup](layers-and-markup.md#your-own-builder)).

The result:

```js
{
  ok: true,
  copy: '41:2',                    // the copy, when there is one
  made: ['41:2', '41:30'],         // layers it made
  changed: ['41:9'],               // layers it changed
  log: ['overlay bottom → #41:30'],
  warnings: [],                    // e.g. "$('text', { name: \"Nope\" }) matched nothing"
  lint: [],                        // what looks wrong in what it made and changed
  value: undefined,                // what the script returned, as data (layers as '#id kind "name"')
}
// or
{ ok: false, error: '"Add to cart" has no property "Lable"', hint: 'It has: Style, State, Label. …', rolledBack: true, … }
```

## 5. When it fails

Send the error and hint straight back:

```
That script failed and was undone: "Add to cart" has no property "Lable" (It has: Style, State, Label.)
Write the script again.
```

One retry fixes most failures, because the hint says what's there. If the second try fails too, stop rather than looping.

**Treat "changed nothing" as a failure too.** If `made` and `changed` are both empty, the script ran but matched nothing. The warnings say which search came up empty.

## 6. Checking the result

For changes that affect how things look, a second look catches what an error can't:

```js
import { shot } from 'figuery/agent'

const picture = await shot({ id: result.copy || screenId, max: 1024 })   // { png: base64, width, height }
```

Give the model the picture, `result.lint` and a fresh outline, and ask whether the change looks right. If not, it can send a short fix-up script. Popover allows at most two.

## A whole loop, in code

The model call is left as `askModel`, so you can use any provider:

```js
import { REFERENCE, scriptIn, scriptProblems } from 'figuery/agent'

// `plugin` sends a message to the plugin and waits for its reply (see claude-plugin/figma-plugin).
async function change(request, screenId) {
  const outline = await plugin('outline', { id: screenId })
  const ask = (extra = '') => askModel({
    system: `${REFERENCE}\n\nAnswer with one \`\`\`js block: a figuery script. Use ids from the outline.`,
    user: `The screen:\n${outline}\n\nThe change: ${request}${extra}`,
  })

  let script = scriptIn(await ask())
  const problems = scriptProblems(script, outline)
  if (problems.length) script = scriptIn(await ask(`\n\nYour last script had problems: ${problems.join('; ')}. Write it again.`))

  let result = await plugin('run', { script, within: screenId })
  if (!result.ok) {
    script = scriptIn(await ask(`\n\nYour last script failed and was undone: ${result.error}${result.hint ? ` (${result.hint})` : ''}. Write it again.`))
    result = await plugin('run', { script, within: screenId })
  }
  return result
}
```

## Tips

- **Keep the cheat sheet first and unchanged.** It's the same text on every call, so the prompt cache keeps it nearly free.
- **Always send an outline.** Ids from the outline are precise; names are often ambiguous ("Button" might match ten layers).
- **Use copies for proposals.** `copyOf` lets a model show an idea beside the original without touching it.
- **Small models do well.** The scripts are short and the hints are specific, so the cheapest models write figuery reliably. Save the bigger models for whole-screen designs.
- **Let the model read too.** A script can `return $('…').outline()` or `.props()`; the value comes back in `result.value`.

## What it saves

Across the 13 tasks in [side-by-side.md](side-by-side.md), a model writes **7× fewer tokens** with figuery (336 against 2,339), and learns the API from 1,276 tokens instead of the 126,349 of Figma's typings. See [measurements.md](measurements.md).

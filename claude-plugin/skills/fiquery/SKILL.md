---
name: fiquery
description: Change, read or sketch Figma designs with fiquery (jQuery for Figma) through the fiquery MCP tools. Use whenever the user wants something done in their open Figma file — restyle or fix layers, set component properties or variants, bind tokens, make components and variants, add toasts or states, duplicate screens, audit a design system, or sketch a new screen from the file's own components — and the fiquery_* tools are available.
---

# fiquery: change Figma in a few lines

fiquery is jQuery for Figma. You change the user's open Figma file by writing a short fiquery script and running it with `fiquery_run`. It runs all or nothing: if it fails, everything it did is undone and you get the error with a hint saying what's there instead.

**The language:** read [references/cheatsheet.md](references/cheatsheet.md) before writing your first script in a session. It's one page. Before your first change, read [references/rulebook.md](references/rulebook.md) too: the hard rules, the traps, what each error means, and the checks before and after a run.

## Tools

| Tool | Use it to |
|---|---|
| `fiquery_status` | check the Figma plugin is connected; see the file, page, selection and top-level screens (with ids) |
| `fiquery_read` | `outline` a layer (one line per layer, with the ids to act on), `lint` it, or list the file's `components`, `variables` and `styles` |
| `fiquery_run` | run a script: `within` a screen, or on a copy (`copyOf`) |
| `fiquery_shot` | see a picture of a layer, to check how a change looks |

## The loop

1. **Connect.** Call `fiquery_status`. If it isn't connected, give the user the setup steps below and stop until they say it's open.
2. **Find where to work.** Use the selection, or a screen the user names (match it against `screens` in the status). Ask only if it's really unclear.
3. **Read before writing.** `fiquery_read` with `what: 'outline'` and that screen's id. For anything using components or tokens, also read `components` (and `variables` when colours or spacing are involved). Never guess ids or component names: use what the reads show.
4. **Write the script.** Prefer ids from the outline (`$('#12:58')`, `screen.find('#12:58')`) over names when you mean particular layers; use `(kind, filters)` for "every …" changes. Keep it short; one call per step.
5. **Run it.** `fiquery_run` with `within` set to the screen's id.
   - Use `copyOf` (and a `copyName` like `"Checkout / Paid"`) when the user asks for a new state, a variation, a proposal, or anything they might not keep. Change in place when they ask to fix or change what's there.
6. **If it fails,** read the error and hint, fix the script, and run it once more. The file is already back to how it was. If the second try fails too, tell the user what went wrong rather than looping.
7. **If it changed nothing** (`made` and `changed` both empty), a search matched nothing: the `warnings` say which. Re-read the outline and fix the search.
8. **Check visual changes.** For anything that changes how a screen looks, call `fiquery_shot` on the screen (or the copy) and look. Read `lint` in the run result too. Fix with a short follow-up script if needed.
9. **Report** in a sentence or two what changed, naming the screen or copy, and anything you noticed in the lint.

## Sketching screens from the file's components

When the user wants a new screen, or to try out an idea, build it from the components the file already has:

1. `fiquery_read` with `what: 'components'` to see their names, variants and properties.
2. Write markup with each component as its own tag, and make the screen with `$.screen`:

```js
$.screen('Checkout', `
  <Header title="Checkout"/>
  <col gap="12" p="16" w="fill">
    <text value="Pay for your order" font-size="20" font-weight="600"/>
    <CartItem name="Air Max 90" price="$120" w="fill"/>
    <Button Style="Primary" w="fill">Pay $120</Button>
  </col>`, { gap: 16 })
```

- Attributes set properties and variants by the names `components` lists. The words inside a tag go to its text property.
- Names that can't be tags (spaces, slashes, a lower-case first letter) use `<instance component="Icon/Heart"/>`.
- `$.screen` places the new frame to the right of everything on the page, so it never covers existing work. Give it a clear name.
- Then `fiquery_shot` the new screen and adjust.

## Good habits

- **Only the language in the cheat sheet.** Scripts get `$` and `screen`; there is no raw `figma` API.
- **Read values with `return`.** `return $('instance').main().names()` comes back in the result's `value`. Use this to look before you change, when the outline isn't enough.
- **Bulk changes are one line.** "Every price bold" is `$('text', { name: 'Price*' }).set({ fontWeight: 700 })`, not a loop.
- **Use the design system.** Prefer `$tokens` (`fill: '$color/primary'`), text styles and real components over raw values, when the file has them.
- **Long outlines.** If an outline ends with `… N more (offset K)`, read on with `offset: K`, or read a smaller part by its id.
- **Big jobs in steps.** Build or change a large screen section by section, checking with `fiquery_shot` between steps, rather than in one huge script.

## Setup (tell the user when `fiquery_status` says it isn't connected)

The fiquery Figma plugin has to be open in the **Figma desktop app**:

1. **First time only:** in Figma, **Plugins → Development → Import plugin from manifest…**, and choose `figma-plugin/manifest.json` inside the fiquery Claude Code plugin's folder. If they installed from a clone of the fiquery repo, that's `claude-plugin/figma-plugin/manifest.json` in the repo.
2. Open the design file, then **Plugins → Development → fiquery**.
3. Leave the panel open. It shows **Connected to Claude Code** within a few seconds.

Only one Claude Code session can use the Figma plugin at a time. If the status says the port is busy, another session has it.

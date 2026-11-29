// fiquery's rulebook for agents (fiquery/agent's GUIDE): the rules a script
// has to keep, the traps fiquery can't take away, what each error means and
// how to recover. Longer than REFERENCE, so it's read when a job asks for it
// (a skill), not sent with every call. Tool names are generic: "run" is the
// tool that runs a script (fiquery_run, Popover's figma_run), and "read",
// "shot" and "status" likewise.

export const GUIDE = `# fiquery rulebook

Read this before your first script in a job that changes a Figma file. The cheat sheet says what fiquery can do; this says how to do it without breaking things.

## Hard rules

1. **Read before you write.** Get the screen's outline first and use its ids (\`screen.find('#12:58')\`). Never guess an id, a component's name or a property's name: use what a read showed.
2. **Only fiquery.** Scripts get \`$\` and \`screen\`; there is no raw \`figma\`. Write calls top to bottom with no \`await\`, except to read a value (\`await $.variables()\`, \`await x.set('fill')\`), and \`return\` what you read.
3. **Markup is one single-quoted string literal**: no \`\${}\`, every tag closed, every attribute quoted. Attributes on a component's tag set its properties and variants by the names its definition lists; words inside the tag go to its text property.
4. **A component the file has is placed as its instance**, never drawn from frames and text. Set its props and variants; swap to change it. Rebuilding a component is always wrong.
5. **Change only what was asked**, and keep what each part is. A colour change on a filled button is its fill; on a text or outline button, its label (and outline); on an icon button, its icon or circle. Check the instance's variant (Type=Text Button, Primary…) to tell which.
6. **Use the file's system.** Colours, spacing and radius as \`$variable\` bindings, type as text styles, when the file has them. Raw values only where nothing fits.
7. **Name what's new.** A part you drew because the library had none gets name="New: <what it is>" on its root, so the designer can find it.
8. **One script per step.** Batch what belongs together (a whole section, every matching layer) into one run. Split only when a step depends on what an earlier one made, or after a failure.
9. **Fix the script, not around it.** The same error twice means the approach is wrong: read the outline or the component again, then change approach.

## How runs behave

- **All or nothing.** A run that fails is undone in full: nothing to clean up. Fix the script and run it once more.
- **Empty matches are failures.** A run whose searches matched nothing (made and changed both empty) did nothing. Its warnings say which search. Read the outline again and fix the search; never run the same script again.
- **Read the result before looking.** It lists what was made and changed, its log, warnings and lint. Lint's layout findings are real.
- **Ids change** for a detached instance's layers and for a copy made by .duplicate(). Chain on (\`.detach().find('text', { name: 'Amount' })\`), or read the outline again. On a copy made by the run's copyOf, the original's ids still find the copy's layers.

## Traps fiquery doesn't take away

| Trap | What to do |
|---|---|
| Filling width inside a parent that hugs | Set the parent to fill too, or the child to hug. A fill child of a hug parent collapses. |
| Text that should wrap | Give it width 'fill' (inside auto layout) or a fixed width. Text with no width runs off the edge. |
| A layer placed outside auto layout | It keeps its x/y. Use .place('below', '#id', 24), or put it in a row or col. |
| Floating parts (toasts, dialogs, sheets) | .overlay(markup, 'bottom', offset): pinned over the screen and out of its flow. The offset clears bottom bars. Never append a toast to the content. |
| Inline messages (banners, notices, empty-state notes) | They're content: .prepend, .before or .after inside the content column, w="fill", so the rest moves down. Never overlaid. |
| A shell's content | A screen that's an instance of a shell keeps its content in the shell's slot. Change the slot's children, never the shell's own hidden layers. |
| .parent() inside a component placed in a slot | Figma can't follow it. Find the group by name from the instance: \`.find('frame', { name: 'Frame 5' }).hide()\`. |
| A component's placeholder words | Set every text it shows for this screen (its text props, or each text: \`.find('text').eq(1).text(…)\`), and hide the parts this screen doesn't need. "Label", "Title" or lorem ipsum left in place is a bug. |
| A component in the wrong state | An instance left in Error, Disabled or Empty that the screen doesn't call for is a bug: set its variant. |
| A component that can't stretch | When its own layout clips or overflows and no prop helps, .detach() just that instance and fix its layers. Say which and why. Never detach to change words, colours or variants it already takes. |
| Variants piling up | .addVariants lays them out; never place variants by hand. Keep matrices small: more than about 30 combinations means it should be two components. |
| Icons | Place the library's icon instance, or .swap() to it. Never rebuild an icon from shapes. |
| Fonts | fontWeight 600 or 700 is matched to the family's style names. A family the file doesn't have fails: check with \`await $.fonts('Family')\`. |
| New variables | Give them scopes (fill, text-fill, stroke, gap, radius…), never every property. Semantic colours alias primitives ('$blue/500'), never repeat the raw value. Name modes (Light, Dark), never "Mode 1". |
| File-wide changes | \`{ within: 'file' }\` reaches every page. When it's big, say how many layers it will touch before you do it. |

## Errors and what they mean

Every error has a message and a hint; the hint says what's there. Use it.

| Error | Means | Fix |
|---|---|---|
| \`"X" has no property "Y"\` | Wrong property name | Use a name the hint lists. |
| \`no variant State=Pressed\` | That value isn't one of its variants | .propDefs() or the component's definition lists the values. |
| \`no filter "nmae"\` / \`isn't a kind of layer\` | A typo, or CSS-selector syntax | $(kind, filters), with the filters the hint lists. |
| \`#id is a text, not an instance\` | props() on a layer that isn't an instance | .text() or .set() for other layers. |
| \`no layer #id\` | The id is gone (removed, detached, a new copy) | Read the outline again. |
| \`can't fill width\` | The parent has no auto layout | Give the parent a direction, or use a number. |
| \`no text style\` / \`no component\` / \`has no mode\` | The name isn't in the file | Use one the hint lists, or list them ($.components(), $.styles(), $.variables()). |
| A markup error | The string isn't well-formed | Close every tag, quote every attribute, keep it one literal. |
| Figma busy or no answer | The plugin is closed or stuck | Stop and say so in one sentence. Don't retry in a loop. |

## Before you run

- [ ] Every id came from a read in this job.
- [ ] Components are instances with props set, never frames.
- [ ] Every text a placed component shows is set for this screen, or hidden.
- [ ] Colours, spacing and type use the file's variables and styles where it has them.
- [ ] Toasts and dialogs overlay; inline messages go in the content column.
- [ ] New parts are named "New: …".
- [ ] Markup is one single-quoted literal with every tag closed.
- [ ] Reads that need a value \`return\` it.

## After you run

For anything that changes how a screen looks, take a shot of it and check:
- what was asked is there, and nothing else changed;
- no clipped, overlapping or run-off text;
- spacing and alignment match the rest of the screen;
- no placeholder words, grey image boxes or wrong states.

Fix only what's broken, with a short script by id; don't rebuild. One shot after building and one after a fix is enough: stop once it's right.`

// fiquery for agents (README.md, "For AI agents"): the cheat sheet a model
// reads, running the script it writes (atomically: a failure undoes it all),
// reading a layer back, and checking a script before it's sent.
//
//   import { REFERENCE, runScript } from 'fiquery/agent'
//   const result = await runScript({ script, within: '12:34' })
//   if (!result.ok) /* send result.error and result.hint back to the model */
//
// runScript, readLayer and shot run in the plugin's main thread; REFERENCE,
// scriptIn, markupIn, idsIn and scriptProblems are plain text work and run
// anywhere (the app or server that talks to the model). GUIDE (guide.ts) is
// the longer rulebook, read when a job asks for it.
import { copyBeside, fiquery, KINDS, lintNodes, type FiqueryOptions } from './fiquery'

export { GUIDE } from './guide'

declare const figma: any
declare function btoa(data: string): string

/** fiquery, for prompts: the same text every call, so it stays cached. */
export const REFERENCE = `fiquery is jQuery for Figma. Write a short script; it runs top to bottom in Figma, every call queued in order (no await, except to read a value). Given: \`$\`, and \`screen\` (the layer you work on; the copy, when working on a copy). There is no raw \`figma\` API.

Find with $(kind, filters); every method that selects takes the same (kind, filters):
- kinds: any, frame, group, section, text, instance, component, componentSet, rectangle, ellipse, vector, line, image (anything showing a picture)
- filters, the same on every kind: name, text (its words), of (instances: the component's name), props ({ State: 'Disabled' }; variants too), style (a text or colour style's name), fill / stroke ('#hex' or '$variable'), variable, visible, nested, remote, detached, has (['instance', { of: 'Icon' }]), within ('selection' | 'page' | 'file' | a layer), or any Figma property (layoutMode: 'VERTICAL')
- values: exact (names and text ignore case), 'Price*' wildcard, /regex/, or a list of any of these
- ids from the outline: $('#12:34'), screen.find('#12:58') (on a copy, the original's ids find the copy's layers)
Examples: $('instance', { of: 'Button' }), $('text', { name: 'Price*' }), $('text', { text: '*Total*' }), $('any', { fill: '#6c5ce7' }), screen.find('frame', { name: 'Footer' }).find('instance', { of: 'Button' }).
Layers are found in the screen; components and component sets in the whole file.
Move around: .find .children .parent .closest .siblings .next .prev .first .last .eq .filter .not .end, .each(function (i) { $(this)… }).

Change (every match; chainable):
- .text('…') on a text layer, or an instance (its text property)
- .props({ Label: 'Pay', 'Show icon': false, State: 'Disabled' }) instance properties and variants by name ("Badge/Count" for one inside); .swap('Icon/Heart')
- .set({ fill: '#hex' | '$color/primary' | 'Fill style name', stroke, border: '1 solid #ddd', radius, opacity, width / height: 120 | 'fill' | 'hug', direction: 'horizontal' | 'vertical', gap, padding: '12 16', align: 'top-left' | 'center' | …, justify: 'space-between', position: 'absolute', shadow: '0 4 12 rgba(0,0,0,.15)', fontSize, fontWeight: 600, lineHeight, letterSpacing, textAlign }); '$space/4' on a number binds that variable
- .textStyle('Body/16 Bold') .fillStyle(name) .effectStyle(name) .bind('fill' | 'gap' | 'padding' | 'radius' …, 'variable/name') .mode('Theme', 'Dark')
- .show() .hide() .remove() .name('…') .order('front')
- The file's variables and styles (no layer needed): $.createVariable('Colors', 'brand/500', 'color', { Light: '#6c5ce7', Dark: '#a29bfe' }, { description, scopes: ['fill', 'stroke'], code: { web: 'var(--brand-500)' }, hidden }) makes the collection and modes if missing, or updates it; one value for a one-mode collection, else { 'Mode name': value }; a colour, number, text, true/false, or '$other/variable' (alias); scopes: fill, text-fill, stroke, effect, radius, size, gap, opacity, font-size… $.createStyle('paint' | 'text' | 'effect', 'Brand/500', '#6c5ce7' | { 'font-family': 'Inter', 'font-size': 16, 'font-weight': 600, 'line-height': 24 } | '0 4 12 rgba(0,0,0,.15)', { description }) makes it, or updates the one with that name. $.renameVariable(name, newName, collection?) $.removeVariable(name, collection?) $.renameCollection(name, newName) $.removeCollection(name) $.renameMode(collection, mode, newName) $.removeMode(collection, mode) $.renameStyle(name, newName) $.removeStyle(name). await $.variables() and await $.styles() list what's there.
- Arrange (outside auto layout): .align('left'|'center'|'right'|'top'|'middle'|'bottom') .distribute('horizontal'|'vertical', gap?) .place('below'|'above'|'right'|'left', '#12:40', 24) .fit()
- File-wide: $('text', { within: 'file' }).replaceText('A', 'B'); await $.renameVariables('blue', 'green') and $.renameStyles(find, replace) return how many
- Pages, fonts: $.createPage(name) $.renamePage(name, newName) $.removePage(name); await $.fonts('Inter')
- Add (markup builds real layers): .append(markup) .prepend .before .after .replaceWith(markup) .wrap('<row gap="8"/>'), .overlay(markup, 'bottom' | 'top' | 'center' | 'top-right' …, offset): pinned over the layer, out of its auto layout (toasts, banners, dialogs)
- A new screen beside the others: $.screen('Checkout', '<Header title="Checkout"/><col gap="12" p="16" w="fill"><Button>Pay</Button></col>', { gap: 16 }) (vertical, 390 wide, white unless set)
- .detach(): an instance as a plain frame, only when its component can't stretch; chain on, its ids change: .detach().find('text', { name: 'Amount' })
- .editProp('Label', { name, default }) .removeProp('Label'); .addSlot('Content') on a component, .resetSlot() on a slot
- Components: .toComponent('Card') → the component; .addVariants({ 'State=Default': null, 'State=Hover': v => v.find('text').set({…}) }) → the set, laid out; .addProp('Label', 'text' | 'bool' | 'swap', default, 'text', { name: 'Label' }) on a component or set; .replaceWithInstance('Card', { Title: '…' }); $.instance('Button', { props: {…} }).appendTo('#12:40')

Markup in one string literal (single-quoted, no \${}): <row>, <col> (auto layout: gap, p="v h", align="center", w="fill" | number | hug, h), <frame>, <text value="…" font-size font-weight fill>, <img src>, <rect>, <ellipse>, <svg>. A file's component is its own tag: <Button State="Disabled">Pay</Button>, <Toast message="Saved"/> (attributes set its properties and variants; words go to its text property); <instance component="Icon/Heart"/> for names that can't be tags. Use the file's components, $variables and styles; match the screen's look. Name a new part's root name="New: <what it is>".

Examples:
- a toast "Saved", on a copy: screen.overlay('<instance component="Toast" message="Saved"/>', 'bottom', 96)
- added to cart, on a copy: screen.find('#12:58').props({ Style: 'Secondary', Label: 'Added ✓' })
  screen.find('#12:55').hide()
- every price bold: $('text', { name: 'Price*' }).set({ fontWeight: 700 })`

// ── In the plugin: running and reading ──

export class RunError extends Error {
  hint: string
  constructor(message: string, hint = '') {
    super(message)
    this.hint = hint
  }
}

async function nodeById(id: string): Promise<any> {
  const node = await figma.getNodeByIdAsync(id.replace(/^#/, ''))
  if (!node || node.removed) throw new RunError(`no layer ${id}`, 'Read the outline again: the layer may have been removed, or its id changed.')
  return node
}

export interface RunRequest {
  /** fiquery calls, top to bottom. `$` and `screen` are given. */
  script: string
  /** The layer it works on (a screen): searches look inside it. The current page otherwise. */
  within?: string
  /** Work on a copy of this layer, beside it: in the copy, the original's ids find the copy's layers. */
  copyOf?: string
  copyName?: string
  /** Undo everything when the script fails (the default). */
  atomic?: boolean
  /** Builds markup your own way (a design-system importer, say); fiquery's built-in builder otherwise. */
  builder?: FiqueryOptions['builder']
}

export interface RunResult {
  ok: boolean
  /** The copy's id, when the script worked on one. */
  copy?: string
  error?: string
  hint?: string
  made: string[]
  changed: string[]
  log: string[]
  warnings: string[]
  /** What looks wrong in the layers it made and changed. */
  lint: string[]
  /** The script's return value, as data. */
  value?: unknown
  rolledBack?: boolean
}

/** Runs a fiquery script; a failure undoes what it did. What it made and changed, a log, lint, and its return value. */
export async function runScript(request: RunRequest): Promise<RunResult> {
  const atomic = request.atomic !== false
  let root: any = request.within ? await nodeById(request.within) : figma.currentPage
  const $ = fiquery({ atomic, root, builder: request.builder })
  let copy: any = null
  if (request.copyOf) {
    copy = copyBeside(await nodeById(request.copyOf))
    if (request.copyName) copy.name = request.copyName
    root = copy
    $.root(copy)
  }
  let value: unknown
  let error: any = null
  try {
    // Figma's Function takes plain ASCII parameter names only (no $), so $ is set inside; `figma` is fenced off.
    const fn = new Function('fq', 'screen', 'figma', `"use strict"; const $ = fq; return (async () => {\n${request.script}\n})()`)
    value = await fn($, $(root), undefined)
  } catch (e) {
    error = e
  }
  error = error || await $.settle()
  const report = $.report()
  const made = [...(copy ? [copy.id] : []), ...report.made]
  let rolledBack = false
  if (error && atomic) {
    await $.rollback()
    if (copy && !copy.removed) copy.remove()
    rolledBack = true
  } else $.commit()
  const touched: any[] = []
  for (const id of [...made, ...report.changed]) {
    try { touched.push(await figma.getNodeByIdAsync(id)) } catch (e) { /* gone */ }
  }
  return {
    ok: !error,
    copy: copy && !copy.removed ? copy.id : undefined,
    error: error ? String(error.message || error) : undefined,
    hint: error && error.hint ? error.hint : undefined,
    made: rolledBack ? [] : made,
    changed: rolledBack ? [] : report.changed,
    log: report.log,
    warnings: report.warnings,
    lint: rolledBack ? [] : lintNodes(touched.filter(Boolean)),
    value: serialize(value),
    rolledBack: rolledBack || undefined,
  }
}

/** A script's return value, as data: layers as their ids and names. */
function serialize(value: unknown): unknown {
  if (value === undefined || value === null) return value
  if (Array.isArray(value)) return value.slice(0, 50).map(serialize)
  if (typeof value === 'object' && 'id' in (value as any) && 'type' in (value as any)) return `#${(value as any).id} ${KINDS[(value as any).type] || (value as any).type} "${(value as any).name}"`
  if (value instanceof Uint8Array) return `(${value.length} bytes)`
  try { return JSON.parse(JSON.stringify(value)) } catch (e) { return String(value) }
}

/** A read for the agent: a layer's outline (capped, with an offset to page on) or its lint. */
export async function readLayer(params: { what: 'outline' | 'lint'; id: string; depth?: number; offset?: number; max?: number }): Promise<string> {
  const $ = fiquery({})
  const layer = $(`#${(await nodeById(params.id)).id}`)
  if (params.what === 'lint') {
    const found = await layer.lint()
    return found.length ? found.join('\n') : '(nothing found)'
  }
  if (params.what === 'outline') return layer.outline(params.depth ?? 8, { max: params.max ?? 3500, offset: params.offset ?? 0 })
  throw new RunError(`no read "${params.what}"`, 'Reads: outline, lint.')
}

/** A picture of a layer, at most `max` px on its long side (base64 PNG), for a model to check its work. */
export async function shot(params: { id: string; max?: number }): Promise<{ png: string; width: number; height: number }> {
  const node = await nodeById(params.id)
  const max = params.max || 1024
  const scale = Math.min(2, max / Math.max(node.width, node.height, 1))
  const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale } })
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)))
  return { png: btoa(binary), width: Math.round(node.width * scale), height: Math.round(node.height * scale) }
}

// ── Anywhere: a model's answer, and checks before a script runs ──

/** The script in an answer: its ```js block (or "script" in a JSON answer). */
export function scriptIn(answer: string): string {
  const fenced = answer.match(/```(?:js|javascript|ts|typescript)?[ \t]*\n?([\s\S]*?)```/)
  if (fenced && fenced[1].trim()) return fenced[1].trim()
  const header = headerIn(answer)
  return header && typeof header.script === 'string' ? header.script.trim() : ''
}

/** The JSON object before the script, when the answer starts with one. */
export function headerIn(answer: string): Record<string, any> | null {
  // Before the script's block; or the whole answer, when a fence sits inside the JSON.
  for (const text of [answer.split('```')[0], answer]) {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start === -1 || end <= start) continue
    try {
      return JSON.parse(text.slice(start, end + 1))
    } catch {
      // The next way.
    }
  }
  return null
}

/** Markup string literals in a script, unescaped as JavaScript will see them. */
export function markupIn(script: string): string[] {
  const out: string[] = []
  for (const m of script.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
    if (m[3] !== undefined && m[3].includes('${')) continue
    const raw = m[1] ?? m[2] ?? m[3] ?? ''
    const text = raw.replace(/\\(.)/g, (_, c: string) => ({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[c] ?? c)
    if (text.trim().startsWith('<') && !out.includes(text.trim())) out.push(text.trim())
  }
  return out
}

/** Layer ids a script names (#12:34), to check against the screen's outline. */
export function idsIn(script: string): string[] {
  return [...new Set([...script.matchAll(/#(I?\d+:\d+(?:;I?\d+:\d+)*)/g)].map((m) => m[1]))]
}

/** Why markup isn't well-formed (a tag left open, or closed out of order); null when it is. */
export function markupError(markup: string): string | null {
  const open: string[] = []
  for (const m of markup.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)\s*([\w:-]+)(?:\s+(?:[^<>"']|"[^"]*"|'[^']*')*?)?(\/?)\s*>|</g)) {
    if (!m[2]) return `a stray "${m[0]}"`
    if (m[3]) continue
    if (!m[1]) open.push(m[2])
    else if (open.pop() !== m[2]) return `</${m[2]}> closes nothing open`
  }
  return open.length ? `<${open[open.length - 1]}> is never closed` : null
}

/** What's wrong with a script before it runs: not JavaScript, ids the outline hasn't got (when given), markup that isn't well-formed. */
export function scriptProblems(script: string, outline?: string): string[] {
  if (!script.trim()) return ['no script']
  const problems: string[] = []
  try {
    // eslint-disable-next-line no-new-func
    new Function(`return (async () => {\n${script}\n})`)
  } catch (error) {
    problems.push(`the script isn't valid JavaScript: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (outline !== undefined) {
    const known = new Set(outline.split('\n').map((line) => line.trim().split(' ')[0].replace(/^#/, '')))
    for (const id of idsIn(script)) if (!known.has(id)) problems.push(`no layer #${id} on the screen`)
  }
  for (const markup of markupIn(script)) {
    const why = markupError(markup)
    if (why) problems.push(`this markup isn't well-formed (${why}): ${markup.slice(0, 80)}`)
  }
  return problems
}

// fiquery against a fake Figma file: finding with (kind, filters), jQuery's
// rules (order, getters, end, each, plugins), setters, components, markup,
// lint and rollback.
//
//   node packages/fiquery/test/fiquery.test.mjs
import { buildSync } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as file from './fakeFigma.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const outfile = join(mkdtempSync(join(tmpdir(), 'fiquery-')), 'fiquery.mjs')
buildSync({ entryPoints: [join(here, '../src/fiquery.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'error' })
const { fiquery } = await import(pathToFileURL(outfile).href)
const { screen, title, price1, price2, promo, total, footer, buy, detachedButton, hiddenBadge, set, toast } = file
const ok = (c, msg) => { if (!c) { console.log('FAIL:', msg); process.exitCode = 1 } else console.log('ok:', msg) }

// ── Finding: $(kind, filters) ──
{
  const $ = fiquery({ root: screen })
  ok((await $('text')).length === 5, "a kind alone: every text layer (the Button's label too)")
  ok((await $('instance', { of: 'Button' }))[0] === buy && (await $('instance', { of: 'button' })).length === 1, "of: the component an instance is of, any case")
  ok((await $('instance', { of: 'Button', props: { State: 'Default', Label: 'Add*' } })).length === 1 && (await $('instance', { of: 'Button', props: { State: 'Disabled' } })).length === 0, 'props: variants and properties by readable name, with wildcards')
  ok((await $('text', { name: 'Price*' })).length === 2 && (await $('text', { name: /^Price$/ })).length === 1 && (await $('text', { name: ['Title', 'Total'] })).length === 2, 'name: wildcard, regex, a list')
  const withButtonText = await $('frame', { text: '*Button*' })
  ok((await $('text', { text: '*Total*' }))[0] === total && withButtonText.includes(footer) && withButtonText.includes(screen) && withButtonText.length === 2, 'text: its words, or the words inside a frame (the screen holds them too)')
  ok((await $('any', { fill: '#6C5CE7' })).length === 2, 'fill: a colour, any case, on any kind')
  const holders = await $('frame', { has: ['instance', { of: 'Button' }] })
  ok(holders.length === 2 && holders.includes(footer) && (await $('frame', { has: ['instance', { of: 'Button' }], name: 'Footer' }))[0] === footer, 'has: contains a match')
  ok((await $('frame', { visible: false }))[0] === hiddenBadge && (await $('frame', { detached: true }))[0] === detachedButton && (await $('frame', { detachedFrom: 'Button' }))[0] === detachedButton, 'visible, detached, detachedFrom')
  ok((await $('frame', { layoutMode: 'HORIZONTAL' }))[0] === footer, 'any Figma property by its own name')
  ok((await $('component', { name: 'Toast' }))[0] === toast && (await $('componentSet', { name: 'Button' }))[0] === set, 'components and sets are found in the whole file')
  ok((await $('#' + total.id))[0] === total && (await $('frame', { name: 'Footer' }).find('#' + buy.id))[0] === buy, 'ids: $("#id") and .find("#id")')
  ok((await $('text', { name: 'Price*' }).first().end()).length === 2, '.end() steps back to the collection before')
  ok(await $('#' + buy.id).closest('frame').name() === 'Footer' && (await $('#' + buy.id).parents('frame', { name: 'Product' })).length === 1, 'closest and parents take (kind, filters)')
  ok((await $('frame').filter({ name: 'Footer' })).length === 1 && (await $('text').not('text', { name: 'Price*' })).length === 3 && await $('#' + buy.id).is('instance', { of: 'Button' }), 'filter, not and is take (kind, filters)')
  ok(JSON.stringify(await $('instance').main().names()) === '["Button"]' && (await $('instance').main({ variant: true }))[0].type === 'COMPONENT', '.main() gives the set (what designers call the component), .names() each once')
  const e = fiquery({ root: screen })
  e('text', { nmae: 'Price' })
  const typo = await e.settle()
  ok(typo && /no filter "nmae"/.test(typo.message) && /name/.test(typo.hint), 'a misspelt filter fails, with the filters there are')
  const k = fiquery({ root: screen })
  k('text[name^=Price]')
  const old = await k.settle()
  ok(old && /isn't a kind/.test(old.message) && /\$\('text', \{ name/.test(old.hint), 'selector strings are gone: the error shows the (kind, filters) form')
}

// ── jQuery's rules ──
{
  const $ = fiquery({ root: screen })
  $('#' + title.id).text('First')
  $('#' + title.id).text('Second')
  ok(await $('#' + title.id).text() === 'Second', 'calls run in the order made; a getter reads after the setters before it')
  const seen = []
  $('text', { name: 'Price*' }).each(function (i) { seen.push(this.name); $(this).data('index', i) })
  await $.settle()
  ok(JSON.stringify(seen) === '["Price","Price old"]' && await $('#' + price2.id).data('index') === 1, '.each with `this`, nested calls inside it, .data() as JSON plugin data')
  $.fn.extend({ shout() { return this.text((i, old) => old.toUpperCase()) } })
  $('#' + total.id).shout()
  ok(await $('#' + total.id).text() === 'TOTAL $120', '$.fn.extend plugins; function values get (index, old)')
  ok(await $('#' + buy.id).props('Label') === 'Add to cart' && (await $('#' + buy.id).props()).Style === 'Primary', 'getters: props(name), props()')
  const e = fiquery({ root: screen })
  e('#' + buy.id).props({ Lable: 'x' })
  const err = await e.settle()
  ok(err && /no property "Lable"/.test(err.message) && /Label/.test(err.hint), 'a wrong property name fails with the names it has')
  title.characters = 'Air Max 90'
  total.characters = 'Total $120'
}

// ── Setting, in designers' words or Figma's ──
{
  const $ = fiquery({ root: screen })
  $('#' + footer.id).set({ padding: '12 20', gap: 8, radius: 16, shadow: '0 4 12 rgba(0,0,0,.2)', background: '#fafafa' })
  await $.settle()
  ok(footer.paddingTop === 12 && footer.paddingLeft === 20 && footer.itemSpacing === 8 && footer.cornerRadius === 16 && footer.effects[0].type === 'DROP_SHADOW' && Math.round(footer.fills[0].color.r * 255) === 250, 'set: padding, gap, radius, shadow, background')
  $('#' + footer.id).set({ cornerRadius: 20, itemSpacing: 12, layoutMode: 'VERTICAL' })
  await $.settle()
  ok(footer.cornerRadius === 20 && footer.itemSpacing === 12 && footer.layoutMode === 'VERTICAL', "set takes Figma's own names too")
  $('#' + footer.id).set({ direction: 'horizontal' })
  $('#' + title.id).set({ color: '$color/primary', lineHeight: '150%', textCase: 'uppercase', fontWeight: 700 })
  await $.settle()
  ok(title.fills[0].boundVariables.color.id === 'V:1' && title.lineHeight.unit === 'PERCENT' && title.textCase === 'UPPER' && title.fontName.style === 'Bold', 'text: a $variable colour (bound), lineHeight %, textCase, fontWeight 700 → Bold')
  $('#' + footer.id).append('<col name="Note" gap="4" p="8" w="fill"><text value="Free returns" font-size="12"/></col>')
  await $.settle()
  const note = footer.children.find((n) => n.name === 'Note')
  ok(note && note.layoutMode === 'VERTICAL' && note.paddingTop === 8 && note.layoutSizingHorizontal === 'FILL' && note.children[0].characters === 'Free returns', 'markup appends real layers, fill set once in its parent')
  note.remove()
  $('#' + footer.id).append('<text name="Empty" value=""/>')
  const found = await $('#' + footer.id).lint()
  ok(found.some((line) => /"Empty" has no text/.test(line)), '.lint() reads what looks wrong')
  $('#' + footer.id).find('text', { name: 'Empty' }).remove()
  await $.settle()
  title.fills = []
}

// ── Components ──
{
  const $ = fiquery({ root: screen })
  const made = await $('#' + footer.id).toComponent('Footer').addVariants({
    'State=Default': null,
    'State=Disabled': (v) => v.find('instance', { of: 'Button' }).props({ State: 'Disabled' }),
  })
  const footerSet = made[0]
  ok(footerSet.type === 'COMPONENT_SET' && footerSet.name === 'Footer' && footerSet.children.length === 2 && footerSet.children[1].findOne((n) => n.type === 'INSTANCE').main.variantProperties.State === 'Disabled', "toComponent and addVariants: the disabled one uses the Button's own Disabled variant")
  ok(footerSet.children[1].x > footerSet.children[0].x, 'variants laid out, not piled at 0,0')
}

// ── Rollback ──
{
  const $ = fiquery({ root: screen, atomic: true })
  $('#' + promo.id).hide()
  $('#' + price1.id).text('$99')
  $('#' + price1.id).props({ Label: 'x' })
  await $.settle()
  await $.rollback()
  ok(promo.visible === true && price1.characters === '$120', 'a failed script is undone: visibility and text put back')
}

// ── Component tags and new screens ──
{
  const $ = fiquery({ root: screen })
  const before = file.page.children.length
  const made = await $.screen('Checkout', '<col name="Body" gap="12" p="16" w="fill"><text value="Pay for your order"/><Button State="Disabled">Pay $120</Button></col><Toast message="Paid"/>', { gap: 16 })
  const shot = made[0]
  const body = shot.children[0]
  const pay = body.children[1]
  const right = Math.max(...file.page.children.slice(0, before).map((n) => n.x + n.width))
  ok(shot.name === 'Checkout' && shot.parent === file.page && shot.layoutMode === 'VERTICAL' && shot.width === 390 && shot.itemSpacing === 16 && shot.x === right + 120, '$.screen: a new vertical frame, 390 wide, right of everything on the page')
  ok(body.layoutSizingHorizontal === 'FILL' && pay.type === 'INSTANCE' && pay.main.variantProperties.State === 'Disabled' && pay.props['Label#1:2'].value === 'Pay $120', '<Button State="Disabled">Pay $120</Button>: a real instance, variant by attribute, words to its text property')
  ok(shot.children[1].type === 'INSTANCE' && shot.children[1].main === toast && shot.children[1].props['Message#2:1'].value === 'Paid', '<Toast message="Paid"/>: properties by readable name, any case')
  const e = fiquery({ root: screen })
  e.screen('Bad', '<Buton/>')
  const err = await e.settle()
  ok(err && /Buton/.test(err.message), 'a misspelt component tag fails')
  shot.remove()
}

// ── Reading: an outline goes into an instance's slots, not its other insides ──
{
  const shell = file.instanceOf(toast)
  // The template's own content, hidden in the shell (what a slot replaces).
  for (const child of shell.children) child.visible = false
  const slot = new file.Node('SLOT', { name: 'Content' })
  const own = new file.Text({ name: 'Heading', characters: 'How was your delivery?' })
  slot.appendChild(own)
  shell.appendChild(slot)
  screen.appendChild(shell)
  const lines = (await fiquery({ root: screen })('#' + shell.id).outline(4)).split('\n')
  ok(lines.some((line) => line.includes('#' + own.id)) && !lines.some((line) => line.includes('"Message"')), "an outline shows what's in a shell's slot, not the template's hidden layers")
  const bar = file.instanceOf(toast)
  bar.name = 'Title Bar'
  shell.appendChild(bar)
  const heading = new file.Text({ name: 'Heading', characters: 'Shoes' })
  const header = new file.Node('FRAME', { name: 'Header' })
  header.appendChild(heading)
  shell.appendChild(header)
  const withBar = (await fiquery({ root: screen })('#' + shell.id).outline(4)).split('\n')
  ok(withBar.some((line) => line.includes('#' + bar.id)) && withBar.filter((line) => line.includes('"Message"')).length === 0, "and its own visible parts: an instance as one line")
  ok(withBar.some((line) => line.includes('#' + heading.id)), "a frame with its words")
  // A placed component's own words that no property drives: a line each, with its id.
  const row = file.instanceOf(toast)
  const amount = new file.Text({ name: 'Amount', characters: '$0' })
  row.appendChild(amount)
  shell.children.find((child) => child.type === 'SLOT').appendChild(row)
  const withRow = (await fiquery({ root: screen })('#' + shell.id).outline(6)).split('\n')
  ok(withRow.some((line) => line.includes('#' + amount.id) && line.includes('"$0"')) && !withRow.some((line) => line.includes('"Saved"') && line.includes('text')), "a placed component's own words show with their ids; a property's text stays its property")
  shell.remove()
}
{
  // A slot deep inside the shell (its body frame, hidden, holds it): the way to it and what's in it show.
  const shell = file.instanceOf(toast)
  for (const child of shell.children) child.visible = false
  const body = new file.Node('FRAME', { name: 'Body', visible: false })
  const slot = new file.Node('SLOT', { name: 'Items' })
  const own = new file.Text({ name: 'Heading', characters: 'Shipping address' })
  slot.appendChild(own)
  body.appendChild(slot)
  shell.appendChild(body)
  screen.appendChild(shell)
  const lines = (await fiquery({ root: screen })('#' + shell.id).outline(5)).split('\n')
  ok(lines.some((line) => line.includes('#' + own.id)) && lines.some((line) => line.includes('#' + slot.id)), "a slot deep inside a shell: its content shows, with ids")
  shell.remove()
}

// ── Text ranges ──
{
  const $ = fiquery({ root: screen })
  $('#' + title.id).range(0, 3).set({ fontWeight: 700, color: '#e5484d' })
  await $.settle()
  ok(!$.error && title.rangeFont && title.rangeFont.s === 0 && title.rangeFont.e === 3 && title.rangeFont.f.style === 'Bold', ".range().set() takes .set()'s words, color included")
}

// ── Lint: what's off the file's system ──
{
  const { lintNodes, componentFor } = await import(pathToFileURL(outfile).href)
  const check = figma.createFrame()
  check.name = 'Check'
  check.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, boundVariables: { color: { id: 'V:1' } } }]
  const styled = figma.createText()
  Object.assign(styled, { name: 'Styled', characters: 'Hello', textStyleId: 'S:bold', fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }] })
  const faint = figma.createText()
  Object.assign(faint, { name: 'Faint', characters: 'Hard to read', textStyleId: '', fills: [{ type: 'SOLID', color: { r: 0.85, g: 0.85, b: 0.85 } }] })
  const loose = figma.createFrame()
  loose.name = 'Frame 12'
  loose.fills = [{ type: 'SOLID', color: { r: 0.1, g: 0.2, b: 0.9 } }]
  const tiny = figma.createFrame()
  Object.assign(tiny, { type: 'INSTANCE', name: 'Icon button', width: 16, height: 16, fills: [] })
  for (const n of [styled, faint, loose, tiny]) check.appendChild(n)
  const found = lintNodes([check])
  ok(found.some((l) => /"Frame 12" fill #1A33E6 isn't one of the system's colours/i.test(l)), 'lint: a loose colour on a screen that binds its colours')
  ok(found.some((l) => /"Faint" has no text style/.test(l)) && !found.some((l) => /"Styled" has no text style/.test(l)), 'lint: text with no style, where others have one')
  ok(found.some((l) => /"Faint" is hard to read: contrast 1\.\d:1/.test(l)) && !found.some((l) => /"Styled" is hard/.test(l)), 'lint: low contrast against the frame behind')
  ok(found.some((l) => /"Frame 12" has Figma's default name/.test(l)), "lint: Figma's default names")
  ok(found.some((l) => /"Icon button" is 16×16, small to tap/.test(l)), 'lint: a small tap target')
  ok(lintNodes([detachedButton]).some((l) => /detached component/.test(l)), 'lint: a detached component')
  const plain = lintNodes([check], { system: false })
  ok(!plain.some((l) => /system|text style|default name/.test(l)) && plain.some((l) => /contrast/.test(l)) && plain.some((l) => /small to tap/.test(l)), 'lint({ system: false }): layout and reading, not the system')
  const hidden = figma.createFrame()
  Object.assign(hidden, { name: 'Hidden bar', visible: false })
  const insideHidden = figma.createText()
  Object.assign(insideHidden, { name: 'Clock', characters: '9:41', textStyleId: '', fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }] })
  hidden.appendChild(insideHidden)
  check.appendChild(hidden)
  ok(!lintNodes([check]).some((l) => /"Clock"|"Hidden bar"/.test(l)), 'lint: nothing inside a hidden layer')
  check.remove()
  let hint = ''
  try { await componentFor('Button Primary') } catch (error) { hint = error.hint }
  ok(/Close ones: Button/.test(hint), 'no component: the closest names in the hint')
}

// ── Variables: made in a script, and undone with it ──
{
  const $ = fiquery({ root: screen, atomic: true })
  $.createVariable('radix', 'lavender/1', 'color', { Light: '#fdfdff', Dark: '#141522' })
  $.createVariable('radix', 'lavender/9', 'color', { Light: '#6e56cf', Dark: '#6e56cf' })
  await $.settle()
  const collections = await figma.variables.getLocalVariableCollectionsAsync()
  const radix = collections.find((c) => c.name === 'radix')
  const made = (await figma.variables.getLocalVariablesAsync()).filter((v) => v.variableCollectionId === radix?.id)
  ok(!$.error && radix && radix.modes.map((m) => m.name).join() === 'Light,Dark' && made.length === 2 && made[1].valuesByMode[radix.modes[1].modeId].r < 0.5, 'createVariable: a collection with Light and Dark, and its variables')
  $.commit()

  const $$ = fiquery({ root: screen, atomic: true })
  $$.createVariable('scratch', 'tmp/1', 'color', { Light: '#ffffff', Dark: '#000000' })
  $$.createVariable('radix', 'lavender/9', 'color', { Light: '#000000' })
  $$('#nope').text('x')
  $$('#' + title.id).props({ Label: 'x' })
  await $$.settle()
  await $$.rollback()
  const after = await figma.variables.getLocalVariableCollectionsAsync()
  const nine = (await figma.variables.getLocalVariablesAsync()).find((v) => v.name === 'lavender/9')
  ok(!after.some((c) => c.name === 'scratch') && nine.valuesByMode[radix.modes[0].modeId].b > 0.7, 'a failed script takes back the collection it made and the values it changed')
}

// ── Variables and styles: settings, renames, removals, updates; a failed script puts them all back ──
{
  const all = async () => figma.variables.getLocalVariablesAsync()
  const $ = fiquery({ root: screen, atomic: true })
  $.createVariable('radix', 'lavender/9', 'color', { Light: '#6e56cf' }, { description: 'Solid backgrounds', scopes: ['fill', 'STROKE_COLOR'], code: { web: 'var(--lavender-9)' }, hidden: true })
  $.createStyle('paint', 'Brand/500', '#6c5ce7')
  $.createStyle('paint', 'Brand/500', '#00ff00', { description: 'Updated' })
  await $.settle()
  const nine = (await all()).find((v) => v.name === 'lavender/9')
  const paints = await figma.getLocalPaintStylesAsync()
  ok(!$.error && nine.description === 'Solid backgrounds' && nine.scopes.join() === 'ALL_FILLS,STROKE_COLOR' && nine.codeSyntax.WEB === 'var(--lavender-9)' && nine.hiddenFromPublishing === true, 'createVariable: description, scopes (designer words or Figma\'s), code syntax, hidden')
  ok(paints.length === 1 && paints[0].description === 'Updated' && paints[0].paints[0].color.g > 0.9, 'createStyle: a second call with the name updates the style, never a duplicate')
  $.commit()

  const $$ = fiquery({ root: screen, atomic: true })
  $$.renameVariable('lavender/9', 'brand/9', 'radix')
  $$.renameMode('radix', 'Light', 'Day')
  $$.renameCollection('radix', 'Brand')
  $$.renameStyle('Brand/500', 'Brand/Primary')
  $$.removeVariable('lavender/1')
  $$.removeStyle('Brand/Primary')
  $$.createVariable('Brand', 'brand/9', 'color', { Day: '#000000' }, { scopes: ['gap'], code: { web: 'var(--x)' } })
  await $$.settle()
  const renamed = (await all()).find((v) => v.id === nine.id)
  ok(/brand\/9/.test(await $$.variables()) && !/lavender\/9/.test(await $$.variables()), 'a renamed variable is listed by its new name at once')
  ok(!$$.error && renamed.name === 'brand/9' && (await figma.variables.getLocalVariableCollectionsAsync()).some((c) => c.name === 'Brand' && c.modes[0].name === 'Day') && (await all()).some((v) => v.name === 'lavender/1'), 'renames apply at once; removals wait for the script to finish')
  $$('#' + title.id).props({ Label: 'x' })
  await $$.settle()
  await $$.rollback()
  const back = (await all()).find((v) => v.id === nine.id)
  const radix = (await figma.variables.getLocalVariableCollectionsAsync()).find((c) => c.name === 'radix')
  ok(back.name === 'lavender/9' && radix && radix.modes[0].name === 'Light' && back.scopes.join() === 'ALL_FILLS,STROKE_COLOR' && back.codeSyntax.WEB === 'var(--lavender-9)' && back.valuesByMode[radix.modes[0].modeId].b > 0.7 && (await figma.getLocalPaintStylesAsync())[0]?.name === 'Brand/500' && (await all()).some((v) => v.name === 'lavender/1'), 'a failed script puts back names, modes, settings and values, and removes nothing')

  const $3 = fiquery({ root: screen, atomic: true })
  $3.removeVariable('lavender/1', 'radix')
  $3.removeStyle('Brand/500')
  await $3.settle()
  $3.commit()
  ok(!(await all()).some((v) => v.name === 'lavender/1') && !(await figma.getLocalPaintStylesAsync()).length, 'removals happen when the script finishes')

  const $4 = fiquery({ root: screen, atomic: true })
  $4.renameVariable('lavender/99', 'x')
  await $4.settle()
  ok(/no variable "lavender\/99"/.test(String($4.error && $4.error.message)) && /Close ones: lavender\/9/.test($4.error.hint), 'a name that isn\'t there fails with the closest')
}

// Text matches ignore the spaces around it.
{
  const $ = fiquery({ root: screen })
  const spaced = figma.createText()
  Object.assign(spaced, { name: 'Dismiss', characters: '  No thanks' })
  screen.appendChild(spaced)
  ok((await $('text', { text: 'No thanks' }).get()).length === 1 && (await $('text', { text: 'no THANKS' }).get()).length === 1, 'text and names match ignoring case and surrounding spaces')
  spaced.remove()
}

// Hiding part of a component's instance: the columns around it hug what's left (no gap); outside an instance, nothing changes.
{
  const $ = fiquery({ root: screen })
  const card = figma.createFrame()
  Object.assign(card, { type: 'INSTANCE', name: 'Message', layoutMode: 'VERTICAL', layoutSizingVertical: 'FIXED' })
  const body = figma.createFrame()
  Object.assign(body, { name: 'Body', layoutMode: 'VERTICAL', layoutSizingVertical: 'FIXED' })
  const actions = figma.createFrame()
  Object.assign(actions, { name: 'Actions' })
  body.appendChild(actions)
  card.appendChild(body)
  screen.appendChild(card)
  const plain = figma.createFrame()
  Object.assign(plain, { name: 'Plain', layoutMode: 'VERTICAL', layoutSizingVertical: 'FIXED' })
  const inside = figma.createFrame()
  plain.appendChild(inside)
  screen.appendChild(plain)
  $('#' + actions.id).hide()
  $('#' + inside.id).hide()
  await $.settle()
  ok(!actions.visible && body.layoutSizingVertical === 'HUG' && card.layoutSizingVertical === 'HUG' && plain.layoutSizingVertical === 'FIXED', 'hiding inside an instance: its columns hug what is left; elsewhere nothing changes')
  card.remove(); plain.remove()
}

// Inside a component placed in another's slot, Figma can't read a layer's parent: hiding still
// works, and the columns hug from the component down; .parent() says what to do instead.
{
  const $ = fiquery({ root: screen })
  const flag = figma.createFrame()
  Object.assign(flag, { type: 'INSTANCE', name: 'Flag', layoutMode: 'VERTICAL', layoutSizingVertical: 'FIXED' })
  const body = figma.createFrame()
  Object.assign(body, { name: 'Frame 6', layoutMode: 'VERTICAL', layoutSizingVertical: 'FIXED' })
  const row = figma.createFrame()
  Object.assign(row, { name: 'Frame 5' })
  body.appendChild(row)
  flag.appendChild(body)
  screen.appendChild(flag)
  flag.findAllWithCriteria = ({ types }) => [body, row].filter((n) => types.includes(n.type))
  Object.defineProperty(row, 'parent', { get() { throw new Error('in get_parent: The node does not exist') }, configurable: true })
  $('instance', { name: 'Flag' }).find('frame', { name: 'Frame 5' }).hide()
  await $.settle()
  ok(!$.error && row.visible === false && body.layoutSizingVertical === 'HUG' && flag.layoutSizingVertical === 'HUG', 'hiding in a slotted component: hidden, and the columns hug from the component down')
  const $$ = fiquery({ root: screen })
  $$('instance', { name: 'Flag' }).find('frame', { name: 'Frame 5' }).parent().hide()
  await $$.settle()
  ok($$.error && /can't reach this layer's parent/.test($$.error.message) && /find\('frame', \{ name/.test($$.error.hint), ".parent() where Figma can't: a failure with what to do")
  delete row.parent
  flag.remove()
}

// A font Figma can't load (not installed) doesn't stop a change to its text: the text is set in Inter
// at the same weight, and the report says which font and why. A text style in that font is skipped, with a warning.
{
  const load = figma.loadFontAsync
  figma.loadFontAsync = async (font) => { if (font.family === 'Be Vietnam Pro') throw new Error(`The font "${font.family} ${font.style}" could not be loaded`) }
  const heading = figma.createText()
  Object.assign(heading, { name: 'Heading', characters: 'Shoes', fontName: { family: 'Be Vietnam Pro', style: 'Bold' } })
  screen.appendChild(heading)
  const $ = fiquery({ root: screen })
  $('text', { name: 'Heading' }).text('Offers')
  await $.settle()
  const report = $.report()
  ok(!$.error && heading.characters === 'Offers' && heading.fontName.family === 'Inter' && heading.fontName.style === 'Bold', "a font Figma can't load: the text changes, set in Inter at its weight")
  ok(report.warnings.some((w) => w.includes('Be Vietnam Pro Bold') && w.includes('Inter')), 'the report names the font that was swapped')
  ok(!$.report().warnings.some((w) => w.includes('Be Vietnam Pro')), 'and says it once')
  heading.remove()
  figma.loadFontAsync = load
}

// Detach: an instance whose component can't stretch becomes a frame the chain goes on into; a rollback brings it back.
{
  const row = file.instanceOf(toast)
  screen.appendChild(row)
  const $ = fiquery({ root: screen, atomic: true })
  $('#' + row.id).detach().find('text', { name: 'Message' }).text('Order placed')
  await $.settle()
  ok(!$.error && row.type === 'FRAME' && row.detachedInfo && row.children[0].characters === 'Order placed', 'detach: a plain frame, changed through the chain')
  ok($.report().log.some((line) => /^detach #/.test(line)), 'and the log says what was detached')
  const instances = () => screen.children.filter((n) => n.type === 'INSTANCE' && n.main === toast && n.visible !== false).length
  const before = instances()
  await $.rollback()
  ok(instances() === before + 1, 'a rollback brings the instance back')
  for (const n of screen.children.filter((n) => n.main === toast)) n.remove()
}

// Clone: the copy goes right after its original, in the same parent (Figma itself puts clones on the page).
{
  const $ = fiquery({ root: screen, atomic: true })
  const parent = price1.parent
  const before = parent.children.length
  $('#' + price1.id).clone()
  await $.settle()
  ok(!$.error && parent.children.length === before + 1 && parent.children[parent.children.indexOf(price1) + 1].name === price1.name, 'clone: right after its original, in the same parent')
  await $.rollback()
  ok(parent.children.length === before, 'and a rollback takes it away')
}

// A component made after the file's components were first looked up is still found by name.
{
  const $ = fiquery({ root: screen, atomic: true })
  await $.component('Button')
  const card = new file.Node('FRAME', { name: 'Late Card', width: 20, height: 20 })
  screen.appendChild(card)
  $('#' + card.id).toComponent('Late Card')
  await $.settle()
  const found = await $.component('Late Card').catch(() => null)
  ok(found && found.name === 'Late Card', 'a component made since the first lookup is found by name')
  await $.rollback()
}

// Arranging: align, distribute, place next to another, fit a frame to its content.
{
  const board = new file.Node('FRAME', { name: 'Board', width: 400, height: 400 })
  const a = new file.Node('FRAME', { name: 'A', x: 10, y: 10, width: 20, height: 20 })
  const b = new file.Node('FRAME', { name: 'B', x: 50, y: 30, width: 20, height: 40 })
  const c = new file.Node('FRAME', { name: 'C', x: 130, y: 5, width: 20, height: 20 })
  for (const n of [a, b, c]) board.appendChild(n)
  file.page.appendChild(board)
  const $ = fiquery({ root: board, atomic: true })
  $('frame', { name: ['A', 'B', 'C'] }).align('top')
  await $.settle()
  ok(!$.error && a.y === 5 && b.y === 5 && c.y === 5, 'align: every one on the top edge of the box around them')
  $('frame', { name: ['A', 'B', 'C'] }).distribute('horizontal')
  await $.settle()
  ok(b.x === 70, 'distribute: even gaps between the first and the last')
  $('frame', { name: 'C' }).place('below', '#' + a.id, 8)
  await $.settle()
  ok(c.x === a.x && c.y === a.y + a.height + 8, 'place: below another, lined up with it')
  $('#' + board.id).fit()
  await $.settle()
  ok(board.width === 80 && a.x === 0, 'fit: a frame cut to the box around its children')
  await $.rollback()
  ok(a.y === 10 && b.x === 50 && board.width === 400, 'and a rollback puts every one back')
  board.remove()
}

// Component properties: renamed, a new default, removed; slots made and reset.
{
  const comp = new file.Node('COMPONENT', { name: 'Card', defs: { 'Label#9:1': { type: 'TEXT', defaultValue: 'Hi' }, 'Icon#9:2': { type: 'BOOLEAN', defaultValue: true } } })
  file.page.appendChild(comp)
  const $ = fiquery({ root: file.page, atomic: true })
  $('#' + comp.id).editProp('Label', { name: 'Title', default: 'Buy' }).removeProp('Icon')
  const slot = $('#' + comp.id).addSlot('Content')
  await $.settle()
  const names = Object.keys(comp.defs).map((k) => k.replace(/#.*$/, ''))
  ok(!$.error && names.includes('Title') && !names.includes('Icon') && Object.values(comp.defs).some((d) => d.defaultValue === 'Buy'), 'editProp and removeProp')
  ok(comp.children.some((n) => n.type === 'SLOT' && n.name === 'Content') && (await slot.count()) === 1, 'addSlot: a named slot, selected')
  $('slot', { name: 'Content' }).resetSlot()
  await $.settle()
  ok(comp.children.find((n) => n.type === 'SLOT').wasReset, 'resetSlot')
  comp.remove()
}

// Pages, fonts, and file-wide renames of variables and styles, all undone by a rollback.
{
  const $ = fiquery({ root: file.page, atomic: true })
  $.createPage('Flows')
  await $.settle()
  ok(!$.error && figma.root.children.some((p) => p.type === 'PAGE' && p.name === 'Flows'), 'createPage')
  await $.renamePage('Flows', 'User flows')
  ok(figma.root.children.some((p) => p.name === 'User flows'), 'renamePage')
  ok(/Inter: Regular, Medium, Bold, Italic/.test(await $.fonts('inter')), 'fonts, a family a line')
  const renamed = await $.renameVariables('primary', 'brand')
  ok(renamed === 1 && file.primary.name === 'color/brand', 'renameVariables: every match, how many')
  ok((await $.renameStyles('Body', 'Copy')) === 1 && file.bold.name === 'Copy/16 Bold', 'renameStyles')
  await $.rollback()
  ok(file.primary.name === 'color/primary' && file.bold.name === 'Body/16 Bold' && !figma.root.children.some((p) => /flows/i.test(p.name)), 'a rollback puts names back and takes the page away')
}

// Hard-to-read text is lint even without the system checks (Popover's check runs them off).
{
  const { lintNodes } = await import(pathToFileURL(outfile).href)
  const card = new file.Node('FRAME', { name: 'Card', fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }] })
  const faint = new file.Text({ name: 'Faint', characters: 'Hard to read', fills: [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.9 } }], fontSize: 14 })
  card.appendChild(faint)
  screen.appendChild(card)
  ok(lintNodes([card], { system: false }).some((line) => line.includes('hard to read')), 'contrast in lint with system checks off')
  card.remove()
}


// A layer Figma has lost (a stale instance sublayer: reading its children throws) doesn't stop a read or a copy.
{
  const { lintNodes } = await import(pathToFileURL(outfile).href)
  const card = new file.Node('FRAME', { name: 'Card' })
  const broken = new file.Node('FRAME', { name: 'Broken' })
  const ok1 = new file.Text({ name: 'Total', characters: '$0' })
  card.appendChild(broken)
  card.appendChild(ok1)
  Object.defineProperty(broken, 'children', { get() { throw new Error('in get_children: The node (instance sublayer or table cell) with id "I1;2" does not exist') }, configurable: true })
  card.findAll = function () { throw new Error('in get_children: The node does not exist') }
  screen.appendChild(card)
  const $ = fiquery({ root: screen, atomic: true })
  const outline = await $('#' + card.id).outline(4)
  ok(outline.includes('#' + ok1.id) && outline.includes('"Broken"'), 'outline: past a layer Figma lost, the rest read')
  ok((await $('#' + card.id).find('text', { name: 'Total' }).count()) === 1, 'find: past a lost layer')
  ok(Array.isArray(lintNodes([card], { system: false })), 'lint: past a lost layer')
  $('#' + card.id).clone()
  await $.settle()
  ok(!$.error, 'clone: past a lost layer')
  await $.rollback()
  delete card.findAll
  delete broken.children
  card.remove()
}

// ── Layers Figma rebuilt: a variant switch, an id that's gone, a layer no longer where it was ──
{
  // A variant and a text in one props(): the variant first, on its own, then the text on the new layers.
  const calls = []
  const real = buy.setProperties
  buy.setProperties = function (change) { calls.push(Object.keys(change)); return real.call(this, change) }
  const $ = fiquery({ root: screen, atomic: true })
  $('#' + buy.id).props({ Label: 'Pay', State: 'Disabled' })
  const err = await $.settle()
  ok(!err && calls.length === 2 && calls[0].join() === 'State' && calls[1].join() === 'Label#1:2' && buy.main.variantProperties.State === 'Disabled' && buy.props['Label#1:2'].value === 'Pay', 'props(): a variant is switched before the texts, in a call of its own')
  await $.rollback()
  buy.setProperties = real
}
{
  const $ = fiquery({ root: screen, atomic: true })
  $('#999:9').text('x')
  const err = await $.settle()
  ok(err && /no layer #999:9/.test(err.message) && /Read the outline again/.test(err.hint), '$(#id) that is gone stops the script, saying to read the outline again')
  await $.rollback()
}
{
  const $ = fiquery({ root: screen, atomic: true })
  $(screen).find('#999:9').text('x')
  const err = await $.settle()
  ok(err && /no layer #999:9/.test(err.message), '.find(#id) that is gone stops the script, not a later step on nothing')
  await $.rollback()
}
{
  // A layer Figma replaced: still parented, no longer among the parent's children.
  const ghost = title.parent.children[title.parent.children.indexOf(title)]
  const at = title.parent.children.indexOf(title)
  title.parent.children.splice(at, 1)
  const $ = fiquery({ root: screen, atomic: true })
  $(ghost).before('<text value="x"/>')
  const err = await $.settle()
  ok(err && /isn't where it was found/.test(err.message) && !/negative index/.test(err.message), 'before() on a rebuilt layer: says so, never an insert at -1')
  await $.rollback()
  title.parent.children.splice(at, 0, title)
}
{
  // A shell's slot: Figma's search gives stand-ins for its layers (ids "I<shell>;<slot>;…");
  // the outline's ids are the slot's real children, and those are what scripts find.
  const { Node } = file
  const shellScreen = new Node('FRAME', { name: 'Checkout' })
  const shell = new Node('INSTANCE', { name: 'Shells/Level 2', props: {} })
  const slot = new Node('SLOT', { name: 'Content', id: `I${shell.id};9:1` })
  const real = new Node('FRAME', { name: 'Form' })
  shellScreen.appendChild(shell); shell.appendChild(slot); slot.appendChild(real)
  const standIn = new Node('FRAME', { name: 'Form', id: `${slot.id};${real.id}x` })
  shellScreen.findAllWithCriteria = ({ types }) => [shell, slot, standIn].filter((n) => types.includes(n.type))
  screen.appendChild(shellScreen)
  const $ = fiquery({ root: shellScreen, atomic: true })
  const byId = await $(shellScreen).find('#' + real.id)
  const byName = await $(shellScreen).find('frame', { name: 'Form' })
  ok(byId.length === 1 && byId[0] === real && byName.length === 1 && byName[0] === real, 'a layer in a shell\'s slot: found by its outline id and by name, never Figma\'s stand-in')
  await $.rollback()
  shellScreen.remove()
}
{
  // A layer Figma's search doesn't return at all: found by Figma's own lookup, inside the screen.
  const { Node } = file
  const box = new Node('FRAME', { name: 'Box' })
  const hidden = new Node('FRAME', { name: 'Deep' })
  box.appendChild(hidden)
  screen.appendChild(box)
  const realFindAll = box.findAll
  box.findAll = () => []
  box.findAllWithCriteria = () => []
  box.findOne = () => null
  const $ = fiquery({ root: screen, atomic: true })
  const got = await $(box).find('#' + hidden.id)
  ok(got.length === 1 && got[0] === hidden, '.find(#id): Figma\'s own lookup finds a layer its search misses (a slot\'s)')
  await $.rollback()
  box.findAll = realFindAll
  delete box.findAllWithCriteria
  delete box.findOne
  box.remove()
}
{
  // An id the outline showed, gone since (the layer rebuilt): the one layer with its name, said in the log.
  const { Node, Text } = file
  const card = new Node('FRAME', { name: 'Card' })
  const old = new Text({ name: 'Heading', characters: 'Old' })
  card.appendChild(old)
  screen.appendChild(card)
  const $ = fiquery({ root: screen, atomic: true })
  await $(card).outline(3)
  const oldId = old.id
  old.remove()
  const fresh = new Text({ name: 'Heading', characters: 'Old' })
  card.appendChild(fresh)
  $(card).find('#' + oldId).text('New')
  const err = await $.settle()
  const report = $.report()
  ok(!err && fresh.characters === 'New' && report.warnings.some((w) => w.includes(`used #${fresh.id}`)), 'an id that\'s gone: the one layer with the name the outline showed, said in the log')
  await $.rollback()
  card.remove()
}

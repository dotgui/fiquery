// figuery against a fake Figma file: finding with (kind, filters), jQuery's
// rules (order, getters, end, each, plugins), setters, components, markup,
// lint and rollback.
//
//   node packages/figuery/test/figuery.test.mjs
import { buildSync } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as file from './fakeFigma.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const outfile = join(mkdtempSync(join(tmpdir(), 'figuery-')), 'figuery.mjs')
buildSync({ entryPoints: [join(here, '../src/figuery.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'error' })
const { figuery } = await import(pathToFileURL(outfile).href)
const { screen, title, price1, price2, promo, total, footer, buy, detachedButton, hiddenBadge, set, toast } = file
const ok = (c, msg) => { if (!c) { console.log('FAIL:', msg); process.exitCode = 1 } else console.log('ok:', msg) }

// ── Finding: $(kind, filters) ──
{
  const $ = figuery({ root: screen })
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
  const e = figuery({ root: screen })
  e('text', { nmae: 'Price' })
  const typo = await e.settle()
  ok(typo && /no filter "nmae"/.test(typo.message) && /name/.test(typo.hint), 'a misspelt filter fails, with the filters there are')
  const k = figuery({ root: screen })
  k('text[name^=Price]')
  const old = await k.settle()
  ok(old && /isn't a kind/.test(old.message) && /\$\('text', \{ name/.test(old.hint), 'selector strings are gone: the error shows the (kind, filters) form')
}

// ── jQuery's rules ──
{
  const $ = figuery({ root: screen })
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
  const e = figuery({ root: screen })
  e('#' + buy.id).props({ Lable: 'x' })
  const err = await e.settle()
  ok(err && /no property "Lable"/.test(err.message) && /Label/.test(err.hint), 'a wrong property name fails with the names it has')
  title.characters = 'Air Max 90'
  total.characters = 'Total $120'
}

// ── Setting, in designers' words or Figma's ──
{
  const $ = figuery({ root: screen })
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
  const $ = figuery({ root: screen })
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
  const $ = figuery({ root: screen, atomic: true })
  $('#' + promo.id).hide()
  $('#' + price1.id).text('$99')
  $('#' + price1.id).props({ Label: 'x' })
  await $.settle()
  await $.rollback()
  ok(promo.visible === true && price1.characters === '$120', 'a failed script is undone: visibility and text put back')
}

// ── Component tags and new screens ──
{
  const $ = figuery({ root: screen })
  const before = file.page.children.length
  const made = await $.screen('Checkout', '<col name="Body" gap="12" p="16" w="fill"><text value="Pay for your order"/><Button State="Disabled">Pay $120</Button></col><Toast message="Paid"/>', { gap: 16 })
  const shot = made[0]
  const body = shot.children[0]
  const pay = body.children[1]
  const right = Math.max(...file.page.children.slice(0, before).map((n) => n.x + n.width))
  ok(shot.name === 'Checkout' && shot.parent === file.page && shot.layoutMode === 'VERTICAL' && shot.width === 390 && shot.itemSpacing === 16 && shot.x === right + 120, '$.screen: a new vertical frame, 390 wide, right of everything on the page')
  ok(body.layoutSizingHorizontal === 'FILL' && pay.type === 'INSTANCE' && pay.main.variantProperties.State === 'Disabled' && pay.props['Label#1:2'].value === 'Pay $120', '<Button State="Disabled">Pay $120</Button>: a real instance, variant by attribute, words to its text property')
  ok(shot.children[1].type === 'INSTANCE' && shot.children[1].main === toast && shot.children[1].props['Message#2:1'].value === 'Paid', '<Toast message="Paid"/>: properties by readable name, any case')
  const e = figuery({ root: screen })
  e.screen('Bad', '<Buton/>')
  const err = await e.settle()
  ok(err && /Buton/.test(err.message), 'a misspelt component tag fails')
  shot.remove()
}

// ── Text ranges ──
{
  const $ = figuery({ root: screen })
  $('#' + title.id).range(0, 3).set({ fontWeight: 700, color: '#e5484d' })
  await $.settle()
  ok(!$.error && title.rangeFont && title.rangeFont.s === 0 && title.rangeFont.e === 3 && title.rangeFont.f.style === 'Bold', ".range().set() takes .set()'s words, color included")
}

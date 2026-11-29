// fiquery/agent against the fake Figma file: the everyday scenarios as an
// agent sends them (markup built by fiquery's own builder), rollback, reads,
// the fence around the raw API, and the checks before a script runs.
//
//   node test/agent.test.mjs
import { buildSync } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as file from './fakeFigma.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const outfile = join(mkdtempSync(join(tmpdir(), 'fiquery-agent-')), 'agent.mjs')
buildSync({ entryPoints: [join(here, '../src/agent.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'error' })
const { runScript, readLayer, scriptIn, headerIn, markupIn, idsIn, scriptProblems, REFERENCE } = await import(pathToFileURL(outfile).href)
const { screen, title, price1, price2, promo, total, footer, buy, toast, root, page } = file
const ok = (c, msg) => { if (!c) { console.log('FAIL:', msg); process.exitCode = 1 } else console.log('ok:', msg) }

// 1. A toast, on a copy.
const toastRun = await runScript({
  within: screen.id, copyOf: screen.id, copyName: 'Product / Saved',
  script: "screen.overlay('<instance component=\"Toast\" message=\"Saved to cart\"/>', 'bottom', 24)",
})
const toastCopy = await figma.getNodeByIdAsync(toastRun.copy)
const placed = toastCopy && toastCopy.children.find((n) => n.type === 'INSTANCE' && n.main === toast)
ok(toastRun.ok && toastCopy.name === 'Product / Saved' && toastCopy.x > screen.x + screen.width, '1. a copy beside the screen')
ok(placed && placed.props['Message#2:1'].value === 'Saved to cart' && placed.layoutPositioning === 'ABSOLUTE', '1. the toast is a real Toast instance, its message set by readable name, out of the flow')

// 2. On a copy, the original's ids find the copy's layers.
const cartRun = await runScript({
  within: screen.id, copyOf: screen.id, copyName: 'Product / Added',
  script: `screen.find('#${buy.id}').props({ Style: 'Secondary', Label: 'Added ✓' })
screen.find('#${promo.id}').hide()`,
})
const cartCopy = await figma.getNodeByIdAsync(cartRun.copy)
const cartBuy = cartCopy.findOne((n) => n.type === 'INSTANCE')
ok(cartRun.ok && cartBuy.main.variantProperties.Style === 'Secondary' && cartBuy.props['Label#1:2'].value === 'Added ✓' && cartCopy.findOne((n) => n.name === 'Promo').visible === false, "2. variant, label and hide, by the original's ids")
ok(buy.main.variantProperties.Style === 'Primary' && promo.visible, '2. the original is untouched')

// 3. Every match at once.
const styleRun = await runScript({ within: screen.id, script: "$('text', { name: 'Price*' }).textStyle('Body/16 Bold')" })
ok(styleRun.ok && price1.textStyleId === 'S:bold' && price2.textStyleId === 'S:bold' && styleRun.changed.length === 2, '3. every match changed, and reported as changed')

// 4. Tokens.
const bindRun = await runScript({ within: screen.id, script: "$('any', { fill: '#6c5ce7' }).bind('fill', 'color/primary')" })
ok(bindRun.ok && price1.fills[0].boundVariables.color.id === 'V:1' && promo.fills[0].boundVariables.color.id === 'V:1', '4. every hard-coded purple bound to color/primary')

// Rollback, values, warnings, the fence.
const before = title.characters
const failCopy = await runScript({ within: screen.id, copyOf: screen.id, script: `$('#${title.id}').text('Changed')\n$('#${title.id}').props({ Label: 'x' })` })
ok(!failCopy.ok && failCopy.rolledBack && !failCopy.copy && page.children.filter((n) => n.name === screen.name).length === 1, 'a failing script on a copy: the copy removed')
const failHere = await runScript({ within: screen.id, script: `$('#${title.id}').text('Changed')\n$('#${title.id}').props({ Label: 'x' })` })
ok(!failHere.ok && failHere.error && title.characters === before, 'a failing script in place: text put back, the error returned')
const readRun = await runScript({ within: screen.id, script: `return $('#${buy.id}').outline()` })
ok(readRun.ok && /instance "Add to cart"/.test(readRun.value), 'a script can return a read')
const layerRun = await runScript({ within: screen.id, script: `return $('#${total.id}').get(0)` })
ok(layerRun.ok && layerRun.value === `#${total.id} text "Total"`, 'a returned layer comes back as its id, kind and name')
const missRun = await runScript({ within: screen.id, script: "$('text', { name: 'Nope' }).text('x')" })
ok(missRun.ok && missRun.warnings.some((w) => /matched nothing/.test(w)) && !missRun.changed.length, 'an empty match is quiet, but reported')
const noFigma = await runScript({ within: screen.id, script: 'figma.currentPage.name = "x"' })
ok(!noFigma.ok && page.name === 'Page 1', 'scripts get fiquery, not the raw API')

// Reads.
const outline = await readLayer({ what: 'outline', id: screen.id })
ok(/^#\d+:\d+ frame "Product"/.test(outline) && /instance "Add to cart" .* of Button/.test(outline), 'outline: one line per layer, kinds in fiquery words')
ok(typeof await readLayer({ what: 'lint', id: screen.id }) === 'string', 'lint read')

// Text work: a model's answer, and checks before running.
const answer = '{"intent":"change"}\n```js\n$(\'#12:34\').append(\'<row gap="8"><text value="Hi"/></row>\')\n```'
ok(scriptIn(answer).startsWith("$('#12:34')") && headerIn(answer).intent === 'change', 'scriptIn and headerIn read a JSON header and a ```js block')
ok(JSON.stringify(markupIn(scriptIn(answer))) === '["<row gap=\\"8\\"><text value=\\"Hi\\"/></row>"]' && JSON.stringify(idsIn(scriptIn(answer))) === '["12:34"]', 'markupIn and idsIn')
ok(scriptProblems(scriptIn(answer), '#12:34 frame "Card"').length === 0, 'a good script has no problems')
const problems = scriptProblems("$('#9:9').append('<row><text value=\"x\"></row>'", '#12:34 frame "Card"')
ok(problems.some((p) => /valid JavaScript/.test(p)) && problems.some((p) => /#9:9/.test(p)) && problems.some((p) => /well-formed/.test(p)), 'scriptProblems: bad JavaScript, unknown ids, markup left open')
ok(scriptProblems("$('#1:1').append('<text value=\"a > b\"/>')").length === 0, 'a ">" inside an attribute is fine; ids unchecked without an outline')
ok(REFERENCE.length < 6000 && REFERENCE.includes('$(kind, filters)'), 'the cheat sheet is one short page')

// The side-by-side examples (examples/compare) against the fake Figma file:
// each pair is run both ways, each in a fresh file, and must end the same.
// The plain version gets `screen` (the screen's node) and `figma`; the figuery
// version runs through figuery/agent's runScript, rooted at the screen.
//
//   node test/examples.test.mjs
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, '../examples/compare')
const [example, which] = process.argv.slice(2)

// What each example should have done, the same for both versions.
const CHECKS = {
  '01-disable-buttons': ({ buy }) => buy.main.variantProperties.State === 'Disabled',
  '02-bold-prices': ({ price1, price2 }) => price1.fontName.style === 'Bold' && price2.fontName.style === 'Bold',
  '03-bind-brand-color': ({ price1, promo }) => price1.fills[0].boundVariables.color.id === 'V:1' && promo.fills[0].boundVariables.color.id === 'V:1',
  '04-button-label': ({ buy }) => buy.props['Label#1:2'].value === 'Pay now',
  '05-toast': ({ screen, toast }) => {
    const t = screen.children.find((n) => n.type === 'INSTANCE' && n.main === toast)
    return t && t.props['Message#2:1'].value === 'Saved' && t.layoutPositioning === 'ABSOLUTE' && t.y === screen.height - t.height - 96
  },
  '06-copy-a-screen': ({ page, buy, promo }) => {
    const copy = page.children.find((n) => n.name === 'Product / Added to cart')
    const b = copy && copy.findOne((n) => n.type === 'INSTANCE')
    return b && b.main.variantProperties.Style === 'Secondary' && b.props['Label#1:2'].value === 'Added ✓' && copy.findOne((n) => n.name === 'Promo').visible === false && buy.main.variantProperties.Style === 'Primary' && promo.visible
  },
  '07-component-with-variants': ({ root }) => {
    const set = root.findAll((n) => n.type === 'COMPONENT_SET' && n.name === 'Footer')[0]
    return set && set.children.length === 2 && set.children[1].findOne((n) => n.type === 'INSTANCE').main.variantProperties.State === 'Disabled' && set.children[0].x !== set.children[1].x
  },
  '08-append-a-row': ({ footer }) => {
    const row = footer.children.find((n) => n.name === 'Note')
    return row && row.layoutMode === 'HORIZONTAL' && row.layoutSizingHorizontal === 'FILL' && row.children[0].characters === 'Free returns within 30 days' && row.children[0].fontSize === 12
  },
  '09-text-style': ({ price1, price2 }) => price1.textStyleId === 'S:bold' && price2.textStyleId === 'S:bold',
  '10-dark-mode': ({ screen }) => screen.explicitVariableModes && screen.explicitVariableModes['C:1'] === 'm2',
  '11-audit-detached': ({ detachedButton }, value) => JSON.stringify(value) === JSON.stringify([detachedButton.id]),
  '13-screen-from-components': ({ page, toast }) => {
    const shot = page.children.find((n) => n.name === 'Checkout')
    const [heading, pay, done] = shot ? shot.children : []
    const right = Math.max(...page.children.filter((n) => n !== shot).map((n) => n.x + n.width))
    return shot && shot.layoutMode === 'VERTICAL' && shot.width === 390 && shot.itemSpacing === 16 && shot.paddingTop === 24 && shot.x === right + 120 &&
      heading.characters === 'Pay for your order' && pay.main.variantProperties.State === 'Disabled' && pay.layoutSizingHorizontal === 'FILL' && pay.props['Label#1:2'].value === 'Pay $120' &&
      done.main === toast && done.props['Message#2:1'].value === 'Paid'
  },
  '12-outline-for-an-agent': ({ buy }, value) => typeof value === 'string' && value.includes(`#${buy.id}`) && /Add to cart/.test(value) && /Button/.test(value),
}

if (example) {
  // One example, one way, in a fresh file.
  const file = await import('./fakeFigma.mjs')
  const ids = { '12:34': file.screen.id, '12:58': file.buy.id, '12:55': file.promo.id, '12:40': file.footer.id }
  const script = readFileSync(join(dir, example, `${which}.js`), 'utf8').replace(/12:(34|58|55|40)/g, (id) => ids[id])
  let value
  if (which === 'plugin-api') {
    value = await new Function('screen', 'figma', `return (async () => {\n${script}\n})()`)(file.screen, globalThis.figma)
  } else {
    const outfile = join(mkdtempSync(join(tmpdir(), 'figuery-ex-')), 'agent.mjs')
    buildSync({ entryPoints: [join(here, '../src/agent.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'error' })
    const { runScript } = await import(pathToFileURL(outfile).href)
    const result = await runScript({ script, within: file.screen.id })
    if (!result.ok) throw new Error(`${result.error} (${result.hint})`)
    value = result.value
  }
  // Ids come back as "#1:1" from figuery and "1:1" from the plain version.
  const plain = Array.isArray(value) ? value.map((v) => String(v).replace(/^#/, '')) : value
  process.stdout.write(CHECKS[example](file, plain) ? 'pass' : 'fail')
} else {
  for (const name of readdirSync(dir).sort()) {
    for (const way of ['plugin-api', 'figuery']) {
      let out
      try {
        out = execFileSync(process.execPath, [fileURLToPath(import.meta.url), name, way], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      } catch (error) {
        out = `error: ${String(error.stderr).split('\n').find((l) => /Error/.test(l)) || error.message}`
      }
      if (out === 'pass') console.log(`ok: ${name} (${way})`)
      else { console.log(`FAIL: ${name} (${way}): ${out}`); process.exitCode = 1 }
    }
  }
}

// The Claude Code plugin end to end: an MCP client (as Claude Code is) starts
// the built server (claude-plugin/server/fiquery-mcp.mjs); the built Figma
// plugin (claude-plugin/figma-plugin/code.js) runs against the fake Figma
// file, with its panel's bridge stood in for by a WebSocket client here.
//
//   npm run build:claude-plugin && node test/claude-plugin.test.mjs
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as file from './fakeFigma.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const plugin = join(here, '../claude-plugin')
const ok = (c, msg) => { if (!c) { console.log('FAIL:', msg); process.exitCode = 1 } else console.log('ok:', msg) }
const PORT = String(40000 + (process.pid % 10000))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// The plugin's manifests point where they should.
const mcp = JSON.parse(readFileSync(join(plugin, '.mcp.json'), 'utf8'))
const market = JSON.parse(readFileSync(join(here, '../.claude-plugin/marketplace.json'), 'utf8'))
const manifest = JSON.parse(readFileSync(join(plugin, '.claude-plugin/plugin.json'), 'utf8'))
const figmaManifest = JSON.parse(readFileSync(join(plugin, 'figma-plugin/manifest.json'), 'utf8'))
ok(mcp.mcpServers.fiquery.args[0] === '${CLAUDE_PLUGIN_ROOT}/server/fiquery-mcp.mjs' && market.plugins[0].source === './claude-plugin' && market.plugins[0].name === manifest.name, 'manifests: the marketplace points at the plugin, the plugin at its server')
ok(readFileSync(join(plugin, 'figma-plugin/ui.html'), 'utf8').includes('3055') && figmaManifest.networkAccess.devAllowedDomains.includes('ws://localhost:3055') && figmaManifest.main === 'code.js', 'Figma manifest: allowed to reach the server on localhost:3055')
const skill = readFileSync(join(plugin, 'skills/fiquery/SKILL.md'), 'utf8')
ok(/^---\nname: fiquery\ndescription: .+\n---/.test(skill) && readFileSync(join(plugin, 'skills/fiquery/references/cheatsheet.md'), 'utf8').includes('$(kind, filters)'), 'skill: frontmatter, and the generated cheat sheet beside it')
ok(skill.includes('references/rulebook.md') && readFileSync(join(plugin, 'skills/fiquery/references/rulebook.md'), 'utf8').includes('## Hard rules'), 'skill: points at the generated rulebook beside it')

// Claude Code's side: start the server.
const client = new Client({ name: 'test', version: '0' })
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(plugin, 'server/fiquery-mcp.mjs')], env: { ...process.env, FIQUERY_PORT: PORT }, stderr: 'ignore' }))
const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }); return { ...r, text: r.content.find((c) => c.type === 'text')?.text || '' } }
const tools = (await client.listTools()).tools.map((t) => t.name).sort()
ok(JSON.stringify(tools) === '["fiquery_read","fiquery_run","fiquery_shot","fiquery_status"]', `the server offers four tools: ${tools.join(', ')}`)
const before = await call('fiquery_status')
ok(/"connected": false/.test(before.text) && /Import plugin from manifest/.test(before.text), 'before Figma connects: status says how to open the plugin')
const early = await call('fiquery_run', { script: "$('text')" })
ok(early.isError && /isn't open in Figma/.test(early.text), 'before Figma connects: a run fails with the same instructions')

// Figma's side: the built plugin code, and its panel's bridge.
let toCode
const socket = new WebSocket(`ws://localhost:${PORT}`)
Object.assign(figma, {
  showUI() {}, on() {},
  ui: { postMessage: (m) => socket.send(JSON.stringify(m)), set onmessage(fn) { toCode = fn } },
})
file.root.name = 'Shop'
figma.currentPage.selection = []
globalThis.__html__ = ''
new Function(readFileSync(join(plugin, 'figma-plugin/code.js'), 'utf8'))()
socket.onmessage = (event) => { const msg = JSON.parse(event.data); if (msg.id) toCode(msg) }
await new Promise((resolve) => { socket.onopen = resolve })
await wait(100)

const status = JSON.parse((await call('fiquery_status')).text)
ok(status.connected && status.file === 'Shop' && status.screens.some((s) => s.name === 'Product' && s.id === file.screen.id), 'connected: status has the file and its screens, with ids')
const outline = await call('fiquery_read', { what: 'outline', id: file.screen.id })
ok(outline.text.startsWith(`#${file.screen.id} frame "Product"`) && outline.text.includes(`#${file.buy.id} instance "Add to cart"`), 'fiquery_read outline: the screen, one line per layer')
const components = await call('fiquery_read', { what: 'components' })
ok(/set "Button".*State=Default\|Disabled/.test(components.text) && /component "Toast"/.test(components.text), 'fiquery_read components: names, variants and properties')
const bold = JSON.parse((await call('fiquery_run', { script: "$('text', { name: 'Price*' }).set({ fontWeight: 700 })", within: file.screen.id })).text)
ok(bold.ok && bold.changed.length === 2 && file.price1.fontName.style === 'Bold', 'fiquery_run: a change, in the file')
const sketch = JSON.parse((await call('fiquery_run', { script: "return $.screen('Checkout', '<text value=\"Pay\"/><Button State=\"Disabled\">Pay $120</Button>', { gap: 16 }).get(0)" })).text)
const made = file.page.children.find((n) => n.name === 'Checkout')
ok(sketch.ok && made && made.children[1].main.variantProperties.State === 'Disabled' && sketch.value === `#${made.id} frame "Checkout"`, 'fiquery_run: a new screen from the file\'s components')
const copy = JSON.parse((await call('fiquery_run', { script: `screen.find('#${file.buy.id}').props({ Label: 'Added ✓' })`, within: file.screen.id, copyOf: file.screen.id, copyName: 'Product / Added' })).text)
ok(copy.ok && copy.copy && file.page.children.some((n) => n.name === 'Product / Added') && file.buy.props['Label#1:2'].value === 'Add to cart', 'fiquery_run copyOf: the change on a copy, the original untouched')
const failed = await call('fiquery_run', { script: `$('#${file.buy.id}').props({ Lable: 'x' })`, within: file.screen.id })
ok(failed.isError && /no property \\"Lable\\"/.test(failed.text) && /It has: Style, State, Label/.test(failed.text) && /"rolledBack": true/.test(failed.text), 'a failing script: an error with its hint, rolled back')
const picture = await call('fiquery_shot', { id: file.screen.id, max: 512 })
ok(picture.content[0].type === 'image' && picture.content[0].mimeType === 'image/png' && picture.content[0].data === 'iVBORw0KGgo=', 'fiquery_shot: a PNG image')
const nothing = await call('fiquery_read', { what: 'outline' })
ok(nothing.isError && /select a layer/.test(nothing.text), 'no id and no selection: an error that says what to do')

// A second Claude Code session on the same port is told why it can't connect.
const second = new Client({ name: 'test-2', version: '0' })
await second.connect(new StdioClientTransport({ command: process.execPath, args: [join(plugin, 'server/fiquery-mcp.mjs')], env: { ...process.env, FIQUERY_PORT: PORT }, stderr: 'ignore' }))
await wait(300)
const secondStatus = await second.callTool({ name: 'fiquery_status', arguments: {} })
ok(/Another Claude Code session is using port/.test(secondStatus.content[0].text), 'a second session on the same port: told another session has it')
await second.close()

socket.close()
await wait(200)
ok(/"connected": false/.test((await call('fiquery_status')).text), 'Figma closes: the status says so')
await client.close()

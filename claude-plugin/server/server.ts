// The figuery MCP server: Claude Code's side of the bridge to Figma. It talks
// MCP over stdio to Claude Code, and listens on ws://localhost:3055 for the
// figuery plugin's panel in Figma. Each tool call becomes a request to the
// plugin, which runs it with figuery loaded and answers.
//
// Built into figuery-mcp.mjs (npm run build:claude-plugin), one file with its
// dependencies, so the Claude Code plugin needs no install step.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { WebSocketServer, type WebSocket } from 'ws'
import { z } from 'zod'

const PORT = Number(process.env.FIGUERY_PORT || 3055)
const TIMEOUT = 3 * 60 * 1000
const log = (...args: unknown[]) => console.error('[figuery]', ...args)

// ── The plugin connection ──

let plugin: WebSocket | null = null
let listening = false
let busy = false
let selection: Array<{ id: string; name: string; type: string }> = []
const pending = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>()
let nextId = 0

function listen(): void {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: PORT })
  wss.on('listening', () => { listening = true; busy = false; log(`waiting for the Figma plugin on ws://localhost:${PORT}`) })
  wss.on('error', (error: any) => {
    listening = false
    // Another Claude Code session has the port: try again later, in case it closes.
    if (error.code === 'EADDRINUSE') { busy = true; setTimeout(listen, 5000).unref() } else log('socket error', error.message)
  })
  wss.on('connection', (socket) => {
    if (plugin && plugin !== socket) plugin.close()
    plugin = socket
    log('Figma plugin connected')
    socket.on('message', (data) => {
      let msg: any
      try { msg = JSON.parse(String(data)) } catch { return }
      if (msg.type === 'selection') { selection = msg.result || []; return }
      const waiting = msg.id && pending.get(msg.id)
      if (!waiting) return
      pending.delete(msg.id)
      clearTimeout(waiting.timer)
      if (msg.ok) waiting.resolve(msg.result)
      else waiting.reject(Object.assign(new Error(msg.error), { hint: msg.hint }))
    })
    socket.on('close', () => {
      if (plugin === socket) plugin = null
      for (const [id, waiting] of pending) { clearTimeout(waiting.timer); waiting.reject(new Error('the Figma plugin closed')); pending.delete(id) }
      log('Figma plugin disconnected')
    })
  })
}

const NOT_CONNECTED = () => busy
  ? `Another Claude Code session is using port ${PORT} for figuery. Close it (or its figuery tools), and this session takes over within a few seconds.`
  : 'The figuery plugin isn\'t open in Figma. Ask the user to open the Figma desktop app, then Plugins → Development → figuery (first time: Plugins → Development → Import plugin from manifest…, and pick figma-plugin/manifest.json inside the figuery Claude Code plugin). It connects by itself within a few seconds.'

function request<T = any>(type: string, params: Record<string, unknown> = {}): Promise<T> {
  if (!plugin || plugin.readyState !== 1) return Promise.reject(new Error(NOT_CONNECTED()))
  const id = `c${++nextId}`
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Figma took too long to answer (3 minutes).')) }, TIMEOUT)
    pending.set(id, { resolve, reject, timer })
    plugin!.send(JSON.stringify({ id, type, params }))
  })
}

// ── Tools ──

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] })
const failure = (error: any) => ({ isError: true, content: [{ type: 'text' as const, text: `${error.message}${error.hint ? `\nHint: ${error.hint}` : ''}` }] })

const server = new McpServer({ name: 'figuery', version: '0.1.0' })

server.registerTool('figuery_status', {
  title: 'Figma connection',
  description: 'Whether the figuery plugin is open in Figma, and the open file, page, selection and top-level screens (with ids). Call this first. Load the figuery skill before writing scripts.',
  inputSchema: {},
  annotations: { readOnlyHint: true },
}, async () => {
  if (!plugin) return text({ connected: false, how: NOT_CONNECTED() })
  try { return text({ connected: true, ...(await request('status')) }) } catch (error) { return failure(error) }
})

server.registerTool('figuery_read', {
  title: 'Read the design',
  description: 'Reads the Figma file. outline: one line per layer (#id kind "name" size layout fill text "of Component" props), the ids to act on. lint: what looks wrong. components / variables / styles: what the file has to build with. id defaults to the selected layer.',
  inputSchema: {
    what: z.enum(['outline', 'lint', 'components', 'variables', 'styles']),
    id: z.string().optional().describe('A layer id like "12:34" (outline, lint). Defaults to the selection.'),
    depth: z.number().int().optional().describe('Outline depth (default 8).'),
    offset: z.number().int().optional().describe('Outline line to carry on from, when the last one was cut short.'),
    filter: z.string().optional().describe('components / variables: only names containing this.'),
  },
  annotations: { readOnlyHint: true },
}, async (params) => {
  try { return text(await request('read', params)) } catch (error) { return failure(error) }
})

server.registerTool('figuery_run', {
  title: 'Run a figuery script',
  description: 'Runs a figuery script (jQuery for Figma) in the open file, all or nothing: if it fails, everything it did is undone and the error comes back with a hint. The script gets `$` (searching inside `within`) and `screen` (`within` as a collection); no raw `figma` API. Returns what it made and changed, warnings (empty matches), lint, and the script\'s return value. Load the figuery skill for the language.',
  inputSchema: {
    script: z.string().describe('figuery calls, top to bottom. `return` a value to read it.'),
    within: z.string().optional().describe('The layer it works in (a screen id like "12:34"). Defaults to the selection, or the page.'),
    copyOf: z.string().optional().describe('Work on a copy of this layer, made beside it; the original\'s ids find the copy\'s layers.'),
    copyName: z.string().optional().describe('The copy\'s name, e.g. "Checkout / Paid".'),
  },
}, async (params) => {
  try {
    const result = await request('run', { ...params, useSelection: params.within ? undefined : true })
    return { ...text(result), isError: !result.ok }
  } catch (error) { return failure(error) }
})

server.registerTool('figuery_shot', {
  title: 'Picture of a layer',
  description: 'A PNG of a layer, to check how a change looks. id defaults to the selection.',
  inputSchema: {
    id: z.string().optional(),
    max: z.number().int().optional().describe('Longest side in px (default 1024).'),
  },
  annotations: { readOnlyHint: true },
}, async (params) => {
  try {
    const picture = await request<{ png: string; width: number; height: number }>('shot', params)
    return { content: [{ type: 'image' as const, data: picture.png, mimeType: 'image/png' }, { type: 'text' as const, text: `${picture.width}×${picture.height}` }] }
  } catch (error) { return failure(error) }
})

listen()
await server.connect(new StdioServerTransport())
log('ready')

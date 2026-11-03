// The figuery plugin for Figma: a playground (type a script, run it on the
// selection) and the bridge to Claude Code. The panel (ui.html) connects to
// the figuery MCP server on localhost and passes its requests here; they run
// with figuery loaded, and the answers go back the same way.
//
// Scripts get `$` (looking inside the given layer, the selected one, or the
// page) and `screen` (that layer as a collection). A failed script is undone
// and its error comes back with a hint.
import { figuery } from '../../src/figuery'
import { readLayer, runScript, shot } from '../../src/agent'

declare const figma: any
declare const __html__: string

figma.showUI(__html__, { width: 420, height: 560, themeColors: true })

const selected = () => (figma.currentPage.selection[0] ? figma.currentPage.selection[0].id : undefined)
const layer = (node: any) => ({ id: node.id, name: node.name, type: node.type })

/** What Claude Code (or the panel) can ask for. */
async function handle(type: string, params: any = {}): Promise<unknown> {
  if (type === 'status') {
    return {
      file: figma.root.name,
      page: layer(figma.currentPage),
      selection: figma.currentPage.selection.map(layer),
      screens: figma.currentPage.children.filter((n: any) => n.type === 'FRAME' || n.type === 'SECTION' || n.type === 'COMPONENT' || n.type === 'COMPONENT_SET').slice(0, 50).map(layer),
    }
  }
  if (type === 'run') {
    const within = params.within || (params.useSelection === false ? undefined : selected())
    const copyOf = params.copyOf === 'selection' ? within : params.copyOf
    return runScript({ script: params.script || '', within, copyOf, copyName: params.copyName })
  }
  if (type === 'read') {
    const $ = figuery()
    if (params.what === 'components') return $.components(params.filter)
    if (params.what === 'variables') return $.variables(params.filter)
    if (params.what === 'styles') return $.styles()
    const id = params.id || selected()
    if (!id) throw Object.assign(new Error('nothing to read'), { hint: 'Pass an id, or ask the user to select a layer in Figma.' })
    return readLayer({ what: params.what, id, depth: params.depth, offset: params.offset, max: params.max })
  }
  if (type === 'shot') {
    const id = params.id || selected()
    if (!id) throw Object.assign(new Error('nothing to show'), { hint: 'Pass an id, or ask the user to select a layer in Figma.' })
    return shot({ id, max: params.max })
  }
  throw new Error(`no request "${type}"`)
}

figma.ui.onmessage = async (message: { id?: string; type: string; params?: any }) => {
  try {
    const result = await handle(message.type, message.params)
    figma.ui.postMessage({ id: message.id, type: message.type, ok: true, result })
  } catch (error: any) {
    figma.ui.postMessage({ id: message.id, type: message.type, ok: false, error: String(error.message || error), hint: error.hint })
  }
}

// Keep Claude Code's view of the selection current.
figma.on('selectionchange', () => figma.ui.postMessage({ type: 'selection', result: figma.currentPage.selection.map(layer) }))

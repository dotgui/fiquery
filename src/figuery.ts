// figuery: jQuery for Figma (README.md). It runs in a plugin's main thread
// and needs nothing but the `figma` global:
//
//   const $ = figuery()
//   $('instance', { of: 'Button' }).props({ State: 'Disabled', Label: 'Pay' })
//   $('text', { text: '*Total*' }).set({ fontWeight: 700, color: '$color/primary' })
//   $('#12:34').duplicate('Checkout / Paid').find('#12:40').hide()
//
// The jQuery model, kept: $(kind, filters | '#id' | markup | layers) makes a
// collection; setters change every layer in it and return it for chaining;
// getters read the first layer; .end() steps back; $.fn.extend adds methods.
// Every method that selects takes the same (kind, filters).
//
// One difference, because much of Figma's API is async (fonts, components,
// variables): every call is queued and runs in the order it was made, so a
// script reads top to bottom as jQuery does. `await` a chain to wait for it,
// or a getter to get its value: `const label = await $('#1:2').text()`.
//
// Figma's traps are handled here, so the caller never meets them: fonts load
// before text changes, fill/hug are set after a layer is in its parent,
// resizing keeps sizing modes, paints are replaced (never mutated), variable
// paints are rebound, property names are readable (not "Label#12:0"), variant
// sets are laid out, and a failed script can be rolled back.

declare const figma: any

export class FigueryError extends Error {
  hint: string
  constructor(message: string, hint = '') {
    super(message)
    this.hint = hint
  }
}

const fail = (message: string, hint = ''): never => { throw new FigueryError(message, hint) }

// ── Colours, paints, effects ──

export interface RGBA { r: number; g: number; b: number; a: number }

const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#00ff00', blue: '#0000ff', gray: '#808080', grey: '#808080', transparent: '#00000000' }

/** '#rgb', '#rrggbb', '#rrggbbaa', 'rgb(…)', 'rgba(…)', a few names, or {r,g,b,a?} (0–1). */
export function parseColor(value: unknown): RGBA | null {
  if (value && typeof value === 'object' && 'r' in (value as any)) {
    const c = value as any
    return { r: c.r, g: c.g, b: c.b, a: c.a ?? 1 }
  }
  if (typeof value !== 'string') return null
  let s = value.trim().toLowerCase()
  if (NAMED[s]) s = NAMED[s]
  const short = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])?$/)
  if (short) s = `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}${short[4] ? short[4] + short[4] : ''}`
  const long = s.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/)
  if (long) return { r: parseInt(long[1], 16) / 255, g: parseInt(long[2], 16) / 255, b: parseInt(long[3], 16) / 255, a: long[4] ? parseInt(long[4], 16) / 255 : 1 }
  const fn = s.match(/^rgba?\(([^)]*)\)$/)
  if (fn) {
    const n = fn[1].split(/[\s,/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? parseFloat(x) / 100 : parseFloat(x)))
    if (n.length >= 3) return { r: n[0] / 255, g: n[1] / 255, b: n[2] / 255, a: n[3] ?? 1 }
  }
  return null
}

export function hex(c: { r: number; g: number; b: number }, opacity?: number): string {
  const h = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0')
  return `#${h(c.r)}${h(c.g)}${h(c.b)}${opacity !== undefined && opacity < 1 ? h(opacity) : ''}`
}

function solid(c: RGBA): any {
  return { type: 'SOLID', color: { r: c.r, g: c.g, b: c.b }, opacity: c.a }
}

/** 'linear-gradient(180deg, #fff, #000 80%)' (or radial-gradient) as a Figma paint. */
function gradient(value: string): any | null {
  const m = value.trim().match(/^(linear|radial)-gradient\((.*)\)$/i)
  if (!m) return null
  const args = splitTop(m[2], ',').map((s) => s.trim())
  let angle = 180
  if (/deg$/.test(args[0])) angle = parseFloat(args.shift()!)
  else if (/^to /.test(args[0])) angle = ({ 'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270 } as Record<string, number>)[args.shift()!] ?? 180
  const stops = args.map((arg, i) => {
    const pos = arg.match(/\s([\d.]+)%$/)
    const color = parseColor(pos ? arg.slice(0, pos.index) : arg) || { r: 0, g: 0, b: 0, a: 1 }
    return { color: { r: color.r, g: color.g, b: color.b, a: color.a }, position: pos ? parseFloat(pos[1]) / 100 : i / Math.max(1, args.length - 1) }
  })
  // CSS 90deg runs left→right, Figma's identity transform; other angles rotate about the centre.
  const r = ((angle - 90) * Math.PI) / 180
  const cos = Math.cos(r)
  const sin = Math.sin(r)
  const transform = [[cos, sin, 0.5 - 0.5 * cos - 0.5 * sin], [-sin, cos, 0.5 + 0.5 * sin - 0.5 * cos]]
  return { type: m[1].toLowerCase() === 'linear' ? 'GRADIENT_LINEAR' : 'GRADIENT_RADIAL', gradientStops: stops, gradientTransform: m[1].toLowerCase() === 'linear' ? transform : [[1, 0, 0], [0, 1, 0]] }
}

/** '0 4 12 rgba(0,0,0,.2)', 'inset 0 1 0 #fff', several by commas: drop and inner shadows. */
function shadows(value: string): any[] {
  return splitTop(value, ',').map((one) => {
    const parts = splitTop(one.trim(), ' ').filter(Boolean)
    const inset = parts[0] === 'inset'
    if (inset) parts.shift()
    const nums = parts.filter((p) => /^-?[\d.]+(px)?$/.test(p)).map((p) => parseFloat(p))
    const color = parseColor(parts.find((p) => !/^-?[\d.]+(px)?$/.test(p)) || 'rgba(0,0,0,0.25)')!
    return { type: inset ? 'INNER_SHADOW' : 'DROP_SHADOW', color: { r: color.r, g: color.g, b: color.b, a: color.a }, offset: { x: nums[0] || 0, y: nums[1] || 0 }, radius: nums[2] || 0, spread: nums[3] || 0, visible: true, blendMode: 'NORMAL', showShadowBehindNode: false }
  })
}

/** Splits at `sep` outside brackets, parentheses and quotes. */
function splitTop(text: string, sep: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) { if (ch === quote) quote = ''; continue }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (depth === 0 && (sep === ' ' ? /\s/.test(ch) : ch === sep)) {
      out.push(text.slice(start, i))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return sep === ' ' ? out.filter((s) => s.trim()) : out
}

// ── Describing layers (one line each, for agents) ──

const variableNames = new Map<string, string>()

export async function variableName(id: string): Promise<string> {
  if (variableNames.has(id)) return variableNames.get(id)!
  let name = id
  try {
    const variable = await figma.variables.getVariableByIdAsync(id)
    if (variable) name = variable.name
  } catch (error) {
    // Its id, then.
  }
  variableNames.set(id, name)
  return name
}

export async function paintsText(paints: any): Promise<string> {
  if (!Array.isArray(paints)) return paints === figma.mixed ? 'mixed' : ''
  const parts: string[] = []
  for (const paint of paints) {
    if (paint.visible === false) continue
    const bound = paint.boundVariables && paint.boundVariables.color
    if (bound && bound.id) parts.push(`$${await variableName(bound.id)}`)
    else if (paint.type === 'SOLID') parts.push(hex(paint.color, paint.opacity))
    else parts.push(paint.type.toLowerCase().replace('gradient_', 'gradient-'))
  }
  return parts.join(',')
}

export async function styleName(id: unknown): Promise<string> {
  if (typeof id !== 'string' || !id) return ''
  try {
    const style = await figma.getStyleByIdAsync(id)
    return style ? style.name : ''
  } catch (error) {
    return ''
  }
}

function layoutText(node: any): string {
  if (!('layoutMode' in node) || node.layoutMode === 'NONE' || node.type === 'INSTANCE') return ''
  const pad = [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft]
  const p = pad.every((v) => v === pad[0]) ? `${pad[0]}` : pad[0] === pad[2] && pad[1] === pad[3] ? `${pad[0]},${pad[1]}` : pad.join(',')
  const align = `${String(node.primaryAxisAlignItems).toLowerCase()}/${String(node.counterAxisAlignItems).toLowerCase()}`
  return `[${node.layoutMode === 'HORIZONTAL' ? 'H' : node.layoutMode === 'GRID' ? 'G' : 'V'} gap${Math.round(node.itemSpacing)} p${p} a:${align}${node.layoutWrap === 'WRAP' ? ' wrap' : ''}]`
}

function sizingText(node: any): string {
  if (!node.parent || !('layoutMode' in node.parent) || node.parent.layoutMode === 'NONE') return ''
  if (!('layoutSizingHorizontal' in node)) return ''
  const s = (v: string) => (v === 'FILL' ? 'fill' : v === 'HUG' ? 'hug' : 'fixed')
  return `${s(node.layoutSizingHorizontal)}/${s(node.layoutSizingVertical)}`
}

/** One layer as one line: #id kind "name" W×H @x,y [layout] sizing fill stroke radius text style component props. */
/** The box around layers, in their parent's coordinates. */
function boxOf(nodes: any[]): { x: number; y: number; width: number; height: number } {
  const left = Math.min(...nodes.map((n) => n.x))
  const top = Math.min(...nodes.map((n) => n.y))
  const right = Math.max(...nodes.map((n) => n.x + n.width))
  const bottom = Math.max(...nodes.map((n) => n.y + n.height))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** Placed by its parent's auto layout (x and y are the layout's to set). */
function inAutoLayout(n: any): boolean {
  return Boolean(n.parent && n.parent.layoutMode && n.parent.layoutMode !== 'NONE' && n.layoutPositioning !== 'ABSOLUTE')
}

/** A layer that is a slot or holds one, however deep. */
function hasSlot(node: any): boolean {
  if (node.type === 'SLOT') return true
  return childrenOf(node).some(hasSlot)
}

export async function describe(node: any): Promise<string> {
  const parts = [`#${node.id}`, KINDS[node.type] || node.type.toLowerCase(), `"${node.name}"`]
  if ('width' in node) parts.push(`${Math.round(node.width)}×${Math.round(node.height)}`)
  if (node.parent && node.parent.type !== 'PAGE' && (!('layoutMode' in node.parent) || node.parent.layoutMode === 'NONE' || node.layoutPositioning === 'ABSOLUTE')) parts.push(`@${Math.round(node.x)},${Math.round(node.y)}`)
  const layout = layoutText(node)
  if (layout) parts.push(layout)
  const size = sizingText(node)
  if (size) parts.push(size)
  if (node.visible === false) parts.push('hidden')
  if ('fillStyleId' in node && typeof node.fillStyleId === 'string' && node.fillStyleId) parts.push(`fill:"${await styleName(node.fillStyleId)}"`)
  else if ('fills' in node && node.type !== 'INSTANCE') {
    const fill = await paintsText(node.fills)
    if (fill) parts.push(`fill:${fill}`)
  }
  if ('strokes' in node && Array.isArray(node.strokes) && node.strokes.length && node.type !== 'INSTANCE') parts.push(`stroke:${await paintsText(node.strokes)}/${typeof node.strokeWeight === 'number' ? node.strokeWeight : 'mixed'}`)
  if ('cornerRadius' in node && node.cornerRadius && node.type !== 'INSTANCE') parts.push(`r${node.cornerRadius === figma.mixed ? 'mixed' : Math.round(node.cornerRadius)}`)
  if (node.opacity !== undefined && node.opacity < 1) parts.push(`o${Math.round(node.opacity * 100)}%`)
  if (node.type === 'TEXT') {
    const text = node.characters.length > 60 ? `${node.characters.slice(0, 59)}…` : node.characters
    parts.push(JSON.stringify(text))
    const style = await styleName(node.textStyleId)
    if (style) parts.push(`style:"${style}"`)
    else if (node.fontName !== figma.mixed && node.fontSize !== figma.mixed) parts.push(`${node.fontName.family} ${node.fontName.style} ${node.fontSize}`)
  }
  if (node.type === 'INSTANCE') {
    let main: any = null
    try { main = await node.getMainComponentAsync() } catch (error) { main = null }
    if (main) parts.push(`of ${main.parent && main.parent.type === 'COMPONENT_SET' ? `${main.parent.name} {${main.name}}` : main.name}`)
    const props = propsOf(node)
    const values = Object.keys(props).filter((key) => props[key].type !== 'VARIANT').map((key) => `${readable(key)}=${JSON.stringify(props[key].value)}`)
    if (values.length) parts.push(values.join(' '))
  }
  return parts.join(' ')
}

/** Lines, cut at a size (characters), with where to carry on. */
function budgeted(lines: string[], offset: number, budget: number): string {
  let size = 0
  const out: string[] = []
  for (let i = offset; i < lines.length; i++) {
    if (size + lines[i].length > budget && out.length) {
      out.push(`… ${lines.length - i} more (offset ${i})`)
      break
    }
    out.push(lines[i])
    size += lines[i].length + 1
  }
  return out.join('\n') || '(nothing)'
}

/** Whether a layer reaches outside a parent that clips it (text and components cut off are mistakes; a cropped picture usually isn't). */
function parentClips(n: any): boolean {
  const parent = n.parent
  if ((n.type !== 'TEXT' && n.type !== 'INSTANCE') || !parent || !parent.clipsContent || !n.absoluteBoundingBox || !parent.absoluteBoundingBox || n.visible === false) return false
  const a = n.absoluteBoundingBox
  const b = parent.absoluteBoundingBox
  return a.x < b.x - 1 || a.y < b.y - 1 || a.x + a.width > b.x + b.width + 1 || a.y + a.height > b.y + b.height + 1
}

// ── Design-system lint: what doesn't use the file's system, and what's hard to read or tap ──

const DEFAULT_NAME = /^(Frame|Group|Rectangle|Ellipse|Vector|Line|Polygon|Star|Section|Auto layout) \d+$/
const TAPPABLE = /button|toggle|switch|checkbox|radio|tab\b|chip|link|icon[ -]?btn/i

/**
 * After a layer is hidden inside a component's instance (a message's buttons, a second line), the
 * columns around it, up to the instance, hug what's left rather than keep the height they had:
 * no gap where it was. Only vertical auto layout with a fixed height, where its parent lets it hug.
 */
async function fitAround(scope: any, node: any, owners: () => Promise<any[]>): Promise<void> {
  const hug = (n: any) => {
    try { if (n.layoutMode === 'VERTICAL' && n.layoutSizingVertical === 'FIXED') scope.set(n, 'layoutSizingVertical', 'HUG') } catch (error) { /* a layer that can't hug (its parent has no auto layout) */ }
  }
  try {
    let instance: any = null
    for (let n = node.parent; n && n.type !== 'PAGE'; n = n.parent) if (n.type === 'INSTANCE') { instance = n; break }
    if (!instance) return
    for (let n = node.parent; n; n = n.parent) {
      hug(n)
      if (n === instance) break
    }
  } catch (error) {
    // Inside a component placed in another's slot Figma can't walk up from a layer: the way down from
    // the component it was found in (its typed search can read those layers), each step's parent by its children.
    for (const owner of await owners()) {
      try {
        const frames = owner.findAllWithCriteria({ types: ['FRAME', 'INSTANCE'] })
        const chain: any[] = []
        let child = node
        for (let step = 0; step < 30; step++) {
          const parent = frames.find((f: any) => { try { return f.children.some((c: any) => c.id === child.id) } catch (e) { return false } })
          if (!parent) break
          chain.push(parent)
          child = parent
        }
        const direct = (() => { try { return owner.children.some((c: any) => c.id === child.id) } catch (e) { return false } })()
        if (!chain.length && !direct) continue
        for (const n of [...chain, owner]) hug(n)
        return
      } catch (e) { /* the next one */ }
    }
  }
}

/**
 * A layer's parent, or a failure that says what to do instead: inside a component placed in
 * another's slot, Figma can't reach a layer's parent (it can't even read it), though searching
 * down from the component still works.
 */
function parentOf(node: any): any {
  let parent: any
  try {
    parent = node.parent
    if (parent) void parent.type
  } catch (error) {
    return fail("Figma can't reach this layer's parent here (a component inside another's slot)", "Find the group from the component instead, by its name: $('instance', { of: 'Flag' }).find('frame', { name: 'Frame 5' }).hide().")
  }
  return parent
}

/** Whether a layer is inside an instance (its look is the component's, not the screen's) or a hidden parent (nobody sees it). */
function inInstance(n: any): boolean {
  for (let p = n.parent; p; p = p.parent) if (p.type === 'INSTANCE' || p.visible === false) return true
  return false
}

/** The screen a layer is on: the frame right under its page or section. */
function screenOf(n: any): any {
  let node = n
  while (node.parent && node.parent.type !== 'PAGE' && node.parent.type !== 'SECTION' && node.parent.type !== 'DOCUMENT') node = node.parent
  return node
}

/** What a screen's own layers use of the system: bound colours, text styles. Unbound colours only count as a slip where the rest are bound. */
function systemUse(screen: any): { colours: boolean; textStyles: boolean } {
  const bound = (paints: any) => Array.isArray(paints) && paints.some((p: any) => p.boundVariables && p.boundVariables.color)
  const all = [screen, ...findAllIn(screen)].slice(0, 2000)
  return {
    colours: all.some((n: any) => (typeof n.fillStyleId === 'string' && n.fillStyleId) || bound(n.fills) || bound(n.strokes)),
    textStyles: all.some((n: any) => n.type === 'TEXT' && typeof n.textStyleId === 'string' && n.textStyleId),
  }
}

/** A solid paint's colour that isn't a style or a variable, as hex. */
function looseColour(paints: any, styleId: unknown): string {
  if (!Array.isArray(paints) || (typeof styleId === 'string' && styleId)) return ''
  const loose = paints.find((p: any) => p.type === 'SOLID' && p.visible !== false && !(p.boundVariables && p.boundVariables.color))
  return loose ? hex(loose.color, loose.opacity) : ''
}

const luminance = (c: { r: number; g: number; b: number }) => {
  const ch = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b)
}

/** The solid colour behind a layer: the nearest parent with an opaque solid fill. */
function backdrop(n: any): { r: number; g: number; b: number } | null {
  for (let p = n.parent; p && p.type !== 'PAGE'; p = p.parent) {
    const fills = Array.isArray(p.fills) ? p.fills.filter((f: any) => f.visible !== false) : []
    if (fills.some((f: any) => f.type !== 'SOLID')) return null
    const solid = fills.reverse().find((f: any) => (f.opacity ?? 1) >= 0.99)
    if (solid) return solid.color
  }
  return null
}

/** A text's contrast with what's behind it, when both are plain colours. */
function contrast(n: any): number | null {
  if (!Array.isArray(n.fills) || n.fills.length !== 1 || n.fills[0].type !== 'SOLID' || (n.fills[0].opacity ?? 1) < 0.99 || n.opacity < 0.99) return null
  const back = backdrop(n)
  if (!back) return null
  const [a, b] = [luminance(n.fills[0].color), luminance(back)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** What a layer does outside the file's system, or that's hard to read or tap, one line each. */
function systemLint(n: any, use: { colours: boolean; textStyles: boolean }): string[] {
  const out: string[] = []
  if (n.visible === false || n.type === 'INSTANCE' || inInstance(n)) {
    return out
  }
  if (use.colours) {
    const fill = looseColour(n.fills, n.fillStyleId)
    if (fill && n.type !== 'SECTION') out.push(`#${n.id} "${n.name}" fill ${fill} isn't one of the system's colours (a variable or style)`)
    const stroke = looseColour(n.strokes, n.strokeStyleId)
    if (stroke) out.push(`#${n.id} "${n.name}" stroke ${stroke} isn't one of the system's colours`)
  }
  if (n.type === 'TEXT') {
    if (use.textStyles && n.textStyleId === '') out.push(`#${n.id} "${n.name}" has no text style`)
  }
  if ((n.type === 'FRAME' || n.type === 'GROUP') && DEFAULT_NAME.test(n.name)) out.push(`#${n.id} "${n.name}" has Figma's default name: name it for what it is`)
  if (n.type === 'FRAME' && n.detachedInfo) out.push(`#${n.id} "${n.name}" is a detached component: use an instance`)
  return out
}

/**
 * What looks wrong in layers and inside them, one line each (at most 20).
 * Layout and reading first (sizes, empty or clipped text, parts cut off, fill inside
 * hug, low contrast, small tap targets), then, unless `system: false`, what's off the
 * file's system: loose colours and text without a style (where the screen uses them
 * elsewhere), default names, detached components (at most 8 of these).
 */
export function lintNodes(nodes: any[], options: { system?: boolean } = {}): string[] {
  const out: string[] = []
  const system: string[] = []
  const uses = new Map<any, { colours: boolean; textStyles: boolean }>()
  const useFor = (n: any) => {
    const screen = screenOf(n)
    if (!uses.has(screen)) uses.set(screen, systemUse(screen))
    return uses.get(screen)!
  }
  for (const node of nodes) {
    if (!node || node.removed) continue
    const all = [node, ...findAllIn(node)]
    for (const n of all.slice(0, 400)) {
      if (options.system !== false && system.length < 8) {
        try { system.push(...systemLint(n, useFor(n))) } catch (error) { /* a layer that can't be read this way */ }
      }
      // A layer Figma has lost (a stale sublayer of an instance in a slot) throws when read: skipped.
      try { lintOne(n, out) } catch (error) { /* gone */ }
      if (out.length >= 20) return out
    }
  }
  return [...out, ...system.slice(0, Math.min(8, 20 - out.length))]
}

function lintOne(n: any, out: string[]): void {
  if ('width' in n && n.visible !== false && (n.width < 1 || n.height < 1) && n.type !== 'LINE') out.push(`#${n.id} "${n.name}" is ${Math.round(n.width)}×${Math.round(n.height)}`)
  if (n.type === 'TEXT' && !n.characters.trim()) out.push(`#${n.id} "${n.name}" has no text`)
  if (n.type === 'TEXT' && n.textAutoResize === 'NONE' && n.textTruncation !== 'ENDING' && typeof n.fontSize === 'number' && n.characters.length * n.fontSize * 0.5 > n.width * Math.max(1, Math.floor(n.height / (n.fontSize * 1.2)))) out.push(`#${n.id} "${n.name}" may be clipped (fixed box, more text than fits)`)
  if (parentClips(n)) out.push(`#${n.id} "${n.name}" sticks out of a clipping parent`)
  // Hard to read or to tap: how the screen works, whatever its system (WCAG 2.2: 4.5:1, 3:1 large; 24×24 targets).
  if (n.type === 'TEXT' && n.visible !== false && !inInstance(n)) {
    const ratio = contrast(n)
    const large = typeof n.fontSize === 'number' && (n.fontSize >= 24 || (n.fontSize >= 18.66 && n.fontName && n.fontName !== figma.mixed && /bold|black|heavy|semi/i.test(n.fontName.style)))
    if (ratio !== null && ratio < (large ? 3 : 4.5)) out.push(`#${n.id} "${n.name}" is hard to read: contrast ${ratio.toFixed(1)}:1 with what's behind it (${large ? 3 : 4.5}:1 at least)`)
  }
  if (n.type === 'INSTANCE' && n.visible !== false && TAPPABLE.test(n.name) && (n.width < 24 || n.height < 24)) out.push(`#${n.id} "${n.name}" is ${Math.round(n.width)}×${Math.round(n.height)}, small to tap (24×24 at least)`)
  const parent = n.parent
  if (parent && 'layoutMode' in parent && parent.layoutMode !== 'NONE' && 'layoutSizingHorizontal' in n) {
    const horizontal = parent.layoutMode === 'HORIZONTAL'
    const parentHugsW = horizontal ? parent.primaryAxisSizingMode === 'AUTO' : parent.counterAxisSizingMode === 'AUTO'
    if (n.layoutSizingHorizontal === 'FILL' && parentHugsW && parent.layoutSizingHorizontal === 'HUG') out.push(`#${n.id} "${n.name}" fills a parent that hugs it`)
  }
}

// ── Finding: $(kind, filters), the same everywhere ──
//
//   $('instance', { of: 'Button', props: { State: 'Default' } })
//   $('text', { name: 'Price*', style: 'Body/16 Bold' })
//   $('component', { key: 'a1b2…' })        $('any', { fill: '#6c5ce7' })        $('#12:34')
//
// A kind narrows the search through Figma's own fast search by type; the
// filters then check each layer. Every filter means the same thing on every
// kind, and every method that selects (find, filter, not, is, children,
// closest, parents, siblings, next, prev…) takes the same (kind, filters).

/** Layer kinds, in Figma's words. 'any' is every layer; 'image' is any layer showing a picture. */
export const KIND_TYPES: Record<string, string[] | null> = {
  any: null, frame: ['FRAME'], group: ['GROUP'], section: ['SECTION'], text: ['TEXT'],
  instance: ['INSTANCE'], component: ['COMPONENT'], componentSet: ['COMPONENT_SET'],
  rectangle: ['RECTANGLE'], ellipse: ['ELLIPSE'], line: ['LINE'], vector: ['VECTOR'], polygon: ['POLYGON'], star: ['STAR'],
  boolean: ['BOOLEAN_OPERATION'], slice: ['SLICE'], image: null, page: ['PAGE'], slot: ['SLOT'],
}

/** Figma's node type → its kind (and how outlines name it). */
export const KINDS: Record<string, string> = Object.fromEntries(Object.entries(KIND_TYPES).filter(([, types]) => types && types.length === 1).map(([kind, types]) => [types![0], kind]))

const KIND_ALIAS: Record<string, string> = { set: 'componentSet', 'component-set': 'componentSet', componentset: 'componentSet', rect: 'rectangle', layer: 'any', '*': 'any', img: 'image', picture: 'image' }

function kindOf(kind: string): string {
  const k = KIND_ALIAS[kind] || KIND_ALIAS[kind.toLowerCase()] || kind
  if (!(k in KIND_TYPES)) fail(`no kind "${kind}"`, `Kinds: ${Object.keys(KIND_TYPES).join(', ')}.`)
  return k
}

/** A value to match: exact (case-insensitive for names and text), "Price*" with wildcards, a /regex/, or a list of any of these. */
export type Match = string | number | boolean | RegExp | Array<string | number | boolean | RegExp>

export interface Filters {
  /** The layer's name in the layers panel. */
  name?: Match
  /** The layer's id (a copy's layers also answer to their original's). */
  id?: Match
  /** A component's, set's or style's library key. */
  key?: Match
  /** Its text: a text layer's characters, or the text inside a layer. */
  text?: Match
  /** For instances: the component it's an instance of (name, set name, key or id). */
  of?: Match
  /** Component properties and variants, by readable name: { State: 'Disabled', Label: 'Pay*' }. */
  props?: Record<string, Match>
  /** Uses this text, colour, stroke, effect or grid style (by name). */
  style?: Match
  /** Painted with this colour ('#hex') or variable ('$color/primary'). */
  fill?: Match
  stroke?: Match
  /** Bound to this variable anywhere (fills, spacing, radius…). */
  variable?: Match
  visible?: boolean
  locked?: boolean
  /** Inside another instance (true) or not (false). */
  nested?: boolean
  /** An instance of a library component, or a component from a library. */
  remote?: boolean
  /** A frame that was an instance once (detached). */
  detached?: boolean
  /** A detached frame, from this component (name or key). */
  detachedFrom?: Match
  /** Contains a match: { has: ['instance', { of: 'Icon' }] } or { has: 'image' }. */
  has?: string | [string, Filters?]
  /** Where to look: 'selection', 'page', 'file', '#id', a layer, layers or a collection. */
  within?: unknown
  /** Anything else, as a test. */
  where?: (node: any) => boolean
  /** Any of Figma's own properties, by its name: { layoutMode: 'VERTICAL' }. */
  [property: string]: unknown
}

const FILTERS = new Set(['name', 'id', 'key', 'text', 'of', 'props', 'style', 'fill', 'stroke', 'variable', 'visible', 'locked', 'nested', 'remote', 'detached', 'detachedFrom', 'has', 'within', 'where'])
const LOOSE = new Set(['name', 'text', 'of', 'style', 'fill', 'stroke', 'variable', 'detachedFrom'])

function matchOne(value: unknown, want: string | number | boolean | RegExp, loose: boolean): boolean {
  if (value === undefined || value === null) return false
  if (want instanceof RegExp) return want.test(String(value))
  if (typeof want === 'boolean' || typeof want === 'number') return value === want || String(value) === String(want)
  // Names and text match ignoring case and the spaces around them ("  No thanks" is "No thanks").
  const text = loose ? String(value).trim().toLowerCase() : String(value)
  const w = loose ? want.trim().toLowerCase() : want
  if (!w.includes('*')) return text === w
  const re = new RegExp(`^${w.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's')
  return re.test(text)
}

/** Whether any of the values matches. */
function matchAny(values: unknown[], want: Match, loose: boolean): boolean {
  const wants = Array.isArray(want) ? want : [want]
  return values.some((value) => wants.some((w) => matchOne(value, w, loose)))
}

/**
 * A layer's original id, when it's in a copy (so `copy.find('any', { id: '12:40' })` finds the copy's),
 * by the copy's layer id: Figma hands out a new object for a layer on every search, so not by object.
 */
const ORIGIN = new Map<string, string>()
const ID = /^#?(I?\d+:\d+(?:;I?\d+:\d+)*)$/

/** Records each layer of `copy` as standing for the same layer of `original`. */
/** A layer's children, or none when Figma has lost them (a stale instance sublayer throws when read). */
export function childrenOf(node: any): any[] {
  try { return Array.isArray(node.children) || (node.children && typeof node.children.length === 'number') ? [...node.children] : [] } catch (error) { return [] }
}

/**
 * Every layer inside `node` that passes `test`: Figma's own search, or, when a broken
 * layer inside makes it throw, a walk that skips what can't be read.
 */
/**
 * A search test Figma can call safely: reading a layer it has lost inside an instance throws, and
 * Figma reports a throw inside its own findAll as a plugin error (the red banner) even when caught.
 */
function safeTest(test: (n: any) => boolean): (n: any) => boolean {
  return (n: any) => { try { return test(n) } catch (error) { return false } }
}

export function findAllIn(node: any, test: (n: any) => boolean = () => true): any[] {
  if (!node || typeof node.findAll !== 'function') return []
  test = safeTest(test)
  try { return node.findAll(test) } catch (error) { /* a layer Figma has lost: walk around it */ }
  const out: any[] = []
  const walk = (at: any) => {
    for (const child of childrenOf(at)) {
      try { if (test(child)) out.push(child) } catch (error) { continue }
      walk(child)
    }
  }
  walk(node)
  return out
}

/** The first layer inside `node` that passes `test`, past any layer Figma has lost. */
export function findOneIn(node: any, test: (n: any) => boolean): any {
  if (!node || typeof node.findOne !== 'function') return null
  try { return node.findOne(safeTest(test)) } catch (error) { return findAllIn(node, test)[0] || null }
}

export function pairCopy(original: any, copy: any): void {
  ORIGIN.set(copy.id, ORIGIN.get(original.id) || original.id)
  const a = childrenOf(original)
  const b = childrenOf(copy)
  for (let i = 0; i < a.length && i < b.length; i++) pairCopy(a[i], b[i])
}

function propsOf(node: any): Record<string, { type: string; value: unknown }> {
  try { return node.componentProperties || {} } catch (error) { return {} }
}

/** "Label#12:0" → "Label". */
const readable = (key: string) => key.replace(/#[^#]*$/, '')
export const slug = (s: string) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function syncMain(node: any): any {
  try { return node.mainComponent } catch (error) { return null }
}

function safe<T>(read: () => T): T | undefined {
  try { return read() } catch (error) { return undefined }
}

/** The colours and variables a paint list shows: '#rrggbb' (and with alpha) and '$name'. */
function paintValues(paints: any): string[] {
  if (!Array.isArray(paints)) return []
  const out: string[] = []
  for (const paint of paints) {
    if (paint.visible === false) continue
    const bound = paint.boundVariables && paint.boundVariables.color
    if (bound) { const v = safe(() => figma.variables.getVariableById(bound.id)); if (v) out.push(`$${v.name}`, v.name) }
    if (paint.type === 'SOLID') out.push(hex(paint.color), hex(paint.color, paint.opacity ?? 1))
  }
  return out
}

function styleNames(node: any): string[] {
  const out: string[] = []
  for (const field of ['textStyleId', 'fillStyleId', 'strokeStyleId', 'effectStyleId', 'gridStyleId']) {
    const id = node[field]
    if (typeof id === 'string' && id) { const style = safe(() => figma.getStyleById(id)); if (style) out.push(style.name) }
  }
  return out
}

function boundVariableNames(node: any): string[] {
  const ids: string[] = []
  const bound = node.boundVariables || {}
  for (const field of Object.keys(bound)) for (const item of Array.isArray(bound[field]) ? bound[field] : [bound[field]]) if (item && item.id) ids.push(item.id)
  for (const list of ['fills', 'strokes']) if (Array.isArray(node[list])) for (const p of node[list]) if (p.boundVariables && p.boundVariables.color) ids.push(p.boundVariables.color.id)
  return ids.map((id) => safe(() => figma.variables.getVariableById(id))).filter(Boolean).flatMap((v: any) => [v.name, `$${v.name}`])
}

function insideInstance(node: any): boolean {
  for (let p = node.parent; p; p = p.parent) if (p.type === 'INSTANCE') return true
  return false
}

/** A paint list as one value, for reading: '#rrggbb', '$variable', or the paint's kind. */
function syncPaint(paints: any): string {
  if (!Array.isArray(paints)) return ''
  const paint = paints.find((p: any) => p.visible !== false)
  if (!paint) return ''
  const bound = paint.boundVariables && paint.boundVariables.color
  if (bound) { const v = safe(() => figma.variables.getVariableById(bound.id)); return v ? `$${v.name}` : '$' }
  return paint.type === 'SOLID' ? hex(paint.color) : paint.type.toLowerCase()
}

const hasImage = (node: any) => Array.isArray(node.fills) && node.fills.some((p: any) => p.type === 'IMAGE' && p.visible !== false)

/** Whether a layer is of a kind and passes the filters (`within` is where the search starts; it isn't checked here). */
export function test(node: any, kind = 'any', filters: Filters = {}): boolean {
  const k = kindOf(kind)
  const types = KIND_TYPES[k]
  if (types && !types.includes(node.type)) return false
  if (k === 'image' && !hasImage(node)) return false
  for (const key of Object.keys(filters)) {
    const want = filters[key] as any
    if (want === undefined || key === 'within') continue
    const loose = LOOSE.has(key)
    switch (key) {
      case 'name': if (!matchAny([node.name], want, loose)) return false; break
      case 'id': if (!matchAny([node.id, ORIGIN.get(node.id)], want, false)) return false; break
      case 'key': if (!matchAny([safe(() => node.key)], want, false)) return false; break
      case 'text': if (!matchAny([textOf(node)], want, loose)) return false; break
      case 'of': {
        if (node.type !== 'INSTANCE') return false
        const main = syncMain(node)
        if (!main) return false
        const set = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : null
        if (!matchAny([main.name, main.id, safe(() => main.key), set && set.name, set && set.id, set && safe(() => set.key)], want, loose)) return false
        break
      }
      case 'props': {
        const values: Record<string, unknown> = {}
        if (node.type === 'INSTANCE') { const props = propsOf(node); for (const p of Object.keys(props)) values[readable(p)] = props[p].value }
        else if (node.variantProperties) Object.assign(values, node.variantProperties)
        for (const name of Object.keys(want)) {
          const found = Object.keys(values).find((p) => p === name || slug(p) === slug(name))
          if (!found || !matchAny([values[found]], want[name], true)) return false
        }
        break
      }
      case 'style': if (!matchAny(styleNames(node), want, loose)) return false; break
      case 'fill': if (!matchAny(paintValues(node.fills), want, loose)) return false; break
      case 'stroke': if (!matchAny(paintValues(node.strokes), want, loose)) return false; break
      case 'variable': if (!matchAny(boundVariableNames(node), want, loose)) return false; break
      case 'visible': if (node.visible !== want) return false; break
      case 'locked': if (!!node.locked !== want) return false; break
      case 'nested': if (insideInstance(node) !== want) return false; break
      case 'remote': {
        const main = node.type === 'INSTANCE' ? syncMain(node) : node
        if (!!(main && main.remote) !== want) return false
        break
      }
      case 'detached': if (!!node.detachedInfo !== want) return false; break
      case 'detachedFrom': {
        const info = node.detachedInfo
        if (!info) return false
        const from = info.type === 'local' ? safe(() => figma.getNodeById(info.componentId)) : null
        const set = from && from.parent && from.parent.type === 'COMPONENT_SET' ? from.parent : null
        if (!matchAny([info.componentKey, info.componentId, from && from.name, set && set.name], want, loose)) return false
        break
      }
      case 'has': {
        const [hk, hf] = Array.isArray(want) ? want : [want, {}]
        if (!findAllIn(node, (n: any) => test(n, hk, hf)).length) return false
        break
      }
      case 'where': if (!want(node)) return false; break
      default: {
        // One of Figma's own properties.
        if (!(key in node)) return false
        if (!matchAny([safe(() => node[key])], want, false)) return false
      }
    }
  }
  return true
}

/** Unknown filter names (not ours, and not a Figma property on any of these layers): a typo, said. */
function checkFilters(filters: Filters, nodes: any[]): void {
  for (const key of Object.keys(filters)) {
    if (FILTERS.has(key) || nodes.some((n) => key in n)) continue
    fail(`no filter "${key}"`, `Filters: ${[...FILTERS].join(', ')}, or a Figma property (layoutMode, opacity…).`)
  }
}

/**
 * Every kind of layer, for a search of any kind: Figma's typed search (findAllWithCriteria) gives
 * layers it can read where findAll may not (inside a component placed in another's slot, findAll's
 * layers throw on every read).
 */
const ALL_TYPES = ['FRAME', 'GROUP', 'SECTION', 'SLOT', 'TEXT', 'INSTANCE', 'COMPONENT', 'COMPONENT_SET', 'RECTANGLE', 'ELLIPSE', 'LINE', 'VECTOR', 'POLYGON', 'STAR', 'BOOLEAN_OPERATION', 'SLICE', 'STICKY', 'SHAPE_WITH_TEXT', 'CONNECTOR', 'TABLE', 'MEDIA', 'EMBED', 'LINK_UNFURL', 'WIDGET', 'STAMP', 'HIGHLIGHT', 'WASHI_TAPE', 'CODE_BLOCK']

function layersIn(root: any, types: string[] | null): any[] {
  let found: any[] | null = null
  if ('findAllWithCriteria' in root) {
    // Figma's fast search by type; a layer it has lost inside makes it throw, and then the walk that skips it.
    try { found = root.findAllWithCriteria({ types: types ?? ALL_TYPES }) } catch (error) { /* walked below */ }
  }
  found ??= types ? findAllIn(root, (n: any) => types.includes(n.type)) : findAllIn(root)
  // A slot's layers: Figma's search gives stand-ins for them, with other ids ("I<shell>;<slot>;…"),
  // not the layers the outline lists and scripts name. The slot's own children are the real ones.
  let slots: any[] = []
  try { slots = 'findAllWithCriteria' in root ? root.findAllWithCriteria({ types: ['SLOT'] }) : findAllIn(root, (n: any) => n.type === 'SLOT') } catch (error) { slots = [] }
  if (!slots.length) return found
  const standIn = (n: any) => slots.some((slot) => typeof n.id === 'string' && n.id.startsWith(`${slot.id};`))
  const out = found.filter((n) => !standIn(n))
  for (const slot of slots) {
    if (standIn(slot)) continue
    for (const child of childrenOf(slot)) {
      if (!types || types.includes(child.type)) out.push(child)
      out.push(...layersIn(child, types))
    }
  }
  return out
}

/** Layers of a kind in (and including) the roots, passing the filters, in document order. */
export function search(roots: any[], kind = 'any', filters: Filters = {}, self = true): any[] {
  const types = KIND_TYPES[kindOf(kind)]
  const out: any[] = []
  const seen = new Set<any>()
  for (const root of roots) {
    const inside = layersIn(root, types)
    const candidates = self && root.type !== 'DOCUMENT' ? [root, ...inside] : inside
    checkFilters(filters, candidates.slice(0, 200))
    for (const node of candidates) {
      // A layer Figma has lost (a stale instance sublayer) throws when read: it isn't a match.
      let match = false
      try { match = !seen.has(node) && test(node, kind, filters) } catch (error) { continue }
      if (match) { seen.add(node); out.push(node) }
    }
  }
  return out
}

function isVisible(node: any): boolean {
  for (let n = node; n && n.type !== 'PAGE'; n = n.parent) if (n.visible === false) return false
  return true
}

function textOf(node: any): string {
  if (node.type === 'TEXT') return node.characters
  return findAllIn(node, (n: any) => n.type === 'TEXT').map((n: any) => n.characters).join(' ')
}

function pageOf(node: any): any {
  let n = node
  while (n && n.type !== 'PAGE' && n.parent) n = n.parent
  return n
}

/** (kind, filters) from a method's arguments: (kind), (filters), (kind, filters), or nothing. */
/** Why an id found nothing, and what to do: ids change when a layer is rebuilt. */
const GONE_HINT = 'It isn\'t in the file any more, or not inside this layer. Read the outline again for its id, or find it by name.'

/** The layers an outline showed, by id: their names, to find one again if its id stops working. */
const SHOWN = new Map<string, string>()
function seen(node: any): void {
  try { if (SHOWN.size > 20000) SHOWN.clear(); SHOWN.set(node.id, node.name) } catch (error) { /* a lost layer */ }
}

/** Whether `node` is `root` or inside it, walking up as far as Figma can. */
function inside(node: any, root: any): boolean {
  try { for (let n = node; n; n = n.parent) if (n === root || n.id === root.id) return true } catch (error) { /* can't walk up */ }
  return false
}

/**
 * The layer an id names, inside `roots` (or anywhere, with none): found in them; else Figma's own
 * lookup (a slot's layers, which its search shows under other ids); else, when the id is gone, the
 * one layer there with the name the outline showed for it (said in the log). Null when none or
 * several: then the caller fails with what's there.
 */
async function resolveId(s: Scope, id: string, roots: any[]): Promise<any> {
  for (const root of roots) {
    if (root.id === id || ORIGIN.get(root.id) === id) return root
    const found = findOneIn(root, (n: any) => ORIGIN.get(n.id) === id || n.id === id)
    if (found) return found
  }
  let node: any = null
  try { node = await figma.getNodeByIdAsync(id) } catch (error) { node = null }
  if (node && alive(node) && !s.isRemoved(node) && (!roots.length || roots.some((root) => inside(node, root)))) return node
  const name = SHOWN.get(id)
  if (!name) return null
  const named = (roots.length ? roots : [figma.currentPage]).flatMap((root) => layersIn(root, null)).filter((n) => { try { return n.name === name && !s.isRemoved(n) } catch (error) { return false } })
  if (named.length !== 1) return null
  s.warnings.push(`#${id} wasn't there any more: used #${named[0].id} "${name}", the one layer with its name`)
  return named[0]
}

/** What's in `roots` to name in a failure: their top layers, a few. */
function layersHere(roots: any[]): string {
  const names = roots.flatMap((root) => childrenOf(root)).slice(0, 8).map((n: any) => { try { return `#${n.id} "${n.name}"` } catch (error) { return '' } }).filter(Boolean)
  return names.length ? ` Layers here: ${names.join(', ')}.` : ''
}

function spec(kind?: string | Filters, filters?: Filters): [string, Filters] {
  if (kind && typeof kind === 'object') return ['any', kind as Filters]
  // An id stands in for a kind: .find('#12:58') (in a copy, the original's ids find the copy's layers).
  if (typeof kind === 'string' && kind.trim().startsWith('#')) return ['any', { ...(filters || {}), id: kind.trim().slice(1) }]
  return [kind || 'any', filters || {}]
}

// ── Finding components, variables, styles, fonts ──

let allComponents: any[] | null = null

/** The names most like `wanted` (sharing its words, or holding it), best first: for a hint when nothing matched. */
function closest(names: string[], wanted: string, count = 5): string[] {
  const words = (text: string) => slug(text).split('-').filter(Boolean)
  const want = words(wanted)
  const scored = [...new Set(names)].map((name) => {
    const have = words(name)
    const shared = want.filter((w) => have.some((h) => h.startsWith(w) || w.startsWith(h))).length
    return { name, score: shared + (slug(name).includes(slug(wanted)) ? 1 : 0) }
  })
  return scored.filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, count).map((item) => item.name)
}

/** A component (or a set's variant) by name, key or id: the file's own, else imported by key. */
export async function componentFor(spec: unknown, variant?: Record<string, string>): Promise<any> {
  let found: any = null
  if (spec && typeof spec === 'object' && 'type' in (spec as any)) found = spec
  if (!found && (typeof spec !== 'string' || !spec)) fail('no component', 'Give a component name, key or id.')
  const s = String(spec)
  if (!found && ID.test(s.startsWith('#') ? s : `#${s}`)) {
    try { found = await figma.getNodeByIdAsync(s.replace(/^#/, '')) } catch (error) { found = null }
  }
  if (!found) {
    const top = (node: any) => !(node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET')
    const lookUp = () => {
      const all = allComponents!.filter((node: any) => !node.removed)
      return all.find((node: any) => { try { return node.key === s } catch (error) { return false } })
        || all.find((node: any) => node.name === s && top(node))
        || all.find((node: any) => node.name.toLowerCase() === s.toLowerCase() && top(node))
        || all.find((node: any) => slug(node.name) === slug(s) && top(node))
    }
    const known = Boolean(allComponents)
    if (!allComponents) await figma.loadAllPagesAsync()
    allComponents ??= figma.root.findAllWithCriteria({ types: ['COMPONENT_SET', 'COMPONENT'] })
    found = lookUp()
    // A component made since the list was read (this script's toComponent, say): read it again, once.
    if (!found && known) {
      allComponents = figma.root.findAllWithCriteria({ types: ['COMPONENT_SET', 'COMPONENT'] })
      found = lookUp()
    }
  }
  if (!found && /^[0-9a-f]{20,}$/i.test(s)) {
    try { found = await figma.importComponentByKeyAsync(s) } catch (error) {
      try { found = await figma.importComponentSetByKeyAsync(s) } catch (error2) { found = null }
    }
  }
  if (!found) {
    const near = closest((allComponents || []).filter((node: any) => !node.removed && !(node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET')).map((node: any) => node.name), s)
    fail(`no component "${s}"`, `${near.length ? `Close ones: ${near.join(', ')}. ` : ''}List them all with $.components() (names, keys and props).`)
  }
  if (found.type === 'COMPONENT_SET') return pickVariant(found, variant || {})
  if (found.type === 'COMPONENT' && variant && Object.keys(variant).length && found.parent && found.parent.type === 'COMPONENT_SET') {
    return pickVariant(found.parent, { ...(found.variantProperties || {}), ...variant })
  }
  return found
}

function pickVariant(set: any, want: Record<string, string>): any {
  const keys = Object.keys(want)
  if (!keys.length) return set.defaultVariant || set.children[0]
  const score = (child: any) => keys.filter((k) => {
    const props = child.variantProperties || {}
    const axis = Object.keys(props).find((a) => slug(a) === slug(k))
    return axis !== undefined && slug(String(props[axis])) === slug(String(want[k]))
  }).length
  const best = [...set.children].sort((a: any, b: any) => score(b) - score(a))[0]
  if (!best || score(best) < keys.length) {
    const axes = Object.keys(set.variantGroupProperties || {}).map((axis) => `${axis}=${set.variantGroupProperties[axis].values.join('|')}`)
    fail(`"${set.name}" has no variant ${keys.map((k) => `${k}=${want[k]}`).join(', ')}`, `Its variants: ${axes.join('; ')}.`)
  }
  return best
}

const variableCache = new Map<string, any>()

/** A variable by name ("color/primary", "$color/primary") or key: local first, then the libraries this file can use. */
export async function variableFor(spec: unknown): Promise<any> {
  if (spec && typeof spec === 'object' && 'resolvedType' in (spec as any)) return spec
  if (typeof spec !== 'string' || !spec) fail('no variable', 'Give a variable name, e.g. "color/primary".')
  const name = String(spec).replace(/^\$/, '').replace(/^var\((.*)\)$/, '$1')
  if (variableCache.has(name)) return variableCache.get(name)
  const local = await figma.variables.getLocalVariablesAsync()
  let found = local.find((v: any) => v.name === name || v.key === name) || local.find((v: any) => slug(v.name) === slug(name))
  if (!found && figma.teamLibrary) {
    try {
      for (const collection of await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync()) {
        const inLib = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(collection.key)
        const hit = inLib.find((v: any) => v.name === name) || inLib.find((v: any) => slug(v.name) === slug(name))
        if (hit) { found = await figma.variables.importVariableByKeyAsync(hit.key); break }
      }
    } catch (error) {
      // No library access: local only.
    }
  }
  if (!found) {
    try { found = await figma.variables.importVariableByKeyAsync(name) } catch (error) { found = null }
  }
  if (!found) fail(`no variable "${name}"`, `Some there are: ${local.slice(0, 12).map((v: any) => v.name).join(', ') || '(none local)'}.`)
  variableCache.set(name, found)
  return found
}

/** A style by name: text, paint, effect or grid. */
/**
 * Library styles the host knows by name (a team library's, which Figma can't list to a
 * plugin): name → key, imported when a script names one (setStyleKeys).
 */
let styleKeys: Record<string, string> = {}
export function setStyleKeys(keys: Record<string, string> | null | undefined): void {
  styleKeys = keys || {}
}

export async function styleFor(name: string, type: 'TEXT' | 'PAINT' | 'EFFECT' | 'GRID'): Promise<any> {
  const list = type === 'TEXT' ? await figma.getLocalTextStylesAsync() : type === 'PAINT' ? await figma.getLocalPaintStylesAsync() : type === 'EFFECT' ? await figma.getLocalEffectStylesAsync() : await figma.getLocalGridStylesAsync()
  const found = list.find((s: any) => s.name === name || s.key === name) || list.find((s: any) => slug(s.name) === slug(name))
  if (found) return found
  // A library's style: by the key the host gave for its name, or a key itself.
  const key = styleKeys[name] || Object.entries(styleKeys).find(([known]) => slug(known) === slug(name))?.[1] || (/^[0-9a-f]{30,}$/i.test(name) ? name : '')
  if (key) {
    try {
      const imported = await figma.importStyleByKeyAsync(key)
      if (imported && imported.type === type) return imported
    } catch (error) { /* not published, or not reachable */ }
  }
  return fail(`no ${type.toLowerCase()} style "${name}"`, `Some there are: ${list.slice(0, 10).map((s: any) => s.name).join(', ') || '(none)'}.`)
}

const loadedFonts = new Set<string>()

async function loadFont(font: any): Promise<void> {
  if (!font || font === figma.mixed) return
  const key = `${font.family}/${font.style}`
  if (loadedFonts.has(key)) return
  await figma.loadFontAsync(font)
  loadedFonts.add(key)
}

// A font Figma can't load (not installed, not one of Figma's own) would stop
// every change to its text. Its text is set in Inter at the same weight
// instead, and the run's report says so once per font.
const INTER_STYLES: Record<number, string> = { 100: 'Thin', 200: 'Extra Light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semi Bold', 700: 'Bold', 800: 'Extra Bold', 900: 'Black' }
const unloadable = new Set<string>()
const fontNotes: string[] = []

/** The font if Figma can load it, else Inter at its weight (loaded), noted for the report. */
async function fontOrFallback(font: any): Promise<any> {
  const key = `${font.family}/${font.style}`
  if (!unloadable.has(key)) {
    try {
      await loadFont(font)
      return font
    } catch (error) {
      unloadable.add(key)
      fontNotes.push(`Figma can't load the font "${font.family} ${font.style}" (not installed on this computer?): its text was set in Inter instead. Install the font to keep the design's type.`)
    }
  }
  const italic = /italic/i.test(font.style)
  const base = INTER_STYLES[Math.round(styleWeight(font.style) / 100) * 100] || 'Regular'
  const fallback = { family: 'Inter', style: italic ? (base === 'Regular' ? 'Italic' : `${base} Italic`) : base }
  try {
    await loadFont(fallback)
    return fallback
  } catch (error) {
    await loadFont({ family: 'Inter', style: 'Regular' })
    return { family: 'Inter', style: 'Regular' }
  }
}

/** What fonts were swapped since the last call, for a run's report. */
export function takeFontNotes(): string[] {
  return fontNotes.splice(0)
}

/** Every font a text layer (or the text inside a layer) uses, loaded; one Figma can't load is swapped for Inter. */
/** Whether a layer is still in the file: Figma throws on reading one it has replaced. */
function alive(node: any): boolean {
  try { return !node.removed } catch (error) { return false }
}

/**
 * A layer's place among its parent's children. A layer that isn't among them any more (rebuilt
 * since it was found) stops the script with what to do, rather than an insert at -1.
 */
function placeOf(node: any): number {
  const index = alive(node) && node.parent ? node.parent.children.indexOf(node) : -1
  if (index < 0) fail(`#${alive(node) ? node.id : '?'} isn't where it was found`, GONE_HINT)
  return index
}

export async function loadFontsIn(node: any): Promise<void> {
  const texts = node.type === 'TEXT' ? [node] : findAllIn(node, (n: any) => n.type === 'TEXT')
  for (const t of texts) {
    // A layer Figma has replaced since it was found (an instance rebuilt by a property change) has no font to load.
    if (!alive(t)) continue
    if (t.fontName !== figma.mixed) {
      const font = await fontOrFallback(t.fontName)
      if (font !== t.fontName) t.fontName = font
      continue
    }
    for (const segment of t.getStyledTextSegments(['fontName'])) {
      const font = await fontOrFallback(segment.fontName)
      if (font !== segment.fontName) t.setRangeFontName(segment.start, segment.end, font)
    }
  }
}

const WEIGHTS: Record<number, string[]> = {
  100: ['Thin', 'Hairline'], 200: ['ExtraLight', 'Extra Light', 'UltraLight'], 300: ['Light'], 400: ['Regular', 'Normal', 'Book', 'Roman'],
  500: ['Medium'], 600: ['SemiBold', 'Semi Bold', 'DemiBold', 'Demi Bold'], 700: ['Bold'], 800: ['ExtraBold', 'Extra Bold', 'UltraBold'], 900: ['Black', 'Heavy'],
}
let fontList: any[] | null = null

/** The style name a family uses for a weight (and italic), from the fonts available. */
async function fontStyleFor(family: string, weight: number | string, italic = false): Promise<string> {
  if (typeof weight === 'string' && !/^\d+$/.test(weight)) return weight
  if (!fontList) fontList = await figma.listAvailableFontsAsync()
  const styles = fontList!.filter((f: any) => f.fontName.family === family).map((f: any) => f.fontName.style)
  const w = Math.round(Number(weight) / 100) * 100
  const order = [w, w + 100, w - 100, w + 200, w - 200, 400]
  for (const want of order) {
    for (const name of WEIGHTS[want] || []) {
      const style = italic ? styles.find((s: string) => s === `${name} Italic` || s === `${name}Italic`) : styles.find((s: string) => s === name)
      if (style) return style
    }
  }
  return fail(`${family} has no weight ${weight}`, `Its styles: ${styles.join(', ') || '(not installed)'}.`)
}

// ── Building from markup (no importer): <frame>, <row>, <col>, <text>, <rect>, <ellipse>, <instance> ──

export interface MarkupNode { type: string; attrs: Record<string, string>; children: MarkupNode[]; text: string }

/** A small XML reader for markup in scripts (the plugin has no DOMParser). */
export function parseMarkup(markup: string): MarkupNode[] {
  const root: MarkupNode = { type: '#root', attrs: {}, children: [], text: '' }
  const stack = [root]
  const re = /<!--[\s\S]*?-->|<\/\s*([\w:-]+)\s*>|<([\w:-]+)((?:\s+[\w:.\-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>/]+))?)*)\s*(\/?)>|([^<]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(markup))) {
    if (m[0].startsWith('<!--')) continue
    if (m[1]) {
      if (stack.length > 1) stack.pop()
      continue
    }
    if (m[2]) {
      const attrs: Record<string, string> = {}
      for (const a of (m[3] || '').matchAll(/([\w:.\-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>/]+)))?/g)) {
        attrs[a[1]] = unescapeXml(a[2] ?? a[3] ?? a[4] ?? 'true')
      }
      const node: MarkupNode = { type: m[2], attrs, children: [], text: '' }
      stack[stack.length - 1].children.push(node)
      if (!m[4]) stack.push(node)
      continue
    }
    if (m[5] && m[5].trim()) stack[stack.length - 1].text += unescapeXml(m[5].trim())
  }
  return root.children
}

function unescapeXml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}

// ── Values a designer writes, as Figma wants them ──

const CSS_ALIAS: Record<string, string> = {
  background: 'fill', 'background-color': 'fill', bg: 'fill', fills: 'fill',
  'border-color': 'stroke', strokes: 'stroke', 'border-width': 'stroke-width', 'stroke-weight': 'stroke-width',
  'border-radius': 'radius', 'corner-radius': 'radius', cornerradius: 'radius', r: 'radius',
  w: 'width', h: 'height', 'item-spacing': 'gap', itemspacing: 'gap', p: 'padding',
  'flex-direction': 'direction', dir: 'direction', layout: 'direction', 'flex-wrap': 'wrap',
  'box-shadow': 'shadow', 'mix-blend-mode': 'blend', 'blend-mode': 'blend', 'z-index': 'index',
  fontsize: 'font-size', fontweight: 'font-weight', fontfamily: 'font-family', lineheight: 'line-height', letterspacing: 'letter-spacing',
  'text-transform': 'text-case', 'textalign': 'text-align', 'justify-content': 'justify', 'align-items': 'align-items',
  left: 'x', top: 'y', rotate: 'rotation',
  'layout-mode': 'direction', 'primary-axis-align-items': 'justify', 'counter-axis-align-items': 'align-items', 'layout-wrap': 'wrap',
  'layout-positioning': 'position', 'clips-content': 'overflow', 'counter-axis-spacing': 'row-gap', 'text-align-horizontal': 'text-align',
  'text-align-vertical': 'vertical-align', 'text-auto-resize': 'text-resize', 'text-style-id': 'text-style',
  'dash-pattern': 'dash', 'text-truncation': 'truncate',
}

const normalKey = (key: string) => {
  const kebab = key.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()
  return CSS_ALIAS[kebab] || CSS_ALIAS[key.toLowerCase()] || kebab
}

const px = (v: unknown) => (typeof v === 'number' ? v : parseFloat(String(v)))

/** "16", "8 16", "8 16 4", "8 16 4 2" → [top, right, bottom, left]. */
function boxValues(v: unknown): number[] {
  const nums = (Array.isArray(v) ? v : String(v).trim().split(/[\s,]+/)).map(px)
  if (nums.length === 1) return [nums[0], nums[0], nums[0], nums[0]]
  if (nums.length === 2) return [nums[0], nums[1], nums[0], nums[1]]
  if (nums.length === 3) return [nums[0], nums[1], nums[2], nums[1]]
  return nums.slice(0, 4)
}

const ALIGN: Record<string, string> = { start: 'MIN', top: 'MIN', left: 'MIN', 'flex-start': 'MIN', min: 'MIN', center: 'CENTER', middle: 'CENTER', end: 'MAX', bottom: 'MAX', right: 'MAX', 'flex-end': 'MAX', max: 'MAX', 'space-between': 'SPACE_BETWEEN', space_between: 'SPACE_BETWEEN', between: 'SPACE_BETWEEN', baseline: 'BASELINE' }

// ── The scope: one script's queue, its journal (for rollback) and what it made ──

export interface FigueryOptions {
  /** Where selectors look: a layer (a screen, say). The current page otherwise. */
  root?: any
  /** Record every change so `$.rollback()` can undo it (removals wait for `$.commit()`). */
  atomic?: boolean
  /** Builds markup into layers (the .gui importer plugs in here); null leaves it to the built-in builder. */
  builder?: (markup: string, at: { parent: any | null }) => Promise<any[] | null>
}

interface Frame { tail: Promise<unknown> }

class Scope {
  root: any
  atomic: boolean
  builder: FigueryOptions['builder']
  frames: Frame[] = [{ tail: Promise.resolve() }]
  pending: Promise<unknown>[] = []
  error: any = null
  undo: Array<() => void | Promise<void>> = []
  made = new Set<any>()
  changed = new Set<any>()
  removed: any[] = []
  log: string[] = []
  warnings: string[] = []

  constructor(options: FigueryOptions) {
    this.root = options.root || null
    this.atomic = !!options.atomic
    this.builder = options.builder
  }

  rootNode(): any {
    return this.root || figma.currentPage
  }

  /** Runs `job` after everything queued before it (in this frame). */
  enqueue<T>(job: () => Promise<T> | T): Promise<T> {
    const frame = this.frames[this.frames.length - 1]
    const run = async () => {
      if (this.error) throw this.error
      try {
        return await job()
      } catch (error) {
        if (!this.error) this.error = error
        throw error
      }
    }
    const p = frame.tail.then(run)
    frame.tail = p.then(() => undefined, () => undefined)
    p.catch(() => undefined)
    this.pending.push(p)
    return p
  }

  /** Calls a script's callback; what it queues runs (in order) before the callback counts as done. */
  async call(fn: Function, self: any, args: unknown[]): Promise<any> {
    const frame: Frame = { tail: Promise.resolve() }
    this.frames.push(frame)
    try {
      const result = await fn.apply(self, args)
      await frame.tail
      if (this.error) throw this.error
      return result
    } finally {
      this.frames.splice(this.frames.indexOf(frame), 1)
    }
  }

  /** Sets node[key], remembering the old value. */
  set(node: any, key: string, value: unknown): void {
    const old = node[key]
    node[key] = value
    if (this.atomic) this.undo.push(() => { try { node[key] = old } catch (error) { /* gone */ } })
    this.changed.add(node)
  }

  /** Records how to undo a change made some other way. */
  did(node: any, undo: () => void | Promise<void>): void {
    if (this.atomic) this.undo.push(undo)
    this.changed.add(node)
  }

  make(node: any): any {
    this.made.add(node)
    return node
  }

  remove(node: any): void {
    if (this.made.has(node)) {
      this.made.delete(node)
      node.remove()
      return
    }
    if (!this.atomic) { node.remove(); return }
    // Hidden until commit, so a rollback can bring it back.
    const visible = node.visible
    node.visible = false
    this.removed.push(node)
    this.undo.push(() => { node.visible = visible; this.removed.splice(this.removed.indexOf(node), 1) })
    this.changed.add(node)
  }

  isRemoved(node: any): boolean {
    return node.removed || this.removed.includes(node)
  }

  note(text: string): void {
    if (this.log.length < 200) this.log.push(text)
  }
}

// ── The collection ──

type Content = string | any | any[] | Figuery | ((i: number, node: any) => any)

const ids = (nodes: any[]) => nodes.map((n) => `#${n.id}`).join(' ')

export class Figuery {
  _scope: Scope
  _p: Promise<any[]>
  _prev: Figuery | null
  _label: string

  constructor(scope: Scope, promise: Promise<any[]>, prev: Figuery | null, label = '') {
    this._scope = scope
    this._p = promise
    this._prev = prev
    this._label = label
  }

  /** `await $(…)` gives the layers. */
  then<A, B>(resolve?: (nodes: any[]) => A, reject?: (error: any) => B): Promise<A | B> {
    return this._p.then(resolve, reject)
  }

  // Helpers for methods (and for $.fn plugins).

  /** A new collection from these layers (traversal). */
  pushStack(fn: (nodes: any[]) => any[] | Promise<any[]>, label = ''): Figuery {
    const s = this._scope
    return new Figuery(s, s.enqueue(async () => {
      const out = await fn(await this._p)
      return out.filter((n, i) => n && out.indexOf(n) === i && !s.isRemoved(n))
    }), this, label)
  }

  /** Does something to each layer and keeps the collection (setters). */
  each(fn: (this: any, i: number, node: any) => any): Figuery {
    const s = this._scope
    return new Figuery(s, s.enqueue(async () => {
      const nodes = await this._p
      for (let i = 0; i < nodes.length; i++) {
        if ((await s.call(fn, nodes[i], [i, nodes[i]])) === false) break
      }
      return nodes
    }), this._prev, this._label)
  }

  /** Internal setters: like each, without the callback frame. */
  _apply(op: string, fn: (node: any, i: number) => Promise<void> | void): Figuery {
    const s = this._scope
    return new Figuery(s, s.enqueue(async () => {
      const nodes = await this._p
      for (let i = 0; i < nodes.length; i++) await fn(nodes[i], i)
      if (nodes.length) s.note(`${op} ${ids(nodes.slice(0, 8))}${nodes.length > 8 ? ` +${nodes.length - 8}` : ''}`)
      return nodes
    }), this._prev, this._label)
  }

  /** Internal getters: a value from the layers. */
  _read<T>(fn: (nodes: any[]) => T | Promise<T>): Promise<T> {
    return this._scope.enqueue(async () => fn(await this._p))
  }

  /** A value for one layer: a function value is called with (index, old value), `this` the layer. */
  async _value(v: unknown, node: any, i: number, old?: () => unknown): Promise<any> {
    return typeof v === 'function' ? this._scope.call(v as Function, node, [i, old ? old() : undefined]) : v
  }

  /** Layers from content: a collection, a layer, layers, markup (built), or a function per target. */
  async _content(content: Content, parent: any | null, i: number, node: any): Promise<any[]> {
    if (typeof content === 'function' && !(content instanceof Figuery)) return this._content(await this._scope.call(content as Function, node, [i, node]), parent, i, node)
    return resolveInput(this._scope, content, undefined, parent)
  }

  // ── Collection ──

  get(index?: number): Promise<any> { return this._read((nodes) => (index === undefined ? nodes : nodes[index < 0 ? nodes.length + index : index])) }
  toArray(): Promise<any[]> { return this._read((nodes) => nodes.slice()) }
  count(): Promise<number> { return this._read((nodes) => nodes.length) }
  ids(): Promise<string[]> { return this._read((nodes) => nodes.map((n) => n.id)) }
  map<T>(fn: (this: any, i: number, node: any) => T): Promise<T[]> {
    return this._read(async (nodes) => { const out: T[] = []; for (let i = 0; i < nodes.length; i++) out.push(await this._scope.call(fn, nodes[i], [i, nodes[i]])); return out })
  }
  eq(i: number): Figuery { return this.pushStack((nodes) => [nodes[i < 0 ? nodes.length + i : i]]) }
  first(): Figuery { return this.eq(0) }
  last(): Figuery { return this.eq(-1) }
  slice(start: number, end?: number): Figuery { return this.pushStack((nodes) => nodes.slice(start, end)) }
  /** Keeps the layers that are of a kind and pass the filters (or a test function). */
  filter(kind: string | Filters | ((this: any, i: number, node: any) => any), filters?: Filters): Figuery {
    return this.pushStack(async (nodes) => {
      const out: any[] = []
      for (let i = 0; i < nodes.length; i++) if (await this._keeps(nodes[i], i, kind, filters)) out.push(nodes[i])
      return out
    })
  }
  /** Drops the layers that are of a kind and pass the filters (or a test function). */
  not(kind: string | Filters | ((this: any, i: number, node: any) => any), filters?: Filters): Figuery {
    return this.pushStack(async (nodes) => {
      const out: any[] = []
      for (let i = 0; i < nodes.length; i++) if (!(await this._keeps(nodes[i], i, kind, filters))) out.push(nodes[i])
      return out
    })
  }
  async _keeps(node: any, i: number, kind: string | Filters | Function, filters?: Filters): Promise<boolean> {
    if (typeof kind === 'function') return !!(await this._scope.call(kind, node, [i, node]))
    const [k, f] = spec(kind as string | Filters, filters)
    return test(node, k, f)
  }
  /** Keeps the layers with a match inside them. */
  has(kind: string | Filters, filters?: Filters): Figuery {
    const [k, f] = spec(kind, filters)
    return this.pushStack((nodes) => nodes.filter((n) => findAllIn(n, (m: any) => test(m, k, f)).length > 0))
  }
  is(kind: string | Filters, filters?: Filters): Promise<boolean> {
    const [k, f] = spec(kind, filters)
    return this._read((nodes) => nodes.some((n) => test(n, k, f)))
  }
  add(more: Content): Figuery { return this.pushStack(async (nodes) => [...nodes, ...(await resolveInput(this._scope, more))]) }
  end(): Figuery { return this._prev || new Figuery(this._scope, this._scope.enqueue(() => []), null) }
  addBack(): Figuery { const prev = this._prev; return this.pushStack(async (nodes) => [...(prev ? await prev._p : []), ...nodes]) }

  // ── Traversal: each takes (kind?, filters?) ──

  /** Layers inside these (not these themselves), of a kind and passing the filters. */
  find(kind?: string | Filters, filters?: Filters): Figuery {
    const [k, f] = spec(kind, filters)
    return this.pushStack(async (nodes) => {
      const out = search(nodes, k, f, false).filter((n) => !this._scope.isRemoved(n))
      // An id names one layer: Figma's own lookup, or its name, finds it when the search can't.
      if (!out.length && f.id && nodes.length) {
        const node = await resolveId(this._scope, String(f.id), nodes)
        const { id: _id, ...rest } = f
        if (node && node !== nodes[0] && test(node, k, rest)) out.push(node)
        // One that isn't there stops the script here, not at a later step on nothing.
        else fail(`no layer #${f.id} inside ${ids(nodes)}`, GONE_HINT + layersHere(nodes))
      }
      if (!out.length) this._scope.warnings.push(`.find(${describeSpec(k, f)}) matched nothing`)
      return out
    }, k)
  }
  children(kind?: string | Filters, filters?: Filters): Figuery { const [k, f] = spec(kind, filters); return this.pushStack((nodes) => nodes.flatMap((n) => (n.children || []).filter((c: any) => test(c, k, f)))) }
  parent(kind?: string | Filters, filters?: Filters): Figuery { const [k, f] = spec(kind, filters); return this.pushStack((nodes) => nodes.map(parentOf).filter((p) => p && p.type !== 'DOCUMENT' && test(p, k, f))) }
  parents(kind?: string | Filters, filters?: Filters): Figuery {
    const [k, f] = spec(kind, filters)
    return this.pushStack((nodes) => nodes.flatMap((n) => { const out: any[] = []; for (let p = n.parent; p && p.type !== 'DOCUMENT'; p = p.parent) if (test(p, k, f)) out.push(p); return out }))
  }
  /** The nearest of a kind: the layer itself, or the first parent up. */
  closest(kind: string | Filters, filters?: Filters): Figuery {
    const [k, f] = spec(kind, filters)
    return this.pushStack((nodes) => nodes.map((n) => { for (let p = n; p && p.type !== 'DOCUMENT'; p = parentOf(p)) if (test(p, k, f)) return p; return null }).filter(Boolean))
  }
  siblings(kind?: string | Filters, filters?: Filters): Figuery { const [k, f] = spec(kind, filters); return this.pushStack((nodes) => nodes.flatMap((n) => (n.parent ? n.parent.children : []).filter((c: any) => c !== n && test(c, k, f)))) }
  next(kind?: string | Filters, filters?: Filters): Figuery { const [k, f] = spec(kind, filters); return this.pushStack((nodes) => nodes.map((n) => n.parent && n.parent.children[n.parent.children.indexOf(n) + 1]).filter((n) => n && test(n, k, f))) }
  prev(kind?: string | Filters, filters?: Filters): Figuery { const [k, f] = spec(kind, filters); return this.pushStack((nodes) => nodes.map((n) => n.parent && n.parent.children[n.parent.children.indexOf(n) - 1]).filter((n) => n && test(n, k, f))) }
  nextAll(kind?: string | Filters, filters?: Filters): Figuery { const [k, f] = spec(kind, filters); return this.pushStack((nodes) => nodes.flatMap((n) => (n.parent ? n.parent.children.slice(n.parent.children.indexOf(n) + 1) : []).filter((c: any) => test(c, k, f)))) }
  prevAll(kind?: string | Filters, filters?: Filters): Figuery { const [k, f] = spec(kind, filters); return this.pushStack((nodes) => nodes.flatMap((n) => (n.parent ? n.parent.children.slice(0, n.parent.children.indexOf(n)).reverse() : []).filter((c: any) => test(c, k, f)))) }
  index(): Promise<number> { return this._read((nodes) => (nodes[0] && nodes[0].parent ? nodes[0].parent.children.indexOf(nodes[0]) : -1)) }
  /** The layers' names, each once. */
  names(): Promise<string[]> { return this._read((nodes) => [...new Set(nodes.map((n) => n.name))]) }
  page(): Figuery { return this.pushStack((nodes) => nodes.map(pageOf)) }

  // ── Reading, for agents ──

  /** One line per layer (and its insides, to `depth`): ids, kinds, sizes, layout, look, text, components and props. */
  outline(depth = 8, options: { max?: number; offset?: number } = {}): Promise<string> {
    return this._read(async (nodes) => {
      const lines: string[] = []
      // A placed component's own words that no text property drives ("Label", "$0" in a list row):
      // one line each under it, with the id a script sets them by. The rest of its insides are its component's.
      const words = async (node: any, d: number) => {
        if (d >= depth) return
        const texts = findAllIn(node, (n: any) => n.type === 'TEXT' && n.visible !== false && !(n.componentPropertyReferences && n.componentPropertyReferences.characters)).slice(0, 8)
        for (const text of texts) lines.push(`${'  '.repeat(d + 1)}${await describe(text)}`)
      }
      const walk = async (node: any, d: number) => {
        lines.push(`${'  '.repeat(d)}${await describe(node)}`)
        seen(node)
        if (d >= depth || !('children' in node)) return
        if (node.type === 'INSTANCE' && !hasSlot(node)) return words(node, d)
        // An instance's insides are its component's (its props say what's set), but for its
        // slots: what's in a slot is the designer's own, a screen's content in a shell.
        // A shell's own visible parts (its header, its bars) show too: an instance as one line (its props
        // are what's set), a frame with its insides (its words and icons are overrides); hidden ones don't.
        // A slot may sit deep inside the shell (its body, a scroll frame): the layers on the way to it show too.
        const shell = node.type === 'INSTANCE' && hasSlot(node)
        for (const child of childrenOf(node)) {
          if (node.type !== 'INSTANCE' || child.type === 'SLOT' || (shell && hasSlot(child))) await walk(child, d + 1)
          else if (shell && child.visible !== false) {
            await walk(child, d + 1)
          }
        }
      }
      for (const node of nodes) await walk(node, 0)
      return options.max ? budgeted(lines, options.offset ?? 0, options.max) : lines.join('\n')
    })
  }
  /** What looks wrong in these layers and inside them: zero sizes, empty or clipped text, parts cut off, fill inside hug; then what's off the file's system (lintNodes). */
  lint(options: { system?: boolean } = {}): Promise<string[]> { return this._read((nodes) => lintNodes(nodes, options)) }
  describe(): Promise<string[]> { return this._read(async (nodes) => Promise.all(nodes.map(describe))) }

  // ── Attributes: Figma's own properties, by name ──

  /** attr('opacity') reads; attr('opacity', .5) or attr({ name, opacity }) sets any node property. */
  attr(name: string | Record<string, unknown>, value?: unknown): any {
    if (typeof name === 'string' && value === undefined) return this._read((nodes) => (nodes[0] ? nodes[0][name] : undefined))
    const all = typeof name === 'string' ? { [name]: value } : name
    return this._apply('attr', async (node, i) => {
      for (const key of Object.keys(all)) {
        const v = await this._value(all[key], node, i, () => node[key])
        if (!(key in node)) fail(`a ${KINDS[node.type] || node.type} has no "${key}"`, 'Use .set() for designer names (fill, radius, padding…).')
        if (node.type === 'TEXT' && TEXT_FIELDS.has(key)) await loadFontsIn(node)
        try { this._scope.set(node, key, v) } catch (error: any) { fail(`can't set ${key} on #${node.id}: ${error.message || error}`, '') }
      }
    })
  }
  prop(name: string | Record<string, unknown>, value?: unknown): any { return this.attr(name, value) }
  removeAttr(name: string): Figuery { return this._apply('removeAttr', (node) => { if (name in node) this._scope.set(node, name, Array.isArray(node[name]) ? [] : null) }) }

  /** Plugin data on layers: data('key') reads, data('key', value) writes (values are JSON). */
  data(key: string | Record<string, unknown>, value?: unknown): any {
    if (typeof key === 'string' && value === undefined) return this._read((nodes) => { const raw = nodes[0] ? nodes[0].getPluginData(key) : ''; try { return raw ? JSON.parse(raw) : undefined } catch (error) { return raw } })
    const all = typeof key === 'string' ? { [key]: value } : key
    return this._apply('data', (node) => {
      for (const k of Object.keys(all)) {
        const old = node.getPluginData(k)
        node.setPluginData(k, all[k] === null ? '' : JSON.stringify(all[k]))
        this._scope.did(node, () => node.setPluginData(k, old))
      }
    })
  }
  removeData(key: string): Figuery { return this.data(key, null) }

  name(value?: string | ((i: number, old: string) => string)): any {
    if (value === undefined) return this._read((nodes) => (nodes[0] ? nodes[0].name : undefined))
    return this._apply('name', async (node, i) => this._scope.set(node, 'name', String(await this._value(value, node, i, () => node.name))))
  }

  // ── Text ──

  /**
   * text() reads (a text layer's characters, or the text inside a layer); text('…') writes: a text
   * layer's characters, an instance's first text property (else its first text layer), a frame's first text layer.
   */
  text(value?: unknown): any {
    if (value === undefined) return this._read((nodes) => nodes.map(textOf).join(''))
    return this._apply('text', async (node, i) => {
      const v = String(await this._value(value, node, i, () => textOf(node)))
      if (node.type === 'INSTANCE') {
        const props = propsOf(node)
        const key = Object.keys(props).find((k) => props[k].type === 'TEXT')
        if (key) return setProps(this._scope, node, { [key]: v })
      }
      const target = node.type === 'TEXT' ? node : findOneIn(node, (n: any) => n.type === 'TEXT')
      if (!target) fail(`#${node.id} has no text`, 'Select a text layer, or append one: .append(\'<text value="…"/>\').')
      await setText(this._scope, target, v)
    })
  }

  /** A part of a text layer, styled like the whole: .range(0, 5).css({ 'font-weight': 700, color: '#f00' }). */
  range(start: number, end?: number): TextRange { return new TextRange(this, start, end) }

  // ── Look and layout, in designers' words ──

  /**
   * set('fill') reads; set({ … }) changes every layer. Keys in designers' words or Figma's own names:
   * fill (also color, background), stroke, border ('1 solid #ddd'), strokeWidth, strokeAlign, opacity, radius (cornerRadius),
   * width / height (px, 'fill', 'hug'), minWidth…, x, y, rotation, direction ('horizontal' | 'vertical' | 'grid' | 'none'; layoutMode),
   * gap (itemSpacing), padding, justify, align ('top-left', 'center'…), wrap, position ('absolute'), overflow,
   * shadow ('0 4 12 rgba(0,0,0,.2)' or an effect style), blur, backgroundBlur, blend, visible,
   * fontFamily, fontWeight (700 → the family's Bold), fontStyle, fontSize, lineHeight ('150%', 24, 'auto'), letterSpacing,
   * textAlign, verticalAlign, textCase, textDecoration, textResize, paragraphSpacing, maxLines, truncate, textStyle.
   * Values can be "$variable/name" (bound), a style's name, or a function (i, old).
   */
  set(name: string | Record<string, unknown>, value?: unknown): any {
    if (typeof name === 'string' && value === undefined) return this._read((nodes) => (nodes[0] ? readCss(nodes[0], normalKey(name)) : undefined))
    const all = typeof name === 'string' ? { [name]: value } : name
    return this._apply('css', async (node, i) => {
      const values: Record<string, unknown> = {}
      for (const key of Object.keys(all)) values[normalKey(key)] = await this._value(all[key], node, i, () => readCss(node, normalKey(key)))
      await setCss(this._scope, node, values)
    })
  }

  /** The same as set(), for people coming from jQuery. */
  css(name: string | Record<string, unknown>, value?: unknown): any { return this.set(name, value) }

  fill(value?: unknown): any { return value === undefined ? this.set('fill') : this.set({ fill: value }) }
  stroke(value?: unknown, width?: number): any { return value === undefined ? this.set('stroke') : this.set(width === undefined ? { stroke: value } : { stroke: value, 'stroke-width': width }) }
  color(value?: unknown): any { return this.fill(value) }
  opacity(value?: unknown): any { return value === undefined ? this.attr('opacity') : this.set({ opacity: value }) }
  radius(value?: unknown): any { return value === undefined ? this.set('radius') : this.set({ radius: value }) }
  shadow(value: string | null): Figuery { return this.set({ shadow: value }) }
  blur(value: number): Figuery { return this.set({ blur: value }) }
  font(value: { family?: string; weight?: number | string; style?: string; size?: number; italic?: boolean }): Figuery {
    return this.set({ 'font-family': value.family, 'font-weight': value.weight ?? value.style, 'font-size': value.size, 'font-style': value.italic ? 'italic' : undefined })
  }

  width(value?: unknown): any { return value === undefined ? this._read((nodes) => (nodes[0] ? nodes[0].width : undefined)) : this.set({ width: value }) }
  height(value?: unknown): any { return value === undefined ? this._read((nodes) => (nodes[0] ? nodes[0].height : undefined)) : this.set({ height: value }) }
  size(w?: unknown, h?: unknown): any {
    if (w === undefined) return this._read((nodes) => (nodes[0] ? { width: nodes[0].width, height: nodes[0].height } : undefined))
    return this.set(h === undefined ? { width: w } : { width: w, height: h })
  }
  /** pos() reads {x, y} in the parent; pos(x, y) moves. */
  pos(x?: number, y?: number): any {
    if (x === undefined) return this._read((nodes) => (nodes[0] ? { x: nodes[0].x, y: nodes[0].y } : undefined))
    return this.set(y === undefined ? { x } : { x, y })
  }
  position(): Promise<{ x: number; y: number } | undefined> { return this.pos() }
  /** Where the layer is on the canvas (its absolute box). */
  offset(): Promise<{ x: number; y: number; width: number; height: number } | undefined> {
    return this._read((nodes) => (nodes[0] && nodes[0].absoluteBoundingBox ? { ...nodes[0].absoluteBoundingBox } : undefined))
  }

  /** layout('row' | 'column' | 'none' | 'grid') or layout({ direction, gap, padding, align, justify, wrap }). */
  layout(value: string | Record<string, unknown>): Figuery {
    return this.set(typeof value === 'string' ? { direction: value } : value)
  }
  /** sizing('fill', 'hug'): how a layer sizes in its auto-layout parent (and for frames, around children). */
  sizing(w?: 'fill' | 'hug' | 'fixed' | number, h?: 'fill' | 'hug' | 'fixed' | number): Figuery {
    return this.set({ ...(w !== undefined ? { width: w } : {}), ...(h !== undefined ? { height: h } : {}) })
  }
  /** Out of the auto-layout flow (true) or back in (false). */
  absolute(on = true): Figuery { return this.set({ position: on ? 'absolute' : 'auto' }) }
  constraints(horizontal: string, vertical?: string): Figuery {
    const map: Record<string, string> = { left: 'MIN', top: 'MIN', min: 'MIN', right: 'MAX', bottom: 'MAX', max: 'MAX', center: 'CENTER', stretch: 'STRETCH', 'left-right': 'STRETCH', 'top-bottom': 'STRETCH', scale: 'SCALE' }
    return this._apply('constraints', (node) => {
      if (!('constraints' in node)) return
      this._scope.set(node, 'constraints', { horizontal: map[horizontal] || node.constraints.horizontal, vertical: map[vertical || ''] || node.constraints.vertical })
    })
  }

  show(): Figuery { return this._apply('show', (node) => this._scope.set(node, 'visible', true)) }
  hide(): Figuery {
    // The components this selection was found in (for fitAround, where Figma can't walk up from a layer).
    const owners = async () => {
      for (let q = this._prev; q; q = q._prev) {
        const found = (await q._p).filter((n: any) => n && n.type === 'INSTANCE')
        if (found.length) return found
      }
      return []
    }
    return this._apply('hide', async (node) => {
      this._scope.set(node, 'visible', false)
      await fitAround(this._scope, node, owners)
    })
  }
  toggle(state?: boolean): Figuery { return this._apply('toggle', (node) => this._scope.set(node, 'visible', state === undefined ? !node.visible : state)) }
  lock(state = true): Figuery { return this._apply('lock', (node) => this._scope.set(node, 'locked', state)) }
  unlock(): Figuery { return this.lock(false) }

  // ── Tokens and styles ──

  /** bind('fill', 'color/primary') or bind({ fill: 'color/primary', gap: 'space/4', padding: 'space/6' }). */
  bind(field: string | Record<string, string>, variable?: string): Figuery {
    const all = typeof field === 'string' ? { [field]: variable! } : field
    return this._apply('bind', async (node) => {
      for (const key of Object.keys(all)) await bindVariable(this._scope, node, normalKey(key), all[key])
    })
  }
  unbind(field: string): Figuery {
    return this._apply('unbind', (node) => {
      const key = normalKey(field)
      if (key === 'fill' || key === 'stroke') {
        const list = key === 'fill' ? 'fills' : 'strokes'
        if (Array.isArray(node[list])) this._scope.set(node, list, node[list].map((p: any) => { const copy = { ...p }; delete copy.boundVariables; return copy }))
        return
      }
      for (const f of BIND_FIELDS[key] || [key]) { const old = node.boundVariables && node.boundVariables[f]; node.setBoundVariable(f, null); this._scope.did(node, async () => { if (old && old.id) node.setBoundVariable(f, await figma.variables.getVariableByIdAsync(old.id)) }) }
    })
  }
  /** A variable collection's mode on a layer (and its insides): mode('Theme', 'Dark'). mode('Theme') reads. */
  mode(collection: string, value?: string): any {
    if (value === undefined) {
      return this._read(async (nodes) => {
        if (!nodes[0]) return undefined
        const c = await collectionFor(collection)
        const id = (nodes[0].explicitVariableModes || {})[c.id] || (nodes[0].resolvedVariableModes || {})[c.id]
        const m = c.modes.find((x: any) => x.modeId === id)
        return m ? m.name : undefined
      })
    }
    return this._apply('mode', async (node) => {
      const c = await collectionFor(collection)
      const m = c.modes.find((x: any) => x.name.toLowerCase() === value.toLowerCase())
      if (!m) fail(`"${c.name}" has no mode "${value}"`, `Its modes: ${c.modes.map((x: any) => x.name).join(', ')}.`)
      const old = (node.explicitVariableModes || {})[c.id]
      node.setExplicitVariableModeForCollection(c, m.modeId)
      this._scope.did(node, () => (old ? node.setExplicitVariableModeForCollection(c, old) : node.clearExplicitVariableModeForCollection(c)))
    })
  }
  textStyle(name?: string): any { return name === undefined ? this._read(async (nodes) => (nodes[0] ? styleName(nodes[0].textStyleId) : '')) : this._apply('textStyle', (node) => applyStyle(this._scope, node, 'TEXT', name)) }
  fillStyle(name?: string): any { return name === undefined ? this._read(async (nodes) => (nodes[0] ? styleName(nodes[0].fillStyleId) : '')) : this._apply('fillStyle', (node) => applyStyle(this._scope, node, 'PAINT', name)) }
  strokeStyle(name: string): Figuery { return this._apply('strokeStyle', (node) => applyStyle(this._scope, node, 'STROKE', name)) }
  effectStyle(name?: string): any { return name === undefined ? this._read(async (nodes) => (nodes[0] ? styleName(nodes[0].effectStyleId) : '')) : this._apply('effectStyle', (node) => applyStyle(this._scope, node, 'EFFECT', name)) }
  gridStyle(name: string): Figuery { return this._apply('gridStyle', (node) => applyStyle(this._scope, node, 'GRID', name)) }

  // ── Instances ──

  /**
   * props() reads an instance's properties by readable name; props({ Label: 'Pay', 'Show icon': false })
   * sets them (text, boolean, variant, instance swap by component name). "Badge/Count" reaches a nested instance.
   */
  props(name?: string | Record<string, unknown>, value?: unknown): any {
    if (name === undefined || (typeof name === 'string' && value === undefined)) {
      return this._read((nodes) => {
        const props = nodes[0] ? propsOf(nodes[0]) : {}
        const out: Record<string, unknown> = {}
        for (const key of Object.keys(props)) out[readable(key)] = props[key].value
        return typeof name === 'string' ? out[Object.keys(out).find((k) => slug(k) === slug(name)) || name] : out
      })
    }
    const all = typeof name === 'string' ? { [name]: value } : name
    return this._apply('props', async (node, i) => {
      if (node.type !== 'INSTANCE') fail(`#${node.id} is a ${KINDS[node.type] || node.type}, not an instance`, 'props() sets an instance\'s component properties; use .set() or .text() for other layers.')
      const values: Record<string, unknown> = {}
      for (const key of Object.keys(all)) values[key] = await this._value(all[key], node, i)
      await setReadableProps(this._scope, node, values)
    })
  }
  /** variant() reads the instance's variant ({ State: 'Default' }); variant({ State: 'Hover' }) switches it, overrides kept. */
  variant(value?: Record<string, string>): any {
    if (value === undefined) return this._read(async (nodes) => { const main = nodes[0] && nodes[0].type === 'INSTANCE' ? await nodes[0].getMainComponentAsync() : nodes[0]; return main && main.variantProperties ? { ...main.variantProperties } : undefined })
    return this._apply('variant', async (node) => {
      if (node.type !== 'INSTANCE') fail(`#${node.id} isn't an instance`, '')
      const main = await node.getMainComponentAsync()
      if (!main || !main.parent || main.parent.type !== 'COMPONENT_SET') fail(`"${node.name}" has no variants`, 'swap() it to another component instead.')
      const target = pickVariant(main.parent, { ...(main.variantProperties || {}), ...value })
      const props = propsOf(node)
      const change: Record<string, string> = {}
      for (const axis of Object.keys(target.variantProperties)) {
        const key = Object.keys(props).find((k) => props[k].type === 'VARIANT' && readable(k) === axis)
        if (key && props[key].value !== target.variantProperties[axis]) change[key] = target.variantProperties[axis]
      }
      if (Object.keys(change).length) setProps(this._scope, node, change)
    })
  }
  /** swap('Icon/Heart') or swap('Button', { Style: 'Secondary' }): another component, overrides kept where Figma can. */
  swap(component: unknown, variant?: Record<string, string>): Figuery {
    return this._apply('swap', async (node) => {
      if (node.type !== 'INSTANCE') fail(`#${node.id} isn't an instance`, 'replaceWith() puts an instance in place of another layer.')
      const target = await componentFor(component instanceof Figuery ? (await component._p)[0] : component, variant)
      const old = await node.getMainComponentAsync()
      node.swapComponent(target)
      this._scope.did(node, () => node.swapComponent(old))
    })
  }
  /** The main components of instances (or the layers themselves, for components). */
  /**
   * The components these instances are of, each once: a variant's set (what designers call the component, "Button"),
   * or the exact variant with main({ variant: true }).
   */
  main(options: { variant?: boolean } = {}): Figuery {
    return this.pushStack(async (nodes) => {
      const out: any[] = []
      for (const n of nodes) {
        let main = n.type === 'INSTANCE' ? await n.getMainComponentAsync() : n
        if (main && !options.variant && main.type === 'COMPONENT' && main.parent && main.parent.type === 'COMPONENT_SET') main = main.parent
        if (main && !out.includes(main)) out.push(main)
      }
      return out
    })
  }
  /** The instances of components (or of every variant, for a set). */
  instances(): Figuery {
    return this.pushStack(async (nodes) => {
      const out: any[] = []
      for (const n of nodes) for (const c of n.type === 'COMPONENT_SET' ? n.children : [n]) if (c.type === 'COMPONENT') out.push(...(await c.getInstancesAsync()))
      return out
    })
  }
  detachInstance(): Figuery {
    return this.pushStack((nodes) => nodes.map((n) => (n.type === 'INSTANCE' ? this._scope.make(n.detachInstance()) : n)), 'detach')
  }
  resetOverrides(): Figuery { return this._apply('resetOverrides', (node) => { if (node.type === 'INSTANCE') { node.resetOverrides(); this._scope.changed.add(node) } }) }
  /** The same component, properties and overrides (nested ones too) as another instance. */
  copyOverrides(from: Content): Figuery {
    return this._apply('copyOverrides', async (to) => {
      const [source] = await resolveInput(this._scope, from)
      if (!source || source.type !== 'INSTANCE' || to.type !== 'INSTANCE') fail('copyOverrides needs two instances', '')
      const old = await to.getMainComponentAsync()
      to.swapComponent(await source.getMainComponentAsync())
      this._scope.did(to, () => to.swapComponent(old))
      const values: Record<string, unknown> = {}
      const props = propsOf(source)
      for (const key of Object.keys(props)) values[key] = props[key].value
      try { to.setProperties(values) } catch (error) { /* a property the other doesn't take */ }
      for (const override of source.overrides || []) {
        const twin = await figma.getNodeByIdAsync(override.id.replace(source.id, to.id))
        const original = await figma.getNodeByIdAsync(override.id)
        if (!twin || !original) continue
        for (const field of override.overriddenFields) {
          try {
            if (field === 'characters') { await loadFontsIn(twin); twin.characters = original.characters } else if (field !== 'componentProperties') twin[field] = original[field]
          } catch (error) {
            // A field Figma won't copy stays as the component has it.
          }
        }
      }
    })
  }

  // ── Components ──

  /** componentize('Card', { description }): each layer becomes a component, auto layout kept. */
  toComponent(name?: string, options: { description?: string } = {}): Figuery {
    return this.pushStack((nodes) => nodes.map((node) => {
      let component: any
      try {
        component = figma.createComponentFromNode(node)
      } catch (error) {
        // Inside an instance or a component: a fresh component with the children copied in.
        component = figma.createComponent()
        component.resizeWithoutConstraints(node.width, node.height)
        for (const key of ['layoutMode', 'itemSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'primaryAxisAlignItems', 'counterAxisAlignItems', 'fills', 'strokes', 'cornerRadius', 'effects', 'clipsContent']) {
          try { if (key in node) component[key] = node[key] } catch (copyError) { /* not on this kind */ }
        }
        for (const child of [...(node.children || [])]) component.appendChild(child.clone())
        component.x = node.x
        component.y = node.y
      }
      if (name) component.name = name
      if (options.description) component.description = options.description
      this._scope.make(component)
      this._scope.note(`toComponent #${node.id} → #${component.id}`)
      return component
    }), 'toComponent')
  }
  componentize(name?: string, options: { description?: string } = {}): Figuery { return this.toComponent(name, options) }
  /**
   * Instances made plain frames, for when the component itself can't do what the
   * screen needs (its layout is fixed, it can't stretch). Selects the frames, so a
   * chain goes on into them: .detach().find('text', { name: 'Amount' }).set(…). Their
   * layers' ids are new: reach them through the chain, not by the old ids.
   */
  detach(): Figuery {
    const s = this._scope
    return this.pushStack((nodes) => nodes.map((node) => {
      if (node.type !== 'INSTANCE') return node
      // A rollback brings the instance back: a hidden copy waits beside it until commit.
      const backup = s.atomic ? node.clone() : null
      if (backup) {
        // Beside the instance, where a rollback shows it again (Figma puts a clone on the page).
        backup.visible = false
        if (node.parent) node.parent.insertChild(node.parent.children.indexOf(node) + 1, backup)
      }
      let frame: any
      try {
        frame = node.detachInstance()
      } catch (error) {
        if (backup) backup.remove()
        fail(`#${node.id} can't be detached`, 'Only an instance the screen owns can be: not one inside another component (detach that one first).')
      }
      if (backup) {
        s.removed.push(backup)
        s.undo.push(() => { try { backup.visible = true; s.removed.splice(s.removed.indexOf(backup), 1) } catch (error) { /* gone */ } })
      }
      s.make(frame)
      s.note(`detach #${node.id} → #${frame.id}`)
      return frame
    }), 'detach')
  }

  // ── Arranging: what designers do with the align and distribute buttons ──

  /** Lines the layers up on one edge or centre of the box around them all: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'. */
  align(edge: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'): Figuery {
    const s = this._scope
    return this.pushStack((nodes) => {
      const free = nodes.filter((n) => !inAutoLayout(n))
      if (!free.length) return nodes
      const box = boxOf(free)
      for (const n of free) {
        if (edge === 'left') s.set(n, 'x', box.x)
        else if (edge === 'right') s.set(n, 'x', box.x + box.width - n.width)
        else if (edge === 'center') s.set(n, 'x', box.x + (box.width - n.width) / 2)
        else if (edge === 'top') s.set(n, 'y', box.y)
        else if (edge === 'bottom') s.set(n, 'y', box.y + box.height - n.height)
        else if (edge === 'middle') s.set(n, 'y', box.y + (box.height - n.height) / 2)
        else fail(`no edge "${edge}"`, 'Edges: left, center, right, top, middle, bottom.')
      }
      return nodes
    }, 'align')
  }
  /** Spaces the layers out in a row or column: evenly between the first and last, or `gap` apart from the first. */
  distribute(axis: 'horizontal' | 'vertical' = 'horizontal', gap?: number): Figuery {
    const s = this._scope
    return this.pushStack((nodes) => {
      const free = nodes.filter((n) => !inAutoLayout(n))
      const along = axis === 'vertical' ? 'y' : 'x'
      const size = axis === 'vertical' ? 'height' : 'width'
      const sorted = [...free].sort((a, b) => a[along] - b[along])
      if (sorted.length < 2) return nodes
      const total = sorted.reduce((sum, n) => sum + n[size], 0)
      const first = sorted[0]
      const last = sorted[sorted.length - 1]
      const space = gap ?? (last[along] + last[size] - first[along] - total) / (sorted.length - 1)
      let at = first[along]
      for (const n of sorted) {
        if (n !== first) s.set(n, along, at)
        at += n[size] + space
      }
      return nodes
    }, 'distribute')
  }
  /** Puts each layer next to another: 'below' | 'above' | 'right' | 'left' of `target`, `gap` apart, lined up with it. */
  place(where: 'below' | 'above' | 'right' | 'left', target: Content, gap = 24): Figuery {
    const s = this._scope
    return this.pushStack(async (nodes) => {
      const [anchor] = await resolveInput(s, target)
      if (!anchor) fail('nothing to place it next to', "Give a layer: .place('below', '#12:40').")
      const a = anchor.absoluteBoundingBox || { x: anchor.x, y: anchor.y, width: anchor.width, height: anchor.height }
      for (const n of nodes) {
        if (inAutoLayout(n)) continue
        // Where the parent is on the canvas, so the place is right whoever the parent is.
        const origin = n.parent && n.parent.type !== 'PAGE' && n.parent.absoluteBoundingBox ? n.parent.absoluteBoundingBox : { x: 0, y: 0 }
        const x = where === 'right' ? a.x + a.width + gap : where === 'left' ? a.x - n.width - gap : a.x
        const y = where === 'below' ? a.y + a.height + gap : where === 'above' ? a.y - n.height - gap : a.y
        s.set(n, 'x', x - origin.x)
        s.set(n, 'y', y - origin.y)
      }
      return nodes
    }, 'place')
  }
  /** Shrinks (or grows) a frame to its content: an auto layout one hugs it, any other is cut to the box around its children. */
  fit(): Figuery {
    const s = this._scope
    return this._apply('fit', (node) => {
      if (!('children' in node) || !node.children.length) return
      if (node.layoutMode && node.layoutMode !== 'NONE') {
        s.set(node, 'layoutSizingHorizontal', 'HUG')
        s.set(node, 'layoutSizingVertical', 'HUG')
        return
      }
      const box = boxOf(node.children.filter((c: any) => c.visible !== false))
      for (const child of node.children) {
        s.set(child, 'x', child.x - box.x)
        s.set(child, 'y', child.y - box.y)
      }
      const [w, h] = [node.width, node.height]
      node.resizeWithoutConstraints(Math.max(1, box.width), Math.max(1, box.height))
      s.did(node, () => node.resizeWithoutConstraints(w, h))
      s.set(node, 'x', node.x + box.x)
      s.set(node, 'y', node.y + box.y)
    })
  }

  // ── A component's properties and slots ──

  /** Renames a property, or changes its default: .editProp('Label', { name: 'Title', default: 'Buy' }). */
  editProp(name: string, change: { name?: string; default?: string | boolean }): Figuery {
    const s = this._scope
    return this._apply('editProp', (node) => {
      const owner = node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET' ? node.parent : node
      const defs = owner.componentPropertyDefinitions || {}
      const key = Object.keys(defs).find((k) => readable(k) === name || slug(readable(k)) === slug(name))
      if (!key) fail(`"${owner.name}" has no property "${name}"`, `Its properties: ${Object.keys(defs).map(readable).join(', ') || '(none)'}.`)
      const before = { name: readable(key!), ...(defs[key!].type !== 'VARIANT' && defs[key!].type !== 'SLOT' ? { defaultValue: defs[key!].defaultValue } : {}) }
      const now = owner.editComponentProperty(key!, { ...(change.name ? { name: change.name } : {}), ...(change.default !== undefined ? { defaultValue: change.default } : {}) })
      s.did(owner, () => { try { owner.editComponentProperty(now, before) } catch (error) { /* gone */ } })
      s.note(`editProp "${name}" on #${owner.id}`)
    })
  }
  /** Removes a property from a component or set (the layers it drove keep their look). */
  removeProp(name: string): Figuery {
    const s = this._scope
    return this._apply('removeProp', (node) => {
      const owner = node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET' ? node.parent : node
      const defs = owner.componentPropertyDefinitions || {}
      const key = Object.keys(defs).find((k) => readable(k) === name || slug(readable(k)) === slug(name))
      if (!key) fail(`"${owner.name}" has no property "${name}"`, `Its properties: ${Object.keys(defs).map(readable).join(', ') || '(none)'}.`)
      if (defs[key!].type === 'VARIANT') fail(`"${name}" is a variant axis`, 'Variants are removed by removing the variant components themselves.')
      const was = defs[key!]
      owner.deleteComponentProperty(key!)
      // Back as a property (what it drove has to be linked again by hand).
      s.did(owner, () => { try { owner.addComponentProperty(readable(key!), was.type, was.defaultValue) } catch (error) { /* gone */ } })
      s.note(`removeProp "${name}" on #${owner.id}`)
    })
  }
  /** A slot in a component (where an instance's own content goes), named, `gap`/auto layout as a column: selects the slot. */
  addSlot(name = 'Content'): Figuery {
    const s = this._scope
    return this.pushStack((nodes) => nodes.map((node) => {
      if (node.type !== 'COMPONENT') fail(`#${node.id} isn't a component`, "A slot goes in a component: $('component', { name: 'Card' }).addSlot('Content').")
      const slot = node.createSlot()
      slot.name = name
      s.make(slot)
      s.note(`addSlot "${name}" in #${node.id}`)
      return slot
    }), 'addSlot')
  }
  /** Puts a slot back to its component's own content (on an instance's slot). */
  resetSlot(): Figuery {
    return this._apply('resetSlot', (node) => {
      if (node.type !== 'SLOT') fail(`#${node.id} isn't a slot`, "Find it first: screen.find('slot', { name: 'Content' }).resetSlot().")
      node.resetSlot()
      this._scope.changed.add(node)
    })
  }
  /**
   * variants({ 'State=Default': null, 'State=Disabled': v => v.find('instance[component=Button]').variant({ State: 'Disabled' }) })
   * on a component: one copy per variant, each changed by its function, combined into a set laid out in a grid.
   */
  addVariants(spec: Record<string, ((this: any, v: Figuery) => any) | null> | string[], options: { name?: string; description?: string } = {}): Figuery {
    const s = this._scope
    return this.pushStack(async (nodes) => {
      const sets: any[] = []
      for (const base of nodes) {
        if (base.type !== 'COMPONENT') fail(`#${base.id} isn't a component`, 'Make it one first: .toComponent(name).')
        const names = Array.isArray(spec) ? spec : Object.keys(spec)
        if (!names.length) fail('no variants', "Give them: { 'State=Hover': v => … }.")
        if (names.length > 30) fail(`${names.length} variants is too many`, 'Keep a set to 30 or fewer; split it, or use a swap property for icons.')
        const baseName = base.name
        const members: any[] = []
        for (const variantName of names) {
          const member = members.length ? base.clone() : base
          member.name = variantName
          if (members.length) s.make(member)
          const change = Array.isArray(spec) ? null : spec[variantName]
          if (change) await s.call(change, member, [new Figuery(s, Promise.resolve([member]), null)])
          members.push(member)
        }
        const set = figma.combineAsVariants(members, base.parent && base.parent.type !== 'INSTANCE' ? base.parent : figma.currentPage)
        set.name = options.name || baseName
        if (options.description) set.description = options.description
        gridVariants(set)
        s.make(set)
        s.note(`variants #${set.id}: ${names.join(', ')}`)
        sets.push(set)
      }
      return sets
    }, 'addVariants')
  }
  variants(spec: Record<string, ((this: any, v: Figuery) => any) | null> | string[], options: { name?: string; description?: string } = {}): Figuery { return this.addVariants(spec, options) }
  /** Components in the collection, combined into one set (laid out). */
  combine(name?: string): Figuery {
    return this.pushStack((nodes) => {
      const set = figma.combineAsVariants(nodes, nodes[0].parent && nodes[0].parent.type !== 'INSTANCE' ? nodes[0].parent : figma.currentPage)
      if (name) set.name = name
      gridVariants(set)
      return [this._scope.make(set)]
    }, 'combine')
  }
  /** addProp('Label', 'text', 'Buy', 'text', { name: 'Label' }): a component property, wired to the layers it drives in every variant. */
  addProp(name: string, type: 'text' | 'bool' | 'boolean' | 'swap' | 'instance', fallback: unknown, kind: string | Filters, filters?: Filters): Figuery {
    const [lk, lf] = spec(kind, filters)
    return this._apply('addProp', async (owner) => {
      if (owner.type === 'COMPONENT' && owner.parent && owner.parent.type === 'COMPONENT_SET') owner = owner.parent
      if (owner.type !== 'COMPONENT_SET' && owner.type !== 'COMPONENT') fail(`#${owner.id} isn't a component or set`, '')
      const figmaType = type === 'bool' || type === 'boolean' ? 'BOOLEAN' : type === 'swap' || type === 'instance' ? 'INSTANCE_SWAP' : 'TEXT'
      let value: unknown = fallback
      if (figmaType === 'INSTANCE_SWAP') value = (await componentFor(fallback)).id
      if (value === undefined) value = figmaType === 'BOOLEAN' ? true : ''
      const key = owner.addComponentProperty(name, figmaType, value)
      this._scope.did(owner, () => owner.deleteComponentProperty(key))
      const field = figmaType === 'TEXT' ? 'characters' : figmaType === 'BOOLEAN' ? 'visible' : 'mainComponent'
      let wired = 0
      for (const variant of owner.type === 'COMPONENT_SET' ? owner.children : [owner]) {
        for (const target of search([variant], lk, lf, false)) {
          target.componentPropertyReferences = { ...(target.componentPropertyReferences || {}), [field]: key }
          wired += 1
        }
      }
      if (!wired) fail(`${describeSpec(lk, lf)} matches no layer in ${owner.name}`, "Point at the layer the property drives: 'text', { name: 'Label' }.")
    })
  }
  /** A component's (or set's) properties: { Label: { type: 'TEXT', default: 'Buy' }, State: { type: 'VARIANT', options: [...] } }. */
  propDefs(): Promise<Record<string, any>> {
    return this._read((nodes) => {
      let node = nodes[0]
      if (!node) return {}
      if (node.type === 'INSTANCE') node = syncMain(node)
      if (node && node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET') node = node.parent
      let defs: any = {}
      try { defs = node.componentPropertyDefinitions || {} } catch (error) { defs = {} }
      const out: Record<string, any> = {}
      for (const key of Object.keys(defs)) out[readable(key)] = { type: defs[key].type, default: defs[key].defaultValue, ...(defs[key].variantOptions ? { options: defs[key].variantOptions } : {}) }
      return out
    })
  }
  description(value?: string): any { return value === undefined ? this.attr('description') : this.attr('description', value) }

  // ── Changing the tree (jQuery's manipulation) ──

  /** Puts content inside, at the end. Content: markup (built), a collection, layers. With several targets, later ones get copies. */
  append(content: Content): Figuery { return this._insert('append', content, (target, node) => target.appendChild(node), (t) => t) }
  prepend(content: Content): Figuery { return this._insert('prepend', content, (target, node, k) => target.insertChild(k, node), (t) => t) }
  before(content: Content): Figuery { return this._insert('before', content, (target, node) => target.parent.insertChild(placeOf(target), node), (t) => t.parent) }
  after(content: Content): Figuery { return this._insert('after', content, (target, node, k) => target.parent.insertChild(placeOf(target) + 1 + k, node), (t) => t.parent) }
  /** Moves (or builds) these layers into a target: .appendTo('#12:40'). */
  appendTo(target: Content): Figuery { return this._insertInto('appendTo', target, (t, node) => t.appendChild(node)) }
  prependTo(target: Content): Figuery { return this._insertInto('prependTo', target, (t, node, k) => t.insertChild(k, node)) }
  insertBefore(target: Content): Figuery { return this._insertInto('insertBefore', target, (t, node) => t.parent.insertChild(t.parent.children.indexOf(t), node)) }
  insertAfter(target: Content): Figuery { return this._insertInto('insertAfter', target, (t, node, k) => t.parent.insertChild(t.parent.children.indexOf(t) + 1 + k, node)) }

  _insert(op: string, content: Content, put: (target: any, node: any, k: number) => void, host: (target: any) => any): Figuery {
    const s = this._scope
    return this._apply(op, async (target, i) => {
      if (!host(target)) fail(`#${target.id} has no parent to ${op} into`, '')
      if ((op === 'append' || op === 'prepend') && !('appendChild' in target)) fail(`a ${KINDS[target.type] || target.type} can't hold layers`, `Use .after() to put it next to #${target.id}.`)
      let nodes = await this._content(content, host(target), i, target)
      if (i > 0 && !(typeof content === 'string' && content.trim().startsWith('<'))) nodes = nodes.map((n) => s.make(n.clone()))
      nodes.forEach((node, k) => moveNode(s, node, () => put(target, node, k)))
      for (const node of nodes) applyPending(node)
    })
  }

  _insertInto(op: string, target: Content, put: (target: any, node: any, k: number) => void): Figuery {
    const s = this._scope
    return this.pushStack(async (nodes) => {
      const targets = await resolveInput(s, target)
      if (!targets.length) fail(`${op}: the target matched nothing`, 'Check its id or filters against the outline: the layer may have moved, or been renamed.')
      const out: any[] = []
      targets.forEach((t, ti) => {
        const batch = ti === 0 ? nodes : nodes.map((n) => s.make(n.clone()))
        batch.forEach((node, k) => { moveNode(s, node, () => put(t, node, k)); applyPending(node); out.push(node) })
      })
      s.note(`${op} ${ids(out)}`)
      return out
    })
  }

  remove(kind?: string | Filters, filters?: Filters): Figuery {
    const [k, f] = spec(kind, filters)
    return this.pushStack((nodes) => {
      const gone = nodes.filter((n) => test(n, k, f))
      for (const node of gone) this._scope.remove(node)
      if (gone.length) this._scope.note(`remove ${ids(gone)}`)
      return []
    })
  }
  empty(): Figuery { return this._apply('empty', (node) => { for (const child of [...(node.children || [])]) this._scope.remove(child) }) }
  /** Copies in the same parent, just after each layer (Figma's clone). */
  clone(): Figuery {
    return this.pushStack((nodes) => nodes.map((node) => {
      // Figma puts a clone on the page: it goes right after its original, in the same parent.
      const copy = node.clone()
      pairCopy(node, copy)
      if (node.parent) node.parent.insertChild(node.parent.children.indexOf(node) + 1, copy)
      return this._scope.make(copy)
    }), 'clone')
  }
  /**
   * A copy beside each layer (to the right of anything in the way), named: the way to make a new state of a screen.
   * In the copy, `.find('#id')` with the original's ids finds the copy's layers.
   */
  duplicate(name?: string, options: { gap?: number } = {}): Figuery {
    return this.pushStack((nodes) => nodes.map((node) => {
      const copy = copyBeside(node, options.gap)
      if (name) copy.name = name
      this._scope.make(copy)
      this._scope.note(`duplicate #${node.id} → #${copy.id}`)
      return copy
    }), 'duplicate')
  }
  copy(name?: string, options: { gap?: number } = {}): Figuery { return this.duplicate(name, options) }
  replaceWith(content: Content): Figuery {
    const s = this._scope
    return this.pushStack(async (nodes) => {
      const out: any[] = []
      for (let i = 0; i < nodes.length; i++) {
        const old = nodes[i]
        const fresh = await this._content(content, old.parent, i, old)
        fresh.forEach((node, k) => {
          moveNode(s, node, () => old.parent.insertChild(old.parent.children.indexOf(old) + k, node))
          keepPlace(old, node)
          applyPending(node)
          out.push(node)
        })
        s.remove(old)
      }
      s.note(`replaceWith → ${ids(out)}`)
      return out
    })
  }
  /** replaceWithInstance('Card', { Title: 'x' }): an instance in the layer's place, same size and sizing. */
  replaceWithInstance(component: unknown, props?: Record<string, unknown>, variant?: Record<string, string>): Figuery {
    const s = this._scope
    return this.pushStack(async (nodes) => {
      const out: any[] = []
      for (const old of nodes) {
        const instance = s.make((await componentFor(component, variant)).createInstance())
        old.parent.insertChild(old.parent.children.indexOf(old), instance)
        keepPlace(old, instance)
        if (props) await setReadableProps(s, instance, props)
        s.remove(old)
        out.push(instance)
      }
      s.note(`replaceWithInstance → ${ids(out)}`)
      return out
    })
  }
  /** Wraps each layer in a new frame (markup or css for it): .wrap('<row gap="8" p="12"/>') or .wrap({ padding: 12 }). */
  wrap(wrapper: string | Record<string, unknown> = {}): Figuery {
    const s = this._scope
    return this.pushStack(async (nodes) => {
      const out: any[] = []
      for (const node of nodes) {
        const parent = node.parent
        const index = placeOf(node)
        let frame: any
        if (typeof wrapper === 'string') [frame] = await resolveInput(s, wrapper, undefined, parent)
        else {
          frame = s.make(figma.createFrame())
          frame.fills = []
          frame.name = 'Wrapper'
          frame.resize(node.width, node.height)
        }
        moveNode(s, frame, () => parent.insertChild(index, frame))
        if (parent.layoutMode === undefined || parent.layoutMode === 'NONE') { frame.x = node.x; frame.y = node.y }
        moveNode(s, node, () => frame.appendChild(node))
        if (frame.layoutMode === 'NONE') { node.x = 0; node.y = 0 }
        if (typeof wrapper !== 'string') await setCss(s, frame, Object.fromEntries(Object.entries(wrapper).map(([k, v]) => [normalKey(k), v])))
        if (frame.layoutMode !== 'NONE') { try { frame.layoutSizingHorizontal = 'HUG'; frame.layoutSizingVertical = 'HUG' } catch (error) { /* fixed */ } }
        out.push(frame)
      }
      s.note(`wrap → ${ids(out)}`)
      return nodes
    })
  }
  /** Takes each layer's parent away, keeping the layer where it was. */
  unwrap(): Figuery {
    const s = this._scope
    return this._apply('unwrap', (node) => {
      const parent = node.parent
      if (!parent || !parent.parent || parent.type === 'PAGE') return
      const grand = parent.parent
      const at = grand.children.indexOf(parent)
      moveNode(s, node, () => grand.insertChild(at, node))
      if (!parent.children.length) s.remove(parent)
    })
  }
  group(name?: string): Figuery {
    return this.pushStack((nodes) => {
      if (!nodes.length) return []
      const group = figma.group(nodes, nodes[0].parent, nodes[0].parent.children.indexOf(nodes[0]))
      if (name) group.name = name
      return [this._scope.make(group)]
    }, 'group')
  }
  ungroup(): Figuery { return this.pushStack((nodes) => nodes.flatMap((n) => (n.type === 'GROUP' ? figma.ungroup(n) : [n])), 'ungroup') }
  flatten(): Figuery { return this.pushStack((nodes) => (nodes.length ? [this._scope.make(figma.flatten(nodes))] : []), 'flatten') }
  /** boolean('union' | 'subtract' | 'intersect' | 'exclude') on the collection. */
  boolean(op: 'union' | 'subtract' | 'intersect' | 'exclude'): Figuery {
    return this.pushStack((nodes) => {
      if (nodes.length < 2) fail(`${op} needs two layers or more`, '')
      return [this._scope.make(figma[op](nodes, nodes[0].parent))]
    }, op)
  }
  /** Moves each layer to an index in its parent (z-order): 0 is the back. */
  order(index: number | 'front' | 'back'): Figuery {
    return this._apply('order', (node) => {
      const parent = node.parent
      const at = index === 'front' ? parent.children.length - 1 : index === 'back' ? 0 : index
      moveNode(this._scope, node, () => parent.insertChild(Math.min(Math.max(0, at), parent.children.length - 1), node))
    })
  }
  /**
   * Pins each layer over its parent, out of auto layout: overlay('bottom', 24) for a toast, 'top', 'center',
   * or a corner ('top-right'). The layer comes from content when given: .overlay('<instance component="Toast"/>', 'bottom').
   */
  overlay(contentOrAt?: Content, at?: string | number, offset?: number): Figuery {
    const hasContent = typeof contentOrAt !== 'string' || contentOrAt.trim().startsWith('<')
    const content = hasContent ? contentOrAt : undefined
    const where = String((hasContent ? at : contentOrAt) || 'bottom')
    const gap = typeof (hasContent ? offset : at) === 'number' ? Number(hasContent ? offset : at) : 24
    const s = this._scope
    return this.pushStack(async (nodes) => {
      const out: any[] = []
      for (let i = 0; i < nodes.length; i++) {
        let host = content === undefined ? nodes[i].parent : nodes[i]
        // A shell's instance takes no layers of its own: an overlay goes over its slot (the page's area).
        if (host.type === 'INSTANCE') host = (host.children || []).find((child: any) => child.type === 'SLOT') || fail(`#${host.id} is an instance: overlay a frame, or a shell with a slot`, 'Overlay on the screen frame, or detach the instance first.')
        const layers = content === undefined ? [nodes[i]] : await this._content(content, null, i, nodes[i])
        for (let layer of layers) {
          if (layer.parent !== host) {
            moveNode(s, layer, () => host.appendChild(layer))
            // Moved into a slot, it's a new layer (an instance sublayer): the one there now.
            if (host.type === 'SLOT') layer = host.children[host.children.length - 1]
          }
          if ('layoutMode' in host && host.layoutMode !== 'NONE') s.set(layer, 'layoutPositioning', 'ABSOLUTE')
          applyPending(layer, host)
          const [v, h] = where === 'center' ? ['center', 'center'] : where.includes('-') ? where.split('-') : [where, 'center']
          s.set(layer, 'x', h === 'left' ? gap : h === 'right' ? Math.round(host.width - layer.width - gap) : Math.round((host.width - layer.width) / 2))
          s.set(layer, 'y', v === 'top' ? gap : v === 'bottom' ? Math.round(host.height - layer.height - gap) : Math.round((host.height - layer.height) / 2))
          out.push(layer)
        }
      }
      s.note(`overlay ${where} → ${ids(out)}`)
      return out
    })
  }

  // ── Pictures and export ──

  /** A picture as the fill: image('https://…') or image(bytes), scaled 'fill' | 'fit' | 'crop' | 'tile'. */
  image(src: string | Uint8Array, scaleMode: 'fill' | 'fit' | 'crop' | 'tile' = 'fill'): Figuery {
    return this._apply('image', async (node) => {
      if (!('fills' in node)) fail(`a ${KINDS[node.type] || node.type} can't show a picture`, 'Use a rect or frame.')
      const image = typeof src === 'string' ? await figma.createImageAsync(src) : figma.createImage(src)
      this._scope.set(node, 'fills', [{ type: 'IMAGE', imageHash: image.hash, scaleMode: scaleMode.toUpperCase() }])
    })
  }
  /** export({ format: 'PNG' | 'JPG' | 'SVG' | 'PDF', scale: 2 }): the first layer's bytes (SVG as a string with format 'SVG_STRING'). */
  export(settings: { format?: string; scale?: number; width?: number; height?: number } = {}): Promise<Uint8Array | string> {
    return this._read(async (nodes) => {
      if (!nodes[0]) fail('nothing to export', '')
      const format = (settings.format || 'PNG').toUpperCase()
      const constraint = settings.width ? { type: 'WIDTH', value: settings.width } : settings.height ? { type: 'HEIGHT', value: settings.height } : { type: 'SCALE', value: settings.scale || 1 }
      return nodes[0].exportAsync(format === 'PNG' || format === 'JPG' ? { format, constraint } : { format })
    })
  }

  // ── Prototyping ──

  /** reactions() reads; navigateTo('#12:80', { trigger: 'click', transition: 'smart', duration: 300 }) links each layer to a frame. */
  reactions(value?: any[]): any { return value === undefined ? this.attr('reactions') : this._apply('reactions', (node) => setReactions(this._scope, node, value)) }
  navigateTo(target: Content, options: { trigger?: string; transition?: 'instant' | 'dissolve' | 'smart' | 'move' | 'push' | 'slide'; duration?: number; overlay?: boolean } = {}): Figuery {
    return this._apply('navigateTo', async (node) => {
      const [dest] = await resolveInput(this._scope, target)
      if (!dest) fail('navigateTo: the target matched nothing', 'Give the screen to go to by its id (#12:34), from figma_status or the outline.')
      const triggers: Record<string, string> = { click: 'ON_CLICK', tap: 'ON_CLICK', hover: 'ON_HOVER', press: 'ON_PRESS', drag: 'ON_DRAG' }
      const transitions: Record<string, string> = { dissolve: 'DISSOLVE', smart: 'SMART_ANIMATE', move: 'MOVE_IN', push: 'PUSH', slide: 'SLIDE_IN' }
      const kind = options.transition && options.transition !== 'instant' ? transitions[options.transition] : null
      const action = {
        type: 'NODE', destinationId: dest.id, navigation: options.overlay ? 'OVERLAY' : 'NAVIGATE',
        transition: kind ? { type: kind, ...(kind === 'MOVE_IN' || kind === 'PUSH' || kind === 'SLIDE_IN' ? { direction: 'LEFT', matchLayers: false } : {}), easing: { type: 'EASE_OUT' }, duration: (options.duration ?? 300) / 1000 } : null,
        preserveScrollPosition: false,
      }
      await setReactions(this._scope, node, [...(node.reactions || []), { trigger: { type: triggers[options.trigger || 'click'] || 'ON_CLICK' }, actions: [action] }])
    })
  }

  // ── The canvas ──

  select(): Figuery {
    return this.pushStack(async (nodes) => {
      const page = nodes[0] && pageOf(nodes[0])
      if (page && page !== figma.currentPage) await figma.setCurrentPageAsync(page)
      figma.currentPage.selection = nodes.filter((n) => pageOf(n) === figma.currentPage)
      return nodes
    })
  }
  zoom(): Figuery { return this.pushStack((nodes) => { if (nodes.length) figma.viewport.scrollAndZoomIntoView(nodes); return nodes }) }

  // ── Grid auto layout, layout grids, geometry ──

  /** grid({ rows: 2, cols: 3, gap: 16, rowGap, colGap, rowSizes, colSizes }): a grid auto-layout frame. */
  grid(options: { rows?: number; cols?: number; gap?: number; rowGap?: number; colGap?: number; rowSizes?: any[]; colSizes?: any[] }): Figuery {
    return this._apply('grid', (node) => {
      if (!('layoutMode' in node)) fail(`a ${KINDS[node.type] || node.type} can't be a grid`, 'Use a frame.')
      const s = this._scope
      s.set(node, 'layoutMode', 'GRID')
      if (options.rows) s.set(node, 'gridRowCount', options.rows)
      if (options.cols) s.set(node, 'gridColumnCount', options.cols)
      const rowGap = options.rowGap ?? options.gap
      const colGap = options.colGap ?? options.gap
      if (rowGap !== undefined) s.set(node, 'gridRowGap', rowGap)
      if (colGap !== undefined) s.set(node, 'gridColumnGap', colGap)
      if (options.rowSizes) s.set(node, 'gridRowSizes', options.rowSizes)
      if (options.colSizes) s.set(node, 'gridColumnSizes', options.colSizes)
    })
  }
  /** cell(row, col, { rowSpan, colSpan }): where a layer sits in its grid parent (0-based). */
  cell(row: number, col: number, span: { rowSpan?: number; colSpan?: number } = {}): Figuery {
    return this._apply('cell', (node) => {
      if (!node.parent || node.parent.layoutMode !== 'GRID') fail(`#${node.id}'s parent isn't a grid`, 'Make it one with .grid({ rows, cols }).')
      node.setGridChildPosition(row, col)
      if (span.rowSpan) node.gridRowSpan = span.rowSpan
      if (span.colSpan) node.gridColumnSpan = span.colSpan
      this._scope.changed.add(node)
    })
  }
  /** layoutGrid({ columns: 12, gutter: 24, margin: 32 }) | layoutGrid({ rows: 8, … }) | layoutGrid({ grid: 8 }) | layoutGrid('Style name') | layoutGrid(null). */
  layoutGrid(value: { columns?: number; rows?: number; grid?: number; gutter?: number; margin?: number; color?: string } | string | null): Figuery {
    return this._apply('layoutGrid', async (node) => {
      if (typeof value === 'string') return applyStyle(this._scope, node, 'GRID', value)
      if (!value) return this._scope.set(node, 'layoutGrids', [])
      const c = parseColor(value.color || 'rgba(255,0,0,0.1)')!
      const color = { r: c.r, g: c.g, b: c.b, a: c.a }
      const grid = value.grid ? { pattern: 'GRID', sectionSize: value.grid, visible: true, color }
        : { pattern: value.rows ? 'ROWS' : 'COLUMNS', alignment: 'STRETCH', count: value.rows || value.columns || 12, gutterSize: value.gutter ?? 16, offset: value.margin ?? 0, visible: true, color }
      this._scope.set(node, 'layoutGrids', [...(node.layoutGrids || []), grid])
    })
  }
  rotate(degrees: number): Figuery { return this.set({ rotation: degrees }) }
  /** Scales the layer and everything in it (strokes, text, radius), like the scale tool. */
  scale(factor: number): Figuery {
    return this._apply('scale', (node) => {
      const old = { w: node.width, h: node.height }
      node.rescale(factor)
      this._scope.did(node, () => node.rescale(old.w / node.width))
    })
  }
  mask(on: boolean | 'alpha' | 'vector' | 'luminance' = true): Figuery {
    return this._apply('mask', (node) => {
      this._scope.set(node, 'isMask', on !== false)
      if (typeof on === 'string') this._scope.set(node, 'maskType', on.toUpperCase())
    })
  }
  /** Each layer's stroke as a vector shape (Figma's Outline stroke). */
  outlineStroke(): Figuery { return this.pushStack((nodes) => nodes.map((n) => { const out = n.outlineStroke(); return out ? this._scope.make(out) : null })) }
  /** Replaces text in text layers (a string or a /regex/), keeping the rest as it is. */
  replaceText(find: string | RegExp, replacement: string): Figuery {
    return this._apply('replaceText', async (node) => {
      for (const t of node.type === 'TEXT' ? [node] : 'findAll' in node ? node.findAll((n: any) => n.type === 'TEXT') : []) {
        const next = t.characters.replace(find, replacement)
        if (next !== t.characters) await setText(this._scope, t, next)
      }
    })
  }
  /** Figma's CSS for the first layer, as { property: value }. */
  cssCode(): Promise<Record<string, string>> { return this._read(async (nodes) => (nodes[0] ? nodes[0].getCSSAsync() : {})) }

  // ── Dev Mode ──

  /** annotate('**Tap** opens the cart', { category: 'Interaction', props: ['width', 'fills'] }). annotate(null) clears. */
  annotate(text: string | null, options: { category?: string; props?: string[] } = {}): Figuery {
    return this._apply('annotate', async (node) => {
      if (!('annotations' in node)) fail(`a ${KINDS[node.type] || node.type} can't have annotations`, '')
      if (text === null) return this._scope.set(node, 'annotations', [])
      let categoryId: string | undefined
      if (options.category && figma.annotations) {
        const categories = await figma.annotations.getAnnotationCategoriesAsync()
        const found = categories.find((c: any) => slug(c.label) === slug(options.category!)) || await figma.annotations.addAnnotationCategoryAsync({ label: options.category, color: 'blue' })
        categoryId = found.id
      }
      const note: any = { labelMarkdown: text }
      if (categoryId) note.categoryId = categoryId
      if (options.props) note.properties = options.props.map((type) => ({ type }))
      this._scope.set(node, 'annotations', [...(node.annotations || []), note])
    })
  }
  /** devStatus('ready' | 'completed' | null) on top-level frames, sections and components. */
  devStatus(status: 'ready' | 'completed' | null): Figuery {
    return this._apply('devStatus', (node) => {
      // Figma marks only what sits on a page or in a section: a screen, not a layer inside one.
      if (!node.parent || (node.parent.type !== 'PAGE' && node.parent.type !== 'SECTION')) fail(`#${node.id} is inside another layer`, 'Mark the screen (a frame on the page or in a section) ready for dev, not a layer in it.')
      this._scope.set(node, 'devStatus', status ? { type: status === 'ready' ? 'READY_FOR_DEV' : 'COMPLETED' } : null)
    })
  }
}

/** Part of a text layer: .range(0, 5).css({ 'font-weight': 700 }), .range(0, 5).text() reads it. */
export class TextRange {
  constructor(private owner: Figuery, private start: number, private end?: number) {}
  /** Styles the range, in .set()'s words: .range(0, 5).set({ fontWeight: 700, color: '#f00', link: 'https://…' }). */
  set(values: Record<string, unknown>): Figuery { return this.css(values) }
  css(values: Record<string, unknown>): Figuery {
    return this.owner._apply('range', async (node) => {
      if (node.type !== 'TEXT') return
      const end = this.end ?? node.characters.length
      await loadFontsIn(node)
      for (const raw of Object.keys(values)) {
        const key = normalKey(raw)
        const v = values[raw]
        if (key === 'fill' || key === 'color') node.setRangeFills(this.start, end, (await paintsFor(v)).paints || [])
        else if (key === 'font-size') node.setRangeFontSize(this.start, end, px(v))
        else if (key === 'font-weight' || key === 'font-family' || key === 'font-style') {
          const now = node.getRangeFontName(this.start, end)
          const family = key === 'font-family' ? String(v) : now === figma.mixed ? node.getRangeFontName(this.start, this.start + 1).family : now.family
          const style = key === 'font-family' ? (now === figma.mixed ? 'Regular' : now.style) : await fontStyleFor(family, key === 'font-style' ? 400 : v as any, key === 'font-style' && v === 'italic')
          node.setRangeFontName(this.start, end, await fontOrFallback({ family, style }))
        } else if (key === 'text-decoration') node.setRangeTextDecoration(this.start, end, String(v).toUpperCase() === 'LINE-THROUGH' ? 'STRIKETHROUGH' : String(v).toUpperCase())
        else if (key === 'text-case') node.setRangeTextCase(this.start, end, textCase(v))
        else if (key === 'letter-spacing') node.setRangeLetterSpacing(this.start, end, spacing(v))
        else if (key === 'line-height') node.setRangeLineHeight(this.start, end, lineHeight(v))
        else if (key === 'link' || key === 'href') node.setRangeHyperlink(this.start, end, v ? { type: 'URL', value: String(v) } : null)
        else if (key === 'text-style') node.setRangeTextStyleIdAsync ? await node.setRangeTextStyleIdAsync(this.start, end, (await styleFor(String(v), 'TEXT')).id) : node.setRangeTextStyleId(this.start, end, (await styleFor(String(v), 'TEXT')).id)
        else fail(`a text range has no "${raw}"`, 'Ranges take fill, font-size, font-weight, font-family, font-style, text-decoration, text-case, letter-spacing, line-height, link, text-style.')
      }
      this.owner._scope.changed.add(node)
    })
  }
  text(): Promise<string> { return this.owner._read((nodes) => (nodes[0] && nodes[0].type === 'TEXT' ? nodes[0].characters.slice(this.start, this.end) : '')) }
}

// ── The pieces the methods share ──

const TEXT_FIELDS = new Set(['characters', 'fontSize', 'fontName', 'lineHeight', 'letterSpacing', 'textCase', 'textDecoration', 'textAlignHorizontal', 'textAlignVertical', 'textAutoResize', 'paragraphSpacing', 'paragraphIndent', 'textTruncation', 'maxLines'])

async function setText(s: Scope, node: any, value: string): Promise<void> {
  await loadFontsIn(node)
  // A property drives this text: Figma ignores the edit, so the property gets it.
  const driver = node.componentPropertyReferences && node.componentPropertyReferences.characters
  if (driver) {
    for (let up = node.parent; up; up = up.parent) {
      if (up.type === 'INSTANCE' && driver in propsOf(up)) return setProps(s, up, { [driver]: value })
    }
  }
  s.set(node, 'characters', value)
}

function setProps(s: Scope, node: any, change: Record<string, unknown>): void {
  const props = propsOf(node)
  const old: Record<string, unknown> = {}
  for (const key of Object.keys(change)) if (props[key]) old[key] = props[key].value
  node.setProperties(change)
  s.did(node, () => { try { node.setProperties(old) } catch (error) { /* gone */ } })
}

/** Properties by readable name (and "Nested/Prop" for an instance inside), values converted to what each type takes. */
async function setReadableProps(s: Scope, node: any, values: Record<string, unknown>): Promise<void> {
  // Variants first, on their own: switching one replaces the layers inside the instance, so its
  // texts and booleans are then set (and their fonts loaded) on the new layers, not the old ones.
  const variants: Record<string, unknown> = {}
  const rest: Record<string, unknown> = {}
  for (const name of Object.keys(values)) {
    const found = propOf(node, name)
    if (found && found.owner === node && found.type === 'VARIANT') variants[name] = values[name]
    else rest[name] = values[name]
  }
  if (Object.keys(variants).length && Object.keys(rest).length) {
    await setReadablePropsNow(s, node, variants)
    return setReadablePropsNow(s, node, rest)
  }
  return setReadablePropsNow(s, node, values)
}

/** A property by readable name ("Nested/Prop" for an instance inside), without failing: its owner, key and type. */
function propOf(node: any, name: string): { owner: any; key: string; type: string } | null {
  let owner = node
  const slash = name.lastIndexOf('/')
  const prop = slash > 0 ? name.slice(slash + 1) : name
  if (slash > 0) {
    for (const part of name.slice(0, slash).split('/')) {
      owner = findOneIn(owner, (n: any) => n.type === 'INSTANCE' && (n.name === part || slug(n.name) === slug(part)))
      if (!owner) return null
    }
  }
  const props = propsOf(owner)
  const key = Object.keys(props).find((k) => k === prop) || Object.keys(props).find((k) => readable(k) === prop) || Object.keys(props).find((k) => slug(readable(k)) === slug(prop))
  return key ? { owner, key, type: props[key].type } : null
}

async function setReadablePropsNow(s: Scope, node: any, values: Record<string, unknown>): Promise<void> {
  const change: Record<string, unknown> = {}
  for (const name of Object.keys(values)) {
    let owner = node
    let prop = name
    const slash = name.lastIndexOf('/')
    if (slash > 0) {
      const path = name.slice(0, slash).split('/')
      prop = name.slice(slash + 1)
      for (const part of path) {
        const next = findOneIn(owner, (n: any) => n.type === 'INSTANCE' && (n.name === part || slug(n.name) === slug(part)))
        if (!next) fail(`no instance "${part}" inside "${owner.name}"`, `Instances inside: ${(owner.findAll ? owner.findAll((n: any) => n.type === 'INSTANCE') : []).slice(0, 8).map((n: any) => n.name).join(', ')}.`)
        owner = next
      }
    }
    const props = propsOf(owner)
    const key = Object.keys(props).find((k) => k === prop) || Object.keys(props).find((k) => readable(k) === prop) || Object.keys(props).find((k) => slug(readable(k)) === slug(prop))
    if (!key) {
      fail(`"${owner.name}" has no property "${prop}"`, `It has: ${Object.keys(props).map(readable).join(', ') || '(none)'}. For a layer inside it, use .find(…).text() or .set().`)
      continue
    }
    const type = props[key].type
    let v = values[name]
    if (type === 'BOOLEAN') v = v === true || v === 'true' || v === 1
    else if (type === 'TEXT') v = String(v)
    else if (type === 'INSTANCE_SWAP') v = (await componentFor(v)).id
    else if (type === 'VARIANT') {
      const main = syncMain(owner)
      const options: string[] = main && main.parent && main.parent.componentPropertyDefinitions ? main.parent.componentPropertyDefinitions[key].variantOptions || [] : []
      // Exactly, else by its stem ("Disabled" for "Disable", "Active" for "Activated"): one option only.
      const want = slug(String(v))
      const stem = (x: string) => x.replace(/(d|ed|ing|s)$/, '')
      const near = options.filter((o) => { const have = slug(o); return have.startsWith(want) || want.startsWith(have) || stem(have) === stem(want) })
      v = options.find((o) => slug(o) === want) || (near.length === 1 ? near[0] : '') || String(v)
      if (!options.includes(String(v)) && options.length) fail(`"${owner.name}" has no ${readable(key)} "${values[name]}"`, `Its ${readable(key)} options: ${options.join(', ')}.`)
    }
    if (type === 'TEXT') await loadFontsIn(owner)
    if (owner === node) change[key] = v
    else setProps(s, owner, { [key]: v })
  }
  if (Object.keys(change).length) {
    try { setProps(s, node, change) } catch (error: any) { fail(`couldn't set ${Object.keys(change).map(readable).join(', ')} on "${node.name}": ${error.message || error}`, 'Check the values with .propDefs().') }
  }
}

async function paintsFor(value: unknown): Promise<{ paints?: any[]; style?: any; variable?: any }> {
  if (value === null || value === 'none' || value === 'transparent' || value === false) return { paints: [] }
  if (Array.isArray(value)) return { paints: value }
  if (value && typeof value === 'object' && 'type' in (value as any)) return { paints: [value] }
  const color = parseColor(value)
  if (color) return { paints: [solid(color)] }
  const text = String(value).trim()
  if (text.startsWith('$') || text.startsWith('var(')) {
    const variable = await variableFor(text)
    return { variable, paints: [figma.variables.setBoundVariableForPaint(solid({ r: 0, g: 0, b: 0, a: 1 }), 'color', variable)] }
  }
  const grad = gradient(text)
  if (grad) return { paints: [grad] }
  if (/^url\(/.test(text)) {
    const image = await figma.createImageAsync(text.slice(4, -1).replace(/^["']|["']$/g, ''))
    return { paints: [{ type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }] }
  }
  return { style: await styleFor(text, 'PAINT') }
}

async function setPaint(s: Scope, node: any, list: 'fills' | 'strokes', value: unknown): Promise<void> {
  if (!(list in node)) fail(`a ${KINDS[node.type] || node.type} has no ${list}`, '')
  const { paints, style } = await paintsFor(value)
  if (style) {
    const field = list === 'fills' ? 'fillStyleId' : 'strokeStyleId'
    const old = node[field]
    await (list === 'fills' ? node.setFillStyleIdAsync(style.id) : node.setStrokeStyleIdAsync(style.id))
    s.did(node, async () => { try { await (list === 'fills' ? node.setFillStyleIdAsync(old || '') : node.setStrokeStyleIdAsync(old || '')) } catch (error) { /* gone */ } })
    return
  }
  // A text layer's fill applies to all of it, mixed ranges included.
  if (node.type === 'TEXT') await loadFontsIn(node)
  s.set(node, list, paints)
}

const BIND_FIELDS: Record<string, string[]> = {
  radius: ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'],
  gap: ['itemSpacing'], 'row-gap': ['counterAxisSpacing'],
  padding: ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'],
  'padding-x': ['paddingLeft', 'paddingRight'], 'padding-y': ['paddingTop', 'paddingBottom'],
  'padding-top': ['paddingTop'], 'padding-right': ['paddingRight'], 'padding-bottom': ['paddingBottom'], 'padding-left': ['paddingLeft'],
  width: ['width'], height: ['height'], 'min-width': ['minWidth'], 'max-width': ['maxWidth'], 'min-height': ['minHeight'], 'max-height': ['maxHeight'],
  opacity: ['opacity'], 'font-size': ['fontSize'], 'font-family': ['fontFamily'], 'font-weight': ['fontWeight'], 'line-height': ['lineHeight'], 'letter-spacing': ['letterSpacing'],
  'stroke-width': ['strokeWeight'], visible: ['visible'], text: ['characters'],
}

async function bindVariable(s: Scope, node: any, key: string, name: unknown): Promise<void> {
  const variable = await variableFor(name)
  if (key === 'fill' || key === 'stroke' || key === 'color') {
    const list = key === 'stroke' ? 'strokes' : 'fills'
    const paints = Array.isArray(node[list]) && node[list].length ? node[list] : [solid({ r: 0, g: 0, b: 0, a: 1 })]
    if (node.type === 'TEXT') await loadFontsIn(node)
    // A bound paint is a new paint: the list is set again.
    s.set(node, list, paints.map((p: any) => (p.type === 'SOLID' ? figma.variables.setBoundVariableForPaint(p, 'color', variable) : p)))
    return
  }
  if (key === 'shadow' || key === 'effect') {
    s.set(node, 'effects', node.effects.map((e: any) => figma.variables.setBoundVariableForEffect(e, 'color', variable)))
    return
  }
  const fields = BIND_FIELDS[key]
  if (!fields) fail(`can't bind "${key}"`, `Bindable: fill, stroke, ${Object.keys(BIND_FIELDS).join(', ')}.`)
  if (node.type === 'TEXT') await loadFontsIn(node)
  for (const field of fields) {
    if (!(field in node) && field !== 'fontFamily' && field !== 'fontWeight') continue
    const old = node.boundVariables && node.boundVariables[field]
    node.setBoundVariable(field, variable)
    s.did(node, async () => { node.setBoundVariable(field, old && old.id ? await figma.variables.getVariableByIdAsync(old.id) : null) })
  }
}

/** A local variable by name (in a collection, when given), else a failure naming the closest. */
async function localVariable(name: string, collection?: string): Promise<any> {
  let all = await figma.variables.getLocalVariablesAsync()
  if (collection) {
    const c = await collectionFor(collection)
    all = all.filter((v: any) => v.variableCollectionId === c.id)
  }
  const found = all.find((v: any) => v.name === name) || all.find((v: any) => slug(v.name) === slug(name))
  if (!found) {
    const near = closest(all.map((v: any) => v.name), name)
    fail(`no variable "${name}"${collection ? ` in ${collection}` : ''}`, near.length ? `Close ones: ${near.join(', ')}.` : 'List them with await $.variables().')
  }
  return found
}

/** A collection's mode by name, else a failure naming its modes. */
function modeIn(collection: any, name: string): any {
  const found = collection.modes.find((m: any) => m.name === name) || collection.modes.find((m: any) => slug(m.name) === slug(name))
  if (!found) fail(`"${collection.name}" has no mode "${name}"`, `Its modes: ${collection.modes.map((m: any) => m.name).join(', ')}.`)
  return found
}

/** A local style by name (of a type, when given), else a failure naming the closest. */
async function localStyle(name: string, type?: string): Promise<any> {
  const all = [
    ...await figma.getLocalPaintStylesAsync(), ...await figma.getLocalTextStylesAsync(), ...await figma.getLocalEffectStylesAsync(),
    ...(figma.getLocalGridStylesAsync ? await figma.getLocalGridStylesAsync() : []),
  ].filter((style: any) => !type || style.type === type)
  const found = all.find((style: any) => style.name === name) || all.find((style: any) => slug(style.name) === slug(name))
  if (!found) {
    const near = closest(all.map((style: any) => style.name), name)
    fail(`no style "${name}"`, near.length ? `Close ones: ${near.join(', ')}.` : 'List them with await $.styles().')
  }
  return found
}

/** Variable scopes by designer words ("fill", "text-fill", "gap", "radius") or Figma's own (ALL_FILLS). */
const SCOPES: Record<string, string> = {
  all: 'ALL_SCOPES', fill: 'ALL_FILLS', fills: 'ALL_FILLS', 'frame-fill': 'FRAME_FILL', 'shape-fill': 'SHAPE_FILL', 'text-fill': 'TEXT_FILL',
  stroke: 'STROKE_COLOR', 'stroke-color': 'STROKE_COLOR', effect: 'EFFECT_COLOR', 'effect-color': 'EFFECT_COLOR',
  radius: 'CORNER_RADIUS', 'corner-radius': 'CORNER_RADIUS', size: 'WIDTH_HEIGHT', 'width-height': 'WIDTH_HEIGHT', gap: 'GAP', spacing: 'GAP',
  'stroke-width': 'STROKE_FLOAT', 'effect-size': 'EFFECT_FLOAT', opacity: 'OPACITY', text: 'TEXT_CONTENT', 'text-content': 'TEXT_CONTENT',
  'font-family': 'FONT_FAMILY', 'font-style': 'FONT_STYLE', 'font-weight': 'FONT_WEIGHT', 'font-size': 'FONT_SIZE', 'line-height': 'LINE_HEIGHT',
  'letter-spacing': 'LETTER_SPACING', 'paragraph-spacing': 'PARAGRAPH_SPACING', 'paragraph-indent': 'PARAGRAPH_INDENT',
}
function scopeOf(word: string): string {
  const upper = String(word).trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (Object.values(SCOPES).includes(upper)) return upper
  const found = SCOPES[slug(word)]
  if (!found) fail(`no scope "${word}"`, `Scopes: ${Object.keys(SCOPES).join(', ')}.`)
  return found
}

/** A variable's settings beside its values. */
export interface VariableOptions {
  /** The "how to use" text in Figma's Variables panel. */
  description?: string
  /** Where it can be picked: 'fill', 'text-fill', 'stroke', 'gap', 'radius', 'font-size'… or Figma's names. */
  scopes?: string[]
  /** What developers see in Dev Mode, per platform. */
  code?: { web?: string; ios?: string; android?: string }
  /** Kept out of the published library. */
  hidden?: boolean
}

async function collectionFor(name: string): Promise<any> {
  const all = await figma.variables.getLocalVariableCollectionsAsync()
  const found = all.find((c: any) => c.name === name) || all.find((c: any) => slug(c.name) === slug(name))
  if (!found) fail(`no collection "${name}"`, `Collections: ${all.map((c: any) => c.name).join(', ') || '(none)'}.`)
  return found
}

async function applyStyle(s: Scope, node: any, type: 'TEXT' | 'PAINT' | 'STROKE' | 'EFFECT' | 'GRID', name: string): Promise<void> {
  const style = await styleFor(name, type === 'STROKE' ? 'PAINT' : type)
  const setter = { TEXT: 'setTextStyleIdAsync', PAINT: 'setFillStyleIdAsync', STROKE: 'setStrokeStyleIdAsync', EFFECT: 'setEffectStyleIdAsync', GRID: 'setGridStyleIdAsync' }[type]
  const field = { TEXT: 'textStyleId', PAINT: 'fillStyleId', STROKE: 'strokeStyleId', EFFECT: 'effectStyleId', GRID: 'gridStyleId' }[type]
  if (type === 'TEXT') {
    if (node.type !== 'TEXT') fail(`#${node.id} isn't text`, 'textStyle() is for text layers: .find("text").textStyle(…).')
    await loadFontsIn(node)
    try {
      await loadFont(style.fontName)
    } catch (error) {
      // Figma can't apply a text style whose font it can't load: the text keeps its own look.
      s.warnings.push(`text style "${name}" not applied: its font "${style.fontName.family} ${style.fontName.style}" can't be loaded in Figma here`)
      return
    }
  }
  const old = node[field]
  await node[setter](style.id)
  s.did(node, async () => { try { await node[setter](old || '') } catch (error) { /* gone */ } })
}

async function setReactions(s: Scope, node: any, value: any[]): Promise<void> {
  if (!('reactions' in node)) fail(`a ${KINDS[node.type] || node.type} can't have interactions`, '')
  const old = node.reactions
  await node.setReactionsAsync(value)
  s.did(node, () => node.setReactionsAsync(old))
}

const textCase = (v: unknown) => ({ uppercase: 'UPPER', upper: 'UPPER', lowercase: 'LOWER', lower: 'LOWER', capitalize: 'TITLE', title: 'TITLE', none: 'ORIGINAL', 'small-caps': 'SMALL_CAPS' } as Record<string, string>)[String(v).toLowerCase()] || 'ORIGINAL'
const spacing = (v: unknown) => (String(v).endsWith('%') ? { unit: 'PERCENT', value: parseFloat(String(v)) } : String(v).endsWith('em') ? { unit: 'PERCENT', value: parseFloat(String(v)) * 100 } : { unit: 'PIXELS', value: px(v) })
const lineHeight = (v: unknown) => (v === 'auto' || v === 'normal' ? { unit: 'AUTO' } : String(v).endsWith('%') ? { unit: 'PERCENT', value: parseFloat(String(v)) } : typeof v === 'number' && v < 4 ? { unit: 'PERCENT', value: v * 100 } : { unit: 'PIXELS', value: px(v) })

/** A layer's sizing, held until it's in its parent (fill and hug only exist there). */
const PENDING = new WeakMap<any, { w?: string; h?: string }>()

function applyPending(node: any, host?: any): void {
  const want = PENDING.get(node)
  if (!want || !node.parent || node.parent.type === 'PAGE') return
  const parent = host || node.parent
  const auto = 'layoutMode' in parent && parent.layoutMode !== 'NONE' && node.layoutPositioning !== 'ABSOLUTE'
  if (want.w) { if (want.w === 'fill' && !auto) node.resize(parent.width, node.height); else try { node.layoutSizingHorizontal = want.w === 'fill' ? 'FILL' : 'HUG' } catch (error) { /* not here */ } }
  if (want.h) { if (want.h === 'fill' && !auto) node.resize(node.width, parent.height); else try { node.layoutSizingVertical = want.h === 'fill' ? 'FILL' : 'HUG' } catch (error) { /* not here */ } }
  PENDING.delete(node)
}

/** Moves a layer (by `put`), remembering where it was. */
function moveNode(s: Scope, node: any, put: () => void): void {
  const parent = node.parent
  const index = parent ? parent.children.indexOf(node) : -1
  put()
  if (parent && !s.made.has(node)) s.did(node, () => { try { parent.insertChild(Math.min(index, parent.children.length), node) } catch (error) { /* gone */ } })
}

/** The new layer takes the old one's place: position, size and sizing in its parent. */
function keepPlace(old: any, node: any): void {
  node.x = old.x
  node.y = old.y
  for (const key of ['layoutPositioning', 'layoutAlign', 'layoutGrow']) { try { if (key in old) node[key] = old[key] } catch (error) { /* not in this parent */ } }
  try { node.resize(old.width, old.height) } catch (error) { /* a fixed-size component */ }
  for (const key of ['layoutSizingHorizontal', 'layoutSizingVertical']) { try { if (key in old) node[key] = old[key] } catch (error) { /* hug isn't allowed here */ } }
}

/** A copy of `node` to its right, past anything in the way on the same row. */
export function copyBeside(node: any, gap = 120): any {
  const copy = node.clone()
  pairCopy(node, copy)
  let right = node.x + node.width
  for (const kid of node.parent ? node.parent.children : []) {
    if (kid === node || kid === copy || typeof kid.x !== 'number') continue
    const overlaps = kid.y < node.y + node.height && kid.y + kid.height > node.y
    if (overlaps && kid.x >= node.x && kid.x + kid.width > right) right = kid.x + kid.width
  }
  copy.x = right + gap
  copy.y = node.y
  return copy
}

/** Lays a set's variants out in a grid and sizes the set to fit (combineAsVariants piles them at 0,0). */
export function gridVariants(set: any): void {
  const kids = set.children
  if (!kids.length) return
  const perRow = kids.length > 4 ? Math.ceil(Math.sqrt(kids.length)) : kids.length
  const w = Math.max(...kids.map((kid: any) => kid.width))
  const h = Math.max(...kids.map((kid: any) => kid.height))
  const gap = 24
  const pad = 40
  kids.forEach((kid: any, i: number) => {
    kid.x = pad + (i % perRow) * (w + gap)
    kid.y = pad + Math.floor(i / perRow) * (h + gap)
  })
  const rows = Math.ceil(kids.length / perRow)
  set.resizeWithoutConstraints(pad * 2 + perRow * w + (perRow - 1) * gap, pad * 2 + rows * h + (rows - 1) * gap)
}

function readCss(node: any, key: string): unknown {
  switch (key) {
    case 'fill': case 'color': return syncPaint(node.fills)
    case 'stroke': return syncPaint(node.strokes)
    case 'stroke-width': return node.strokeWeight
    case 'radius': return node.cornerRadius === figma.mixed ? [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius] : node.cornerRadius
    case 'width': return node.layoutSizingHorizontal === 'FILL' ? 'fill' : node.layoutSizingHorizontal === 'HUG' ? 'hug' : node.width
    case 'height': return node.layoutSizingVertical === 'FILL' ? 'fill' : node.layoutSizingVertical === 'HUG' ? 'hug' : node.height
    case 'direction': return { HORIZONTAL: 'horizontal', VERTICAL: 'vertical', NONE: 'none', GRID: 'grid' }[node.layoutMode as string]
    case 'gap': return node.itemSpacing
    case 'padding': return [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft]
    case 'font-size': return node.fontSize
    case 'font-family': return node.fontName && node.fontName !== figma.mixed ? node.fontName.family : undefined
    case 'font-weight': case 'font-style': return node.fontName && node.fontName !== figma.mixed ? node.fontName.style : undefined
    case 'text-align': return String(node.textAlignHorizontal || '').toLowerCase()
    case 'position': return node.layoutPositioning === 'ABSOLUTE' ? 'absolute' : 'auto'
    case 'visible': return node.visible
    default: return node[key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())]
  }
}

/** Designer values onto a layer, in the order Figma needs: layout, then size, then sizing (in the parent), then the rest. */
async function setCss(s: Scope, node: any, values: Record<string, unknown>): Promise<void> {
  const v = { ...values }
  for (const key of Object.keys(v)) if (v[key] === undefined) delete v[key]
  const take = (key: string) => { const value = v[key]; delete v[key]; return value }
  // Bound values: "$space/4" on a number field binds the variable.
  for (const key of Object.keys(v)) {
    if (typeof v[key] === 'string' && (v[key] as string).startsWith('$') && key !== 'fill' && key !== 'stroke' && key !== 'color') {
      await bindVariable(s, node, key, take(key))
    }
  }
  const isText = node.type === 'TEXT'
  if (isText && Object.keys(v).some((k) => k.startsWith('font') || k.startsWith('text') || k.startsWith('line') || k.startsWith('letter') || k === 'color' || k === 'fill' || k === 'width')) await loadFontsIn(node)

  // 1. Layout.
  const dir = take('direction')
  if (dir !== undefined) {
    if (!('layoutMode' in node)) fail(`a ${KINDS[node.type] || node.type} can't have auto layout`, "Wrap it: .wrap({ direction: 'horizontal' }).")
    const d = String(dir).toLowerCase()
    s.set(node, 'layoutMode', d === 'none' ? 'NONE' : d === 'grid' ? 'GRID' : d.startsWith('row') || d.startsWith('h') ? 'HORIZONTAL' : 'VERTICAL')
  }
  const auto = () => 'layoutMode' in node && node.layoutMode !== 'NONE'
  const gap = take('gap')
  if (gap !== undefined) {
    if (!auto()) fail(`#${node.id} has no auto layout for a gap`, "Set direction first: .set({ direction: 'vertical', gap: 8 }).")
    if (gap === 'auto') s.set(node, 'primaryAxisAlignItems', 'SPACE_BETWEEN')
    else s.set(node, 'itemSpacing', px(gap))
  }
  const rowGap = take('row-gap')
  if (rowGap !== undefined) s.set(node, 'counterAxisSpacing', px(rowGap))
  const padding = take('padding')
  if (padding !== undefined) {
    const [t, r, b, l] = boxValues(padding)
    s.set(node, 'paddingTop', t); s.set(node, 'paddingRight', r); s.set(node, 'paddingBottom', b); s.set(node, 'paddingLeft', l)
  }
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const value = take(`padding-${side}`)
    if (value !== undefined) s.set(node, `padding${side[0].toUpperCase()}${side.slice(1)}`, px(value))
  }
  const px2 = take('padding-x')
  if (px2 !== undefined) { s.set(node, 'paddingLeft', px(px2)); s.set(node, 'paddingRight', px(px2)) }
  const py = take('padding-y')
  if (py !== undefined) { s.set(node, 'paddingTop', px(py)); s.set(node, 'paddingBottom', px(py)) }
  const align = take('align')
  if (align !== undefined) {
    const a = String(align).toLowerCase()
    const [vert, horiz] = a === 'center' || a === 'middle' ? ['middle', 'center'] : a.includes('-') ? a.split('-') : [a, a]
    const vertical = node.layoutMode === 'VERTICAL'
    if (node.primaryAxisAlignItems !== 'SPACE_BETWEEN' || gap !== 'auto') s.set(node, 'primaryAxisAlignItems', ALIGN[vertical ? vert : horiz] || 'MIN')
    s.set(node, 'counterAxisAlignItems', ALIGN[vertical ? horiz : vert] || 'MIN')
  }
  const justify = take('justify')
  if (justify !== undefined) s.set(node, 'primaryAxisAlignItems', ALIGN[String(justify).toLowerCase()] || 'MIN')
  const alignItems = take('align-items')
  if (alignItems !== undefined) s.set(node, 'counterAxisAlignItems', ALIGN[String(alignItems).toLowerCase()] || 'MIN')
  const wrap = take('wrap')
  if (wrap !== undefined) s.set(node, 'layoutWrap', wrap === true || wrap === 'wrap' || wrap === 'true' ? 'WRAP' : 'NO_WRAP')
  const position = take('position')
  if (position !== undefined) s.set(node, 'layoutPositioning', String(position).toLowerCase() === 'absolute' ? 'ABSOLUTE' : 'AUTO')

  // 2. Size, then sizing in the parent (resize resets it).
  const w = take('width')
  const h = take('height')
  if (typeof w === 'number' || typeof h === 'number' || (typeof w === 'string' && /^\d/.test(w)) || (typeof h === 'string' && /^\d/.test(h))) {
    const nw = typeof w === 'number' || (typeof w === 'string' && /^\d/.test(w)) ? px(w) : node.width
    const nh = typeof h === 'number' || (typeof h === 'string' && /^\d/.test(h)) ? px(h) : node.height
    if (isText && nw !== node.width && node.textAutoResize === 'WIDTH_AND_HEIGHT') s.set(node, 'textAutoResize', 'HEIGHT')
    const old = { w: node.width, h: node.height }
    const sizing = { h: node.layoutSizingHorizontal, v: node.layoutSizingVertical }
    node.resize(Math.max(0.01, nw), Math.max(0.01, isText && typeof h !== 'number' && node.textAutoResize === 'HEIGHT' ? node.height : nh))
    s.did(node, () => { node.resize(old.w, old.h); try { node.layoutSizingHorizontal = sizing.h; node.layoutSizingVertical = sizing.v } catch (error) { /* not in auto layout */ } })
  }
  const pending: { w?: string; h?: string } = {}
  for (const [axis, value] of [['w', w], ['h', h]] as Array<['w' | 'h', unknown]>) {
    if (value !== 'fill' && value !== 'hug' && value !== 'fixed') continue
    if (!node.parent || node.parent.type === 'PAGE') { if (value !== 'fixed') pending[axis] = value as string; continue }
    const field = axis === 'w' ? 'layoutSizingHorizontal' : 'layoutSizingVertical'
    const inAuto = 'layoutMode' in node.parent && node.parent.layoutMode !== 'NONE'
    if (value === 'fill' && !inAuto) { node.resize(axis === 'w' ? node.parent.width : node.width, axis === 'h' ? node.parent.height : node.height); continue }
    try { s.set(node, field, String(value).toUpperCase()) } catch (error: any) {
      fail(`#${node.id} can't ${value} ${axis === 'w' ? 'width' : 'height'}`, value === 'hug' ? 'Only auto-layout frames and text hug their content.' : 'Its parent needs auto layout to fill.')
    }
  }
  if (pending.w || pending.h) PENDING.set(node, pending)
  for (const [key, field] of [['min-width', 'minWidth'], ['max-width', 'maxWidth'], ['min-height', 'minHeight'], ['max-height', 'maxHeight']]) {
    const value = take(key)
    if (value !== undefined) s.set(node, field, value === null ? null : px(value))
  }
  const x = take('x')
  if (x !== undefined) s.set(node, 'x', px(x))
  const y = take('y')
  if (y !== undefined) s.set(node, 'y', px(y))
  const rotation = take('rotation')
  if (rotation !== undefined) s.set(node, 'rotation', px(rotation))

  // 3. Look.
  const fill = take('fill') ?? (isText ? take('color') : undefined) ?? take('color')
  if (fill !== undefined) await setPaint(s, node, 'fills', fill)
  const border = take('border')
  if (border !== undefined) {
    if (border === null || border === 'none') s.set(node, 'strokes', [])
    else {
      const parts = splitTop(String(border), ' ')
      const width = parts.find((p) => /^[\d.]+(px)?$/.test(p))
      const color = parts.find((p) => !/^[\d.]+(px)?$/.test(p) && !['solid', 'dashed', 'dotted', 'inside', 'outside', 'center'].includes(p))
      if (color) await setPaint(s, node, 'strokes', color)
      if (width) s.set(node, 'strokeWeight', px(width))
      if (parts.includes('dashed')) s.set(node, 'dashPattern', [4, 4])
      for (const a of ['inside', 'outside', 'center']) if (parts.includes(a)) s.set(node, 'strokeAlign', a.toUpperCase())
    }
  }
  const stroke = take('stroke')
  if (stroke !== undefined) await setPaint(s, node, 'strokes', stroke)
  const strokeWidth = take('stroke-width')
  if (strokeWidth !== undefined) s.set(node, 'strokeWeight', px(strokeWidth))
  const strokeAlign = take('stroke-align')
  if (strokeAlign !== undefined) s.set(node, 'strokeAlign', String(strokeAlign).toUpperCase())
  const dash = take('dash')
  if (dash !== undefined) s.set(node, 'dashPattern', Array.isArray(dash) ? dash : dash ? [4, 4] : [])
  const radius = take('radius')
  if (radius !== undefined) {
    if (!('cornerRadius' in node)) fail(`a ${KINDS[node.type] || node.type} has no corners`, '')
    const [tl, tr, br, bl] = boxValues(radius)
    if (tl === tr && tr === br && br === bl) s.set(node, 'cornerRadius', tl)
    else { s.set(node, 'topLeftRadius', tl); s.set(node, 'topRightRadius', tr); s.set(node, 'bottomRightRadius', br); s.set(node, 'bottomLeftRadius', bl) }
  }
  const smoothing = take('corner-smoothing')
  if (smoothing !== undefined) s.set(node, 'cornerSmoothing', px(smoothing))
  const opacity = take('opacity')
  if (opacity !== undefined) s.set(node, 'opacity', px(opacity) > 1 ? px(opacity) / 100 : px(opacity))
  const visible = take('visible') ?? take('visibility') ?? take('display')
  if (visible !== undefined) s.set(node, 'visible', !(visible === false || visible === 'none' || visible === 'hidden' || visible === 'false'))
  const overflow = take('overflow') ?? take('clip')
  if (overflow !== undefined) s.set(node, 'clipsContent', overflow === 'hidden' || overflow === true || overflow === 'clip')
  const blend = take('blend')
  if (blend !== undefined) s.set(node, 'blendMode', String(blend).toUpperCase().replace(/-/g, '_'))
  const effects: any[] = []
  let touchEffects = false
  for (const key of ['shadow', 'blur', 'background-blur']) {
    if (!(key in v)) continue
    touchEffects = true
    const value = take(key)
    if (value === null || value === 'none') continue
    if (key === 'shadow') {
      const text = String(value)
      if (!/\d/.test(text)) { await applyStyle(s, node, 'EFFECT', text); touchEffects = effects.length > 0; continue }
      effects.push(...shadows(text))
    } else effects.push({ type: key === 'blur' ? 'LAYER_BLUR' : 'BACKGROUND_BLUR', radius: px(value), visible: true })
  }
  if (touchEffects) s.set(node, 'effects', [...(node.effects || []).filter((e: any) => !effects.some((n) => n.type === e.type || (n.type.endsWith('SHADOW') && e.type.endsWith('SHADOW')))), ...effects])

  // 4. Text.
  const family = take('font-family')
  const weight = take('font-weight')
  const fontStyle = take('font-style')
  if (family !== undefined || weight !== undefined || fontStyle !== undefined) {
    if (!isText) {
      // On a frame or instance: its text layers.
      for (const t of 'findAll' in node ? node.findAll((n: any) => n.type === 'TEXT') : []) await setCss(s, t, { 'font-family': family, 'font-weight': weight, 'font-style': fontStyle })
    } else {
      const now = node.fontName === figma.mixed ? node.getRangeFontName(0, 1) : node.fontName
      const fam = family !== undefined ? String(family) : now.family
      const italic = fontStyle === 'italic' || (fontStyle === undefined && /italic/i.test(now.style))
      const style = await fontStyleFor(fam, weight !== undefined ? weight as any : styleWeight(now.style), italic)
      s.set(node, 'fontName', await fontOrFallback({ family: fam, style }))
    }
  }
  const textKeys: Array<[string, string, (x: unknown) => unknown]> = [
    ['font-size', 'fontSize', px],
    ['line-height', 'lineHeight', lineHeight],
    ['letter-spacing', 'letterSpacing', spacing],
    ['text-align', 'textAlignHorizontal', (x) => ({ left: 'LEFT', center: 'CENTER', right: 'RIGHT', justify: 'JUSTIFIED', justified: 'JUSTIFIED' } as Record<string, string>)[String(x)] || 'LEFT'],
    ['vertical-align', 'textAlignVertical', (x) => ({ top: 'TOP', middle: 'CENTER', center: 'CENTER', bottom: 'BOTTOM' } as Record<string, string>)[String(x)] || 'TOP'],
    ['text-case', 'textCase', textCase],
    ['text-decoration', 'textDecoration', (x) => (String(x) === 'line-through' ? 'STRIKETHROUGH' : String(x).toUpperCase())],
    ['text-resize', 'textAutoResize', (x) => ({ auto: 'WIDTH_AND_HEIGHT', width: 'WIDTH_AND_HEIGHT', height: 'HEIGHT', fixed: 'NONE', truncate: 'TRUNCATE' } as Record<string, string>)[String(x)] || 'HEIGHT'],
    ['paragraph-spacing', 'paragraphSpacing', px],
    ['max-lines', 'maxLines', (x) => (x === null ? null : Number(x))],
    ['truncate', 'textTruncation', (x) => (x ? 'ENDING' : 'DISABLED')],
  ]
  for (const [key, field, convert] of textKeys) {
    if (!(key in v)) continue
    const value = take(key)
    if (!isText) {
      for (const t of 'findAll' in node ? node.findAll((n: any) => n.type === 'TEXT') : []) await setCss(s, t, { [key]: value })
      continue
    }
    s.set(node, field, convert(value))
  }
  const textStyle = take('text-style')
  if (textStyle !== undefined) await applyStyle(s, node, 'TEXT', String(textStyle))
  const index = take('index')
  if (index !== undefined && node.parent) moveNode(s, node, () => node.parent.insertChild(Math.min(Number(index), node.parent.children.length - 1), node))

  const left = Object.keys(v)
  if (left.length) fail(`no setting "${left.join('", "')}"`, 'Known: fill, stroke, border, radius, opacity, width, height, direction, gap, padding, align, justify, wrap, position, shadow, blur, font-*, line-height, letter-spacing, text-*. Any other Figma property: .attr().')
}

function styleWeight(style: string): number {
  const s = style.replace(/\s*italic\s*/i, '').replace(/\s+/g, '')
  for (const w of Object.keys(WEIGHTS)) if (WEIGHTS[Number(w)].some((name) => name.replace(/\s+/g, '') === s)) return Number(w)
  return 400
}

// ── Making layers from input ──

const CREATE: Record<string, () => any> = {
  frame: () => figma.createFrame(), row: () => figma.createFrame(), col: () => figma.createFrame(), column: () => figma.createFrame(), stack: () => figma.createFrame(),
  text: () => figma.createText(), rect: () => figma.createRectangle(), rectangle: () => figma.createRectangle(), ellipse: () => figma.createEllipse(),
  line: () => figma.createLine(), polygon: () => figma.createPolygon(), star: () => figma.createStar(), vector: () => figma.createVector(),
  component: () => figma.createComponent(), section: () => figma.createSection(), img: () => figma.createRectangle(), image: () => figma.createRectangle(),
}

/** A tag that names a component: <Button Label="Pay"/>. Capitalised, and not one of the built-in tags. */
const isComponentTag = (type: string) => /^[A-Z]/.test(type) && !(type.toLowerCase() in CREATE) && type !== 'Instance' && type !== 'Svg'

/** The built-in builder: markup → layers, attributes as css (.gui's names: w, h, p, gap, align, fill, radius, value…). */
async function buildMarkup(s: Scope, markup: MarkupNode, parent: any | null): Promise<any> {
  const a = { ...markup.attrs }
  let node: any
  const componentTag = isComponentTag(markup.type)
  if (markup.type === 'instance' || componentTag) {
    const component = componentTag ? markup.type : a.component || a.ref
    delete a.component
    delete a.ref
    const variant: Record<string, string> = {}
    for (const key of Object.keys(a)) if (key.startsWith('variant.')) { variant[key.slice(8)] = a[key]; delete a[key] }
    node = (await componentFor(component, variant)).createInstance()
  } else if (markup.type === 'svg') {
    node = figma.createNodeFromSvg(`<svg${Object.entries(a).map(([k, v]) => ` ${k}="${v}"`).join('')}>${markup.text}</svg>`)
  } else {
    const create = CREATE[markup.type]
    if (!create) fail(`no <${markup.type}>`, `Tags: ${Object.keys(CREATE).join(', ')}, instance, svg.`)
    node = create()
  }
  s.make(node)
  if (parent) parent.appendChild(node)
  else figma.currentPage.appendChild(node)
  if (node.type === 'FRAME' && markup.type !== 'frame') {
    node.fills = []
    node.layoutMode = markup.type === 'row' ? 'HORIZONTAL' : 'VERTICAL'
    node.primaryAxisSizingMode = 'AUTO'
    node.counterAxisSizingMode = 'AUTO'
  }
  if (node.type === 'FRAME' && markup.type === 'frame' && !a.fill) node.fills = []
  if (a.name) { node.name = a.name; delete a.name }
  if (node.type === 'TEXT') {
    await loadFont(node.fontName)
    const value = a.value ?? markup.text
    delete a.value
    if (a['font-family'] || a['font-weight']) await setCss(s, node, { 'font-family': a['font-family'], 'font-weight': a['font-weight'] })
    delete a['font-family']
    delete a['font-weight']
    node.characters = value || ''
  }
  if ((markup.type === 'img' || markup.type === 'image') && a.src) {
    const image = await figma.createImageAsync(a.src)
    node.fills = [{ type: 'IMAGE', imageHash: image.hash, scaleMode: String(a.fit || 'fill').toUpperCase() }]
    delete a.src
    delete a.fit
  }
  const css: Record<string, unknown> = {}
  const props: Record<string, unknown> = {}
  for (const key of Object.keys(a)) {
    const value = /^-?\d+(\.\d+)?$/.test(a[key]) ? Number(a[key]) : a[key] === 'true' ? true : a[key] === 'false' ? false : a[key]
    const k = normalKey(key)
    if (node.type === 'INSTANCE' && !CSS_KNOWN.has(k)) props[key] = value
    else css[k] = value
  }
  if (Object.keys(props).length) await setReadableProps(s, node, props)
  if (Object.keys(css).length) await setCss(s, node, css)
  // <Button>Pay</Button>: the words go to the instance's text property.
  if (node.type === 'INSTANCE' && markup.text && !markup.children.length) {
    const own = propsOf(node)
    const key = Object.keys(own).find((k) => own[k].type === 'TEXT')
    if (!key) fail(`"${node.name}" has no text property for "${markup.text}"`, `Its properties: ${Object.keys(own).map(readable).join(', ') || 'none'}.`)
    setProps(s, node, { [key as string]: markup.text })
  }
  for (const child of markup.children) {
    const built = await buildMarkup(s, child, node)
    applyPending(built)
  }
  return node
}

const CSS_KNOWN = new Set(['fill', 'color', 'stroke', 'border', 'stroke-width', 'radius', 'opacity', 'width', 'height', 'x', 'y', 'direction', 'gap', 'padding', 'align', 'justify', 'wrap', 'position', 'shadow', 'blur', 'visible', 'rotation', 'min-width', 'max-width', 'min-height', 'max-height'])

async function resolveInput(s: Scope, input: unknown, filters?: Filters, parent: any | null = null): Promise<any[]> {
  if (input === undefined || input === null) return []
  if (input instanceof Figuery) return input._p
  if (Array.isArray(input)) return (await Promise.all(input.map((x) => resolveInput(s, x, filters, parent)))).flat()
  if (typeof input === 'object' && 'id' in (input as any) && 'type' in (input as any)) return [input]
  if (typeof input !== 'string') return fail(`can't find layers from ${typeof input}`, "Give a kind and filters ($('text', { name: 'Price*' })), an id ($('#12:34')), markup, or layers.")
  const text = input.trim()
  if (text.startsWith('<')) {
    const built = s.builder ? await s.builder(text, { parent }) : null
    if (built) { built.forEach((n) => s.make(n)); return built }
    const out: any[] = []
    for (const markup of parseMarkup(text)) out.push(await buildMarkup(s, markup, parent))
    return out
  }
  const f = { ...(filters || {}) }
  const within = f.within
  delete f.within
  // Ids: straight to them (inside the scope first, where a copy's layers stand for the original's).
  if (text.startsWith('#')) {
    const out: any[] = []
    const missing: string[] = []
    const roots = await scopeRoots(s, 'any', within)
    for (const raw of text.split(',').map((x) => x.trim())) {
      const id = raw.replace(/^#/, '')
      if (!ID.test(id)) fail(`"${raw}" isn't a layer id`, "Ids look like #12:34. Find by name with $('any', { name: '…' }).")
      const node = await resolveId(s, id, within === undefined ? [] : roots)
      if (node && test(node, 'any', f)) out.push(node)
      else if (!node) missing.push(raw)
    }
    // An id names one layer: one that isn't there stops the script here, not at a later step on nothing.
    if (missing.length) fail(`no layer ${missing.join(', ')}`, GONE_HINT + layersHere(roots))
    if (!out.length) s.warnings.push(`$("${text}") matched nothing`)
    return out
  }
  if (!(KIND_ALIAS[text] || KIND_ALIAS[text.toLowerCase()] || text in KIND_TYPES)) {
    fail(`"${text}" isn't a kind of layer`, `Find with $(kind, filters): $('text', { name: 'Price*' }), $('instance', { of: 'Button' }). Kinds: ${Object.keys(KIND_TYPES).join(', ')}.`)
  }
  const kind = kindOf(text)
  const out = search(await scopeRoots(s, kind, within), kind, f, true).filter((n) => !s.isRemoved(n))
  if (!out.length) s.warnings.push(`$(${describeSpec(kind, f)}) matched nothing`)
  return out
}

/** Where a search starts: `within`, else the scope's root (the screen, or the page); components and sets in the whole file. */
async function scopeRoots(s: Scope, kind: string, within: unknown): Promise<any[]> {
  if (within === 'selection') return [...figma.currentPage.selection]
  if (within === 'page') return [figma.currentPage]
  if (within === 'file' || (within === undefined && (kind === 'component' || kind === 'componentSet'))) {
    await figma.loadAllPagesAsync()
    return [...figma.root.children]
  }
  if (within === undefined) return [s.rootNode()]
  if (typeof within === 'string' && within.startsWith('#')) return resolveInput(s, within)
  return resolveInput(s, within)
}

/** How a search reads in a message: 'text', { name: "Price*" }. */
function describeSpec(kind: string, filters: Filters): string {
  const shown = Object.entries(filters).filter(([, v]) => typeof v !== 'function').map(([k, v]) => `${k}: ${v instanceof RegExp ? String(v) : JSON.stringify(v)}`)
  return `'${kind}'${shown.length ? `, { ${shown.join(', ')} }` : ''}`
}

// ── $ ──

export interface FigueryStatic {
  /** $(kind, filters), $('#12:34'), $(markup), $(layer | layers | collection). */
  (input?: unknown, filters?: Filters): Figuery
  fn: Figuery
  /** The layer selectors look in (a screen, say); the current page by default. */
  root(node?: unknown): any
  selection(): Figuery
  page(name?: string): Figuery
  /** A new instance (on the page until it's put somewhere): $.instance('Button', { variant: { Style: 'Primary' }, props: { Label: 'Pay' } }). */
  instance(component: unknown, options?: { variant?: Record<string, string>; props?: Record<string, unknown> }): Figuery
  /** A new layer: $.create('frame', { direction: 'column', gap: 8 }). */
  create(type: string, css?: Record<string, unknown>): Figuery
  /**
   * A new screen, placed to the right of everything on the page: a vertical auto layout frame, 390 wide and white
   * unless the options say otherwise. $.screen('Checkout', '<Header/><col gap="12" p="16"><Button Label="Pay"/></col>', { gap: 16 })
   */
  screen(name: string, content?: string, options?: Record<string, unknown>): Figuery
  component(spec: unknown, variant?: Record<string, string>): Promise<any>
  variable(name: string): Promise<any>
  style(name: string, type: 'TEXT' | 'PAINT' | 'EFFECT' | 'GRID'): Promise<any>
  /** The file's components, sets and their properties, one line each. */
  components(filter?: string): Promise<string>
  /** Variable collections, their modes and variables. */
  variables(filter?: string): Promise<string>
  /** Text, paint and effect styles. */
  styles(): Promise<string>
  /**
   * $.createVariable('Colors', 'brand/500', 'color', { Light: '#6c5ce7', Dark: '#a29bfe' }, { description, scopes: ['fill'], code: { web: 'var(--brand-500)' }, hidden }):
   * the collection and modes are made if missing; an existing variable is updated.
   */
  createVariable(collection: string, name: string, type: 'color' | 'number' | 'string' | 'boolean', values: Record<string, unknown> | unknown, options?: VariableOptions): Promise<any>
  /** $.createStyle('paint', 'Brand/Primary', '#6c5ce7') | ('text', 'Body/16', { 'font-family': 'Inter', 'font-size': 16 }) | ('effect', 'Shadow/md', '0 4 12 #0002'): one with that name is updated. */
  createStyle(type: 'paint' | 'text' | 'effect' | 'grid', name: string, value: unknown, options?: { description?: string }): Promise<any>
  /** $.renameVariable('lavender/1', 'brand/1', 'radix'?): the variable keeps its values and bindings. */
  renameVariable(name: string, newName: string, collection?: string): Promise<any>
  /** $.removeVariable('old/grey', 'Colors'?): gone when the script finishes (a failed script keeps it). */
  removeVariable(name: string, collection?: string): Promise<void>
  renameCollection(name: string, newName: string): Promise<any>
  /** The collection and all its variables. */
  removeCollection(name: string): Promise<void>
  renameMode(collection: string, mode: string, newName: string): Promise<any>
  removeMode(collection: string, mode: string): Promise<void>
  renameStyle(name: string, newName: string): Promise<any>
  /** Every variable whose name has `find` gets it replaced ('blue' → 'green'), in one collection when given. Resolves with how many. */
  renameVariables(find: string | RegExp, replace: string, collection?: string): Promise<number>
  /** Every local style whose name has `find` gets it replaced. Resolves with how many. */
  renameStyles(find: string | RegExp, replace: string): Promise<number>
  /** A new page, selected. */
  createPage(name: string): Figuery
  renamePage(name: string, newName: string): Promise<any>
  /** Removes a page (not the one you're on). */
  removePage(name: string): Promise<any>
  /** The fonts Figma can use here, a family a line with its styles; filtered by name. */
  fonts(filter?: string): Promise<string>
  removeStyle(name: string): Promise<void>
  /** Runs fn, then makes it one step in Figma's undo. */
  transaction<T>(fn: () => T | Promise<T>): Promise<T>
  extend(target: any, ...sources: any[]): any
  each<T>(list: T[], fn: (i: number, item: T) => any): T[]
  color(value: unknown): RGBA | null
  notify(message: string): void
  on(event: string, fn: (...args: any[]) => void): void
  /** Waits for everything queued; the first error (or null). */
  settle(): Promise<any>
  /** Undoes what the script did (atomic scopes): changes put back, new layers removed. */
  rollback(): Promise<void>
  /** Makes the script's removals final. */
  commit(): void
  /** What happened: made and changed layers, a log, warnings, the error. */
  report(): { made: string[]; changed: string[]; log: string[]; warnings: string[]; error: string | null; hint: string | null }
  readonly error: any
}

/** A fresh $: its own queue, root and journal. */
export function figuery(options: FigueryOptions = {}): FigueryStatic {
  const s = new Scope(options)
  const $ = ((input?: unknown, filters?: Filters) => new Figuery(s, s.enqueue(() => resolveInput(s, input, filters)), null, typeof input === 'string' ? input : '')) as FigueryStatic
  $.fn = Figuery.prototype
  ;($.fn as any).extend = (methods: Record<string, Function>) => Object.assign(Figuery.prototype, methods)
  $.root = (node?: unknown) => {
    if (node === undefined) return s.rootNode()
    s.enqueue(async () => { s.root = (await resolveInput(s, node))[0] || null; return [] })
    return $
  }
  $.selection = () => new Figuery(s, s.enqueue(() => [...figma.currentPage.selection]), null, ':selected')
  $.page = (name?: string) => new Figuery(s, s.enqueue(async () => {
    if (!name) return [figma.currentPage]
    const page = figma.root.children.find((p: any) => p.name === name || slug(p.name) === slug(name))
    if (!page) fail(`no page "${name}"`, `Pages: ${figma.root.children.map((p: any) => p.name).join(', ')}.`)
    await page.loadAsync()
    return [page]
  }), null)
  $.instance = (component, opts = {}) => new Figuery(s, s.enqueue(async () => {
    const node = s.make((await componentFor(component, opts.variant)).createInstance())
    if (opts.props) await setReadableProps(s, node, opts.props)
    return [node]
  }), null, 'instance')
  $.create = (type, css) => new Figuery(s, s.enqueue(async () => {
    const node = await buildMarkup(s, { type, attrs: {}, children: [], text: '' }, null)
    if (css) await setCss(s, node, Object.fromEntries(Object.entries(css).map(([k, v]) => [normalKey(k), v])))
    return [node]
  }), null, type)
  $.screen = (name, content, opts = {}) => new Figuery(s, s.enqueue(async () => {
    const page = figma.currentPage
    const others = page.children.filter((n: any) => !s.isRemoved(n) && 'width' in n)
    const attrs: Record<string, string> = { name, w: '390', fill: '#ffffff' }
    for (const key of Object.keys(opts)) attrs[key] = String(opts[key])
    const frame = await buildMarkup(s, { type: 'col', attrs, children: [], text: '' }, null)
    // Beside the selected screen, where the designer is looking (it comes after it); else right of everything.
    const selected = (figma.currentPage.selection || []).map((n: any) => { let top = n; while (top.parent && top.parent.type !== 'PAGE') top = top.parent; return top }).find((n: any) => n !== frame && 'width' in n)
    const row = selected ? others.filter((n: any) => n !== frame && n.y < selected.y + selected.height && n.y + n.height > selected.y && n.x >= selected.x) : []
    frame.x = selected ? Math.max(...[selected, ...row].map((n: any) => n.x + n.width)) + 120 : others.length ? Math.max(...others.map((n: any) => n.x + n.width)) + 120 : 0
    frame.y = selected ? selected.y : others.length ? Math.min(...others.map((n: any) => n.y)) : 0
    if (content) for (const built of await resolveInput(s, content, undefined, frame)) applyPending(built, frame)
    s.note(`screen "${name}" → #${frame.id}`)
    return [frame]
  }), null, 'screen')
  $.component = (spec, variant) => s.enqueue(() => componentFor(spec, variant))
  $.variable = (name) => s.enqueue(() => variableFor(name))
  $.style = (name, type) => s.enqueue(() => styleFor(name, type))
  $.components = (filter) => s.enqueue(async () => {
    await figma.loadAllPagesAsync()
    const want = (filter || '').toLowerCase()
    const lines: string[] = []
    for (const node of figma.root.findAllWithCriteria({ types: ['COMPONENT_SET', 'COMPONENT'] })) {
      if (node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET') continue
      if (want && !node.name.toLowerCase().includes(want)) continue
      let defs: any = {}
      try { defs = node.componentPropertyDefinitions || {} } catch (error) { defs = {} }
      const props = Object.keys(defs).map((k) => (defs[k].type === 'VARIANT' ? `${readable(k)}=${(defs[k].variantOptions || []).join('|')}` : `${readable(k)}:${defs[k].type.toLowerCase()}`))
      lines.push(`${node.type === 'COMPONENT_SET' ? 'set' : 'component'} "${node.name}" #${node.id}${props.length ? ` {${props.join(', ')}}` : ''}`)
    }
    return lines.join('\n') || '(no components)'
  })
  $.variables = (filter) => s.enqueue(async () => {
    const lines: string[] = []
    for (const c of await figma.variables.getLocalVariableCollectionsAsync()) {
      const names: string[] = []
      for (const id of c.variableIds) { const name = await variableName(id); if (!filter || name.includes(filter)) names.push(name) }
      if (names.length) lines.push(`${c.name} [${c.modes.map((m: any) => m.name).join(', ')}]: ${names.join(', ')}`)
    }
    return lines.join('\n') || '(no local variables)'
  })
  $.styles = () => s.enqueue(async () => [
    `text: ${(await figma.getLocalTextStylesAsync()).map((x: any) => x.name).join(', ') || '(none)'}`,
    `fill: ${(await figma.getLocalPaintStylesAsync()).map((x: any) => x.name).join(', ') || '(none)'}`,
    `effect: ${(await figma.getLocalEffectStylesAsync()).map((x: any) => x.name).join(', ') || '(none)'}`,
  ].join('\n'))
  // What a script makes or changes outside its layers (variables, styles) is undone too when it fails.
  const undoable = (undo: () => void | Promise<void>) => { if (s.atomic) s.undo.push(undo) }
  // A removal waits for commit, as a layer's does, so a failed script keeps what it would have removed.
  const removeLater = (remove: () => void) => {
    if (!s.atomic) { remove(); return }
    const entry = { removed: false, remove: () => { entry.removed = true; remove() } }
    s.removed.push(entry)
    s.undo.push(() => { s.removed.splice(s.removed.indexOf(entry), 1) })
  }
  /** Sets a field, and puts it back if the script fails. */
  const change = (target: any, field: string, value: unknown) => {
    const old = target[field]
    target[field] = value
    undoable(() => { try { target[field] = old } catch (error) { /* gone */ } })
  }
  $.createVariable = (collectionName, name, type, values, options = {}) => s.enqueue(async () => {
    const collections = await figma.variables.getLocalVariableCollectionsAsync()
    let collection = collections.find((c: any) => c.name === collectionName) || collections.find((c: any) => slug(c.name) === slug(collectionName))
    if (!collection) {
      const made = (collection = figma.variables.createVariableCollection(collectionName))
      undoable(() => { try { made.remove() } catch (error) { /* gone */ } })
    }
    const figmaType = ({ color: 'COLOR', number: 'FLOAT', float: 'FLOAT', string: 'STRING', boolean: 'BOOLEAN' } as Record<string, string>)[type] || 'STRING'
    const local = await figma.variables.getLocalVariablesAsync()
    let variable = local.find((v: any) => v.name === name && v.variableCollectionId === collection.id)
    if (!variable) {
      const made = (variable = figma.variables.createVariable(name, collection, figmaType))
      undoable(() => { try { made.remove() } catch (error) { /* gone */ } })
    }
    const byMode = values && typeof values === 'object' && !parseColor(values) ? values as Record<string, unknown> : { [collection.modes[0].name]: values }
    for (const modeName of Object.keys(byMode)) {
      let mode = collection.modes.find((m: any) => slug(m.name) === slug(modeName))
      if (!mode) {
        if (collection.modes.length === 1 && Object.keys(byMode).length > 1 && /^mode/i.test(collection.modes[0].name)) {
          const first = collection.modes[0]
          const before = first.name
          collection.renameMode(first.modeId, modeName)
          undoable(() => { try { collection.renameMode(first.modeId, before) } catch (error) { /* gone */ } })
          mode = collection.modes[0]
        } else {
          const modeId = collection.addMode(modeName)
          undoable(() => { try { collection.removeMode(modeId) } catch (error) { /* gone */ } })
          mode = collection.modes.find((m: any) => m.modeId === modeId)
        }
      }
      const raw = byMode[modeName]
      const color = figmaType === 'COLOR' ? parseColor(raw) : null
      const value = typeof raw === 'string' && raw.startsWith('$') ? figma.variables.createVariableAlias(await variableFor(raw)) : color ? { r: color.r, g: color.g, b: color.b, a: color.a } : figmaType === 'FLOAT' ? px(raw) : raw
      const old = variable.valuesByMode ? variable.valuesByMode[mode.modeId] : undefined
      const target = variable
      const modeId = mode.modeId
      variable.setValueForMode(modeId, value)
      if (old !== undefined) undoable(() => { try { target.setValueForMode(modeId, old) } catch (error) { /* gone */ } })
    }
    if (options.description !== undefined) change(variable, 'description', options.description)
    if (options.scopes) change(variable, 'scopes', options.scopes.map(scopeOf))
    if (options.hidden !== undefined) change(variable, 'hiddenFromPublishing', options.hidden)
    for (const [platform, value] of Object.entries(options.code || {})) {
      const key = ({ web: 'WEB', ios: 'iOS', android: 'ANDROID' } as Record<string, string>)[platform.toLowerCase()]
      if (!key || typeof value !== 'string') continue
      const old = variable.codeSyntax ? variable.codeSyntax[key] : undefined
      const target = variable
      variable.setVariableCodeSyntax(key, value)
      undoable(() => { try { old ? target.setVariableCodeSyntax(key, old) : target.removeVariableCodeSyntax(key) } catch (error) { /* gone */ } })
    }
    variableCache.delete(name)
    s.note(`variable ${name}`)
    return variable
  })
  $.renameVariable = (name, newName, collection) => s.enqueue(async () => {
    const variable = await localVariable(name, collection)
    const old = variable.name
    change(variable, 'name', newName)
    // Names read before (outlines, listings) are by id: the new one from now on, the old one back on a rollback.
    variableNames.set(variable.id, newName)
    undoable(() => { variableNames.set(variable.id, old) })
    variableCache.delete(name)
    variableCache.delete(newName)
    s.note(`variable ${name} → ${newName}`)
    return variable
  })
  $.removeVariable = (name, collection) => s.enqueue(async () => {
    const variable = await localVariable(name, collection)
    removeLater(() => { variable.remove(); variableNames.delete(variable.id) })
    variableCache.delete(name)
    s.note(`variable ${name} removed`)
  })
  $.renameCollection = (name, newName) => s.enqueue(async () => {
    const collection = await collectionFor(name)
    change(collection, 'name', newName)
    s.note(`variable collection ${name} → ${newName}`)
    return collection
  })
  $.removeCollection = (name) => s.enqueue(async () => {
    const collection = await collectionFor(name)
    removeLater(() => collection.remove())
    variableCache.clear()
    s.note(`variable collection ${name} removed`)
  })
  $.renameMode = (collectionName, modeName, newName) => s.enqueue(async () => {
    const collection = await collectionFor(collectionName)
    const mode = modeIn(collection, modeName)
    const old = mode.name
    collection.renameMode(mode.modeId, newName)
    undoable(() => { try { collection.renameMode(mode.modeId, old) } catch (error) { /* gone */ } })
    s.note(`variable mode ${collection.name}/${old} → ${newName}`)
    return collection
  })
  $.removeMode = (collectionName, modeName) => s.enqueue(async () => {
    const collection = await collectionFor(collectionName)
    const mode = modeIn(collection, modeName)
    if (collection.modes.length < 2) fail(`"${collection.name}" has only "${mode.name}"`, 'A collection keeps one mode at least: rename it instead.')
    removeLater(() => collection.removeMode(mode.modeId))
    s.note(`variable mode ${collection.name}/${mode.name} removed`)
  })
  // Pages: made, renamed and removed (a removal waits for commit, so a failed script keeps the page).
  $.createPage = (name: string) => new Figuery(s, s.enqueue(async () => {
    const page = figma.createPage()
    page.name = name
    undoable(() => { try { page.remove() } catch (error) { /* gone */ } })
    s.note(`page "${name}" made`)
    return [page]
  }), null)
  $.renamePage = (name: string, newName: string) => s.enqueue(async () => {
    const page = figma.root.children.find((p: any) => p.name === name || slug(p.name) === slug(name)) || fail(`no page "${name}"`, `Pages: ${figma.root.children.map((p: any) => p.name).join(', ')}.`)
    change(page, 'name', newName)
    s.note(`page "${name}" → "${newName}"`)
  })
  $.removePage = (name: string) => s.enqueue(async () => {
    const page = figma.root.children.find((p: any) => p.name === name || slug(p.name) === slug(name)) || fail(`no page "${name}"`, `Pages: ${figma.root.children.map((p: any) => p.name).join(', ')}.`)
    if (page === figma.currentPage) fail(`"${page.name}" is the page you're on`, 'Go to another page first: $.page(name) reads one, Figma switches pages itself.')
    removeLater(() => page.remove())
    s.note(`page "${page.name}" removed`)
  })
  /** The fonts Figma can use here: each family once, with its styles (filter by name). */
  $.fonts = (filter?: string) => s.enqueue(async () => {
    const families = new Map<string, string[]>()
    for (const font of await figma.listAvailableFontsAsync()) {
      const { family, style } = font.fontName
      if (filter && !family.toLowerCase().includes(filter.toLowerCase())) continue
      families.set(family, [...(families.get(family) || []), style])
    }
    return [...families].slice(0, 200).map(([family, styles]) => `${family}: ${styles.join(', ')}`).join('\n') || '(no fonts)'
  })
  /** Every variable whose name has `find` gets it replaced ('blue' → 'green'); in one collection when given. How many. */
  $.renameVariables = (find: string | RegExp, replace: string, collection?: string) => s.enqueue(async () => {
    let count = 0
    for (const c of await figma.variables.getLocalVariableCollectionsAsync()) {
      if (collection && c.name !== collection && slug(c.name) !== slug(collection)) continue
      for (const id of c.variableIds) {
        const variable = await figma.variables.getVariableByIdAsync(id)
        if (!variable) continue
        const next = variable.name.replace(typeof find === 'string' ? new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g') : find, replace)
        if (next === variable.name) continue
        s.note(`variable "${variable.name}" → "${next}"`)
        change(variable, 'name', next)
        count++
      }
    }
    if (!count) s.warnings.push(`no variable's name has "${find}"`)
    return count
  })
  /** Every local style whose name has `find` gets it replaced. How many. */
  $.renameStyles = (find: string | RegExp, replace: string) => s.enqueue(async () => {
    let count = 0
    const all = [...await figma.getLocalTextStylesAsync(), ...await figma.getLocalPaintStylesAsync(), ...await figma.getLocalEffectStylesAsync(), ...await figma.getLocalGridStylesAsync()]
    for (const style of all) {
      const next = style.name.replace(typeof find === 'string' ? new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g') : find, replace)
      if (next === style.name) continue
      s.note(`style "${style.name}" → "${next}"`)
      change(style, 'name', next)
      count++
    }
    if (!count) s.warnings.push(`no style's name has "${find}"`)
    return count
  })
  $.renameStyle = (name, newName) => s.enqueue(async () => {
    const style = await localStyle(name)
    change(style, 'name', newName)
    s.note(`style ${name} → ${newName}`)
    return style
  })
  $.removeStyle = (name) => s.enqueue(async () => {
    const style = await localStyle(name)
    removeLater(() => style.remove())
    s.note(`style ${name} removed`)
  })
  $.createStyle = (type, name, value, options = {}) => s.enqueue(async () => {
    const figmaType = ({ paint: 'PAINT', text: 'TEXT', effect: 'EFFECT', grid: 'GRID' } as Record<string, string>)[type] || 'TEXT'
    // One with that name is updated, not made twice (its old values come back if the script fails).
    let style: any = null
    try { style = await localStyle(name, figmaType) } catch (error) { style = null }
    const isNew = !style
    if (isNew) {
      style = figmaType === 'PAINT' ? figma.createPaintStyle() : figmaType === 'EFFECT' ? figma.createEffectStyle() : figmaType === 'GRID' ? figma.createGridStyle() : figma.createTextStyle()
      const made = style
      undoable(() => { try { made.remove() } catch (error) { /* gone */ } })
    }
    const set = (field: string, next: unknown) => (isNew ? (style[field] = next) : change(style, field, next))
    if (figmaType === 'PAINT') {
      const { paints } = await paintsFor(value)
      set('paints', paints || [])
    } else if (figmaType === 'EFFECT') {
      set('effects', typeof value === 'string' ? shadows(value) : value)
    } else if (figmaType === 'GRID') {
      set('layoutGrids', value)
    } else {
      const v = Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, x]) => [normalKey(k), x]))
      const family = String(v['font-family'] || (isNew ? 'Inter' : style.fontName.family))
      const fontStyle = await fontStyleFor(family, (v['font-weight'] as any) ?? 400, v['font-style'] === 'italic')
      await loadFont({ family, style: fontStyle })
      if (!isNew) await loadFont(style.fontName)
      set('fontName', { family, style: fontStyle })
      if (v['font-size'] !== undefined) set('fontSize', px(v['font-size']))
      if (v['line-height'] !== undefined) set('lineHeight', lineHeight(v['line-height']))
      if (v['letter-spacing'] !== undefined) set('letterSpacing', spacing(v['letter-spacing']))
      if (v['text-case'] !== undefined) set('textCase', textCase(v['text-case']))
    }
    if (isNew) style.name = name
    if (options.description !== undefined) set('description', options.description)
    s.note(`style ${name}${isNew ? '' : ' updated'}`)
    return style
  })
  $.transaction = async (fn) => {
    const result = await fn()
    await $.settle()
    figma.commitUndo()
    return result
  }
  $.extend = (target: any, ...sources: any[]) => Object.assign(target, ...sources)
  $.each = (list, fn) => { list.forEach((item, i) => fn(i, item)); return list }
  $.color = parseColor
  $.notify = (message) => figma.notify(message)
  $.on = (event, fn) => figma.on(event, fn)
  $.settle = async () => {
    for (;;) {
      const n = s.pending.length
      await Promise.allSettled(s.pending)
      if (s.pending.length === n) break
    }
    return s.error
  }
  $.rollback = async () => {
    await $.settle()
    for (let i = s.undo.length - 1; i >= 0; i--) { try { await s.undo[i]() } catch (error) { /* best effort */ } }
    for (const node of [...s.made].reverse()) { try { if (!node.removed) node.remove() } catch (error) { /* gone */ } }
    s.undo = []
    s.made.clear()
    s.changed.clear()
  }
  $.commit = () => {
    for (const node of s.removed) { try { if (!node.removed) node.remove() } catch (error) { /* gone */ } }
    s.removed = []
    s.undo = []
  }
  $.report = () => ({
    made: [...s.made].filter((n) => !n.removed).map((n) => n.id),
    changed: [...s.changed].filter((n) => !n.removed && !s.made.has(n)).map((n) => n.id),
    log: s.log.slice(),
    warnings: [...s.warnings, ...takeFontNotes()],
    error: s.error ? String(s.error.message || s.error) : null,
    hint: s.error && s.error.hint ? s.error.hint : null,
  })
  Object.defineProperty($, 'error', { get: () => s.error })
  return $
}

export default figuery

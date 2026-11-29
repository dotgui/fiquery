// A fake Figma file for fiquery's tests: a Button set (Style × State, Label),
// a Toast, and a Product screen (title, prices, a promo, a total, a footer with
// a Button, a detached look-alike, a hidden badge). Importing it sets
// globalThis.figma; the layers come back for the checks.
let nextId = 1
const MIXED = Symbol('mixed')
class Node {
  constructor(type, props = {}) {
    Object.assign(this, { type, id: `${nextId++}:1`, name: type, x: 0, y: 0, width: 100, height: 100, children: [], parent: null, fills: [], strokes: [], effects: [], visible: true, locked: false, removed: false, opacity: 1, layoutMode: 'NONE', cornerRadius: 0, data: {} }, props)
  }
  appendChild(c) { if (c.parent) c.parent.children.splice(c.parent.children.indexOf(c), 1); this.children.push(c); c.parent = this }
  insertChild(i, c) { if (c.parent) c.parent.children.splice(c.parent.children.indexOf(c), 1); this.children.splice(i, 0, c); c.parent = this }
  resize(w, h) { this.width = w; this.height = h }
  resizeWithoutConstraints(w, h) { this.width = w; this.height = h }
  rescale(k) { this.width *= k; this.height *= k }
  remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.removed = true; this.parent = null }
  findAll(fn) { const out = []; const walk = (n) => { for (const c of n.children) { if (!fn || fn(c)) out.push(c); walk(c) } }; walk(this); return out }
  findOne(fn) { return this.findAll(fn)[0] || null }
  findAllWithCriteria({ types }) { return this.findAll((n) => types.includes(n.type)) }
  // As in Figma: a clone is put on the current page, whoever its original's parent is.
  clone() { const copy = cloneTree(this); globalThis.figma.currentPage.appendChild(copy); return copy }
  createSlot() { const slot = new Node('SLOT', { name: 'Slot' }); this.appendChild(slot); return slot }
  resetSlot() { this.wasReset = true }
  resizeWithoutConstraints(w, h) { this.width = w; this.height = h }
  editComponentProperty(key, change) { const def = this.defs[key]; delete this.defs[key]; const next = `${change.name ?? key.replace(/#.*$/, '')}#${key.split('#')[1] ?? '0:0'}`; this.defs[next] = { ...def, ...(change.defaultValue !== undefined ? { defaultValue: change.defaultValue } : {}) }; return next }
  detachInstance() { if (this.type !== 'INSTANCE') throw new Error('not an instance'); this.type = 'FRAME'; this.detachedInfo = { type: 'local', componentId: this.main?.id }; return this }
  setBoundVariable(field, v) { (this.boundVariables ||= {})[field] = v ? { id: v.id } : undefined }
  setExplicitVariableModeForCollection(c, m) { (this.explicitVariableModes ||= {})[c.id] = m }
  clearExplicitVariableModeForCollection(c) { delete (this.explicitVariableModes || {})[c.id] }
  setPluginData(k, v) { this.data[k] = v }
  getPluginData(k) { return this.data[k] || '' }
  async getMainComponentAsync() { return this.main }
  get mainComponent() { return this.main }
  get componentProperties() { if (this.type !== 'INSTANCE') throw new Error('not an instance'); return this.props }
  setProperties(change) {
    for (const [k, v] of Object.entries(change)) {
      if (!this.props[k]) throw new Error(`no property ${k}`)
      if (this.props[k].type === 'VARIANT') {
        const want = { ...this.main.variantProperties, [k]: v }
        const match = this.main.parent.children.find((c) => Object.entries(want).every(([a, b]) => c.variantProperties[a] === b))
        if (!match) throw new Error(`no variant ${k}=${v}`)
        this.main = match
      }
      this.props[k].value = v
    }
  }
  swapComponent(main) { this.main = main }
  createInstance() { return instanceOf(this) }
  addComponentProperty(name, type, value) { const key = `${name}#${nextId++}:0`; (this.defs ||= {})[key] = { type, defaultValue: value }; return key }
  deleteComponentProperty(key) { delete this.defs[key] }
  get componentPropertyDefinitions() { if (this.type === 'COMPONENT' && this.parent?.type === 'COMPONENT_SET') throw new Error('variant'); return this.defs || {} }
  async setFillStyleIdAsync(id) { this.fillStyleId = id }
  async setTextStyleIdAsync(id) { this.textStyleId = id }
  async setEffectStyleIdAsync(id) { this.effectStyleId = id }
  async exportAsync() { return new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]) }
  async getInstancesAsync() { return root.findAll((n) => n.type === 'INSTANCE' && n.main === this) }
}
class Text extends Node {
  constructor(p) { super('TEXT', { characters: '', fontName: { family: 'Inter', style: 'Regular' }, fontSize: 14, textAutoResize: 'WIDTH_AND_HEIGHT', ...p }) }
  getRangeAllFontNames() { return [this.fontName] }
  getRangeFontName() { return this.fontName }
  setRangeFontName(s, e, f) { this.rangeFont = { s, e, f } }
  setRangeFontSize() {} setRangeFills() {} setRangeTextDecoration() {}
}
function cloneTree(n) {
  // Its own fields, children read on their own below (a lost layer's throw when read).
  const own = Object.fromEntries(Object.keys(n).filter((key) => key !== 'children' && key !== 'parent').map((key) => [key, n[key]]))
  const copy = n.type === 'TEXT' ? new Text({ ...own, children: [], parent: null, data: { ...n.data } }) : new Node(n.type, { ...own, children: [], parent: null, data: { ...n.data } })
  copy.id = `${nextId++}:2`
  if (n.props) copy.props = JSON.parse(JSON.stringify(n.props))
  // A layer Figma has lost is left out of the copy (its children can't be read).
  let kids = []
  try { kids = n.children } catch (error) { kids = [] }
  for (const c of kids) copy.appendChild(cloneTree(c))
  return copy
}
function instanceOf(main) {
  const inst = new Node('INSTANCE', { name: main.parent?.type === 'COMPONENT_SET' ? main.parent.name : main.name, main, width: main.width, height: main.height })
  const defs = main.parent?.type === 'COMPONENT_SET' ? main.parent.defs : main.defs
  inst.props = {}
  for (const [k, d] of Object.entries(defs || {})) inst.props[k] = { type: d.type, value: d.type === 'VARIANT' ? main.variantProperties[k] : d.defaultValue }
  for (const c of main.children) inst.appendChild(cloneTree(c))
  return inst
}

// The file: Button (Style=Primary|Secondary, State=Default|Disabled, Label), Toast (Message), a Product screen.
const set = new Node('COMPONENT_SET', { name: 'Button', key: 'k-button', defs: { Style: { type: 'VARIANT', variantOptions: ['Primary', 'Secondary'] }, State: { type: 'VARIANT', variantOptions: ['Default', 'Disabled'] }, 'Label#1:2': { type: 'TEXT', defaultValue: 'Button' } } })
for (const style of ['Primary', 'Secondary']) for (const state of ['Default', 'Disabled']) {
  const v = new Node('COMPONENT', { name: `Style=${style}, State=${state}`, key: `k-${style}-${state}`, variantProperties: { Style: style, State: state }, width: 120, height: 44 })
  v.appendChild(new Text({ name: 'Label', characters: 'Button' }))
  set.appendChild(v)
}
set.defaultVariant = set.children[0]
set.variantGroupProperties = { Style: { values: ['Primary', 'Secondary'] }, State: { values: ['Default', 'Disabled'] } }
const toast = new Node('COMPONENT', { name: 'Toast', key: 'k-toast', defs: { 'Message#2:1': { type: 'TEXT', defaultValue: 'Saved' } }, width: 335, height: 48 })
toast.appendChild(new Text({ name: 'Message', characters: 'Saved', componentPropertyReferences: { characters: 'Message#2:1' } }))

const page = new Node('PAGE', { name: 'Page 1' })
const components = new Node('PAGE', { name: 'Components' })
components.appendChild(set)
components.appendChild(toast)
const purple = (props) => ({ type: 'SOLID', color: { r: 0x6c / 255, g: 0x5c / 255, b: 0xe7 / 255 }, opacity: 1, ...props })
const screen = new Node('FRAME', { name: 'Product', width: 390, height: 844, layoutMode: 'VERTICAL', itemSpacing: 16, paddingTop: 24, paddingRight: 20, paddingBottom: 24, paddingLeft: 20, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 1 }] })
const title = new Text({ name: 'Title', characters: 'Air Max 90' })
const price1 = new Text({ name: 'Price', characters: '$120', fills: [purple()] })
const price2 = new Text({ name: 'Price old', characters: '$150' })
const promo = new Node('FRAME', { name: 'Promo', fills: [purple()] })
const total = new Text({ name: 'Total', characters: 'Total $120' })
const footer = new Node('FRAME', { name: 'Footer', layoutMode: 'HORIZONTAL', width: 390, height: 80 })
// A look-alike someone detached from the Button, and a hidden badge.
const detachedButton = new Node('FRAME', { name: 'Old button', detachedInfo: { type: 'local', componentId: set.children[0].id } })
const hiddenBadge = new Node('FRAME', { name: 'Badge', visible: false })
const buy = instanceOf(set.children[0])
buy.name = 'Add to cart'
buy.props['Label#1:2'].value = 'Add to cart'
footer.appendChild(buy)
for (const n of [title, price1, price2, promo, total, footer, detachedButton, hiddenBadge]) screen.appendChild(n)
page.appendChild(screen)
const root = new Node('DOCUMENT')
root.appendChild(page)
root.appendChild(components)
const primary = { id: 'V:1', name: 'color/primary', key: 'vk', resolvedType: 'COLOR', variableCollectionId: 'C:1' }
const bold = { id: 'S:bold', type: 'TEXT', name: 'Body/16 Bold', key: 'sk', fontName: { family: 'Inter', style: 'Bold' } }
const theme = { id: 'C:1', name: 'Theme', modes: [{ name: 'Light', modeId: 'm1' }, { name: 'Dark', modeId: 'm2' }], variableIds: ['V:1'] }

const byId = (id) => {
  const walk = (n) => {
    if (n.id === id) return n
    let kids = []
    try { kids = n.children } catch (error) { return null }
    for (const child of kids) { const hit = walk(child); if (hit) return hit }
    return null
  }
  return walk(root)
}

const made = { collections: [], variables: [], paints: [] }
const onPage = (node) => { page.appendChild(node); return node }

globalThis.figma = {
  mixed: MIXED, root, currentPage: page,
  viewport: { scrollAndZoomIntoView() {}, center: { x: 0, y: 0 } },
  loadFontAsync: async () => {}, loadAllPagesAsync: async () => {},
  // As in Figma, finding a layer by id doesn't read every layer's children (a lost one throws when read).
  getNodeByIdAsync: async (id) => byId(id),
  getNodeById: (id) => byId(id),
  getStyleByIdAsync: async (id) => (id === bold.id ? bold : null), getStyleById: (id) => (id === bold.id ? bold : null),
  getLocalTextStylesAsync: async () => [bold], getLocalPaintStylesAsync: async () => made.paints.slice(), getLocalEffectStylesAsync: async () => [], getLocalGridStylesAsync: async () => [],
  createPaintStyle: () => { const style = { type: 'PAINT', id: `S:p${made.paints.length + 1}`, name: '', paints: [], description: '', remove() { made.paints.splice(made.paints.indexOf(style), 1) } }; made.paints.push(style); return style },
  importComponentByKeyAsync: async () => { throw new Error('no') }, importComponentSetByKeyAsync: async () => { throw new Error('no') }, importStyleByKeyAsync: async () => { throw new Error('no') },
  createComponent: () => new Node('COMPONENT'),
  createPage: () => { const p = new Node('PAGE'); root.appendChild(p); return p },
  // As in Figma, a new layer starts on the current page.
  createFrame: () => onPage(new Node('FRAME', { fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }] })), createText: () => onPage(new Text()), createRectangle: () => onPage(new Node('RECTANGLE')), createEllipse: () => onPage(new Node('ELLIPSE')), createLine: () => onPage(new Node('LINE')),
  createNodeFromSvg: () => new Node('FRAME'), createImage: () => ({ hash: 'h' }), createImageAsync: async () => ({ hash: 'h' }),
  listAvailableFontsAsync: async () => ['Regular', 'Medium', 'Bold', 'Italic'].map((style) => ({ fontName: { family: 'Inter', style } })),
  notify: () => ({ cancel() {} }), commitUndo() {},
  createComponentFromNode: (node) => { const c = new Node('COMPONENT', { ...node, type: 'COMPONENT', children: [], parent: null, id: `${nextId++}:3` }); for (const child of [...node.children]) c.appendChild(child); node.parent.insertChild(node.parent.children.indexOf(node), c); node.remove(); return c },
  combineAsVariants: (members, parent) => { const s = new Node('COMPONENT_SET', { name: 'Set' }); parent.appendChild(s); for (const m of members) s.appendChild(m); return s },
  variables: {
    getVariableByIdAsync: async (id) => (id === primary.id ? primary : null), getVariableById: (id) => (id === primary.id ? primary : null),
    getLocalVariablesAsync: async () => [primary, ...made.variables],
    getLocalVariableCollectionsAsync: async () => [theme, ...made.collections],
    // Variables and collections a script makes (and removes again on a rollback).
    createVariableCollection: (name) => {
      let n = 1
      const c = {
        id: `C:new${made.collections.length + 1}`, name, modes: [{ name: 'Mode 1', modeId: 'n1' }],
        get variableIds() { return made.variables.filter((v) => v.variableCollectionId === c.id).map((v) => v.id) },
        addMode(modeName) { const modeId = `n${++n}`; this.modes.push({ name: modeName, modeId }); return modeId },
        renameMode(modeId, modeName) { this.modes.find((m) => m.modeId === modeId).name = modeName },
        removeMode(modeId) { this.modes = this.modes.filter((m) => m.modeId !== modeId) },
        remove() { made.collections.splice(made.collections.indexOf(c), 1) },
      }
      made.collections.push(c)
      return c
    },
    createVariable: (name, collection, resolvedType) => {
      const v = {
        id: `V:new${made.variables.length + 1}`, name, resolvedType, variableCollectionId: collection.id, valuesByMode: {},
        description: '', scopes: ['ALL_SCOPES'], hiddenFromPublishing: false, codeSyntax: {},
        setValueForMode(modeId, value) { this.valuesByMode[modeId] = value },
        setVariableCodeSyntax(platform, value) { this.codeSyntax = { ...this.codeSyntax, [platform]: value } },
        removeVariableCodeSyntax(platform) { const next = { ...this.codeSyntax }; delete next[platform]; this.codeSyntax = next },
        remove() { made.variables.splice(made.variables.indexOf(v), 1) },
      }
      made.variables.push(v)
      return v
    },
    importVariableByKeyAsync: async () => { throw new Error('no') },
    setBoundVariableForPaint: (paint, field, v) => ({ ...paint, boundVariables: { color: { id: v.id } } }),
  },
  teamLibrary: { getAvailableLibraryVariableCollectionsAsync: async () => [] },
}


export { Node, Text, instanceOf, set, toast, page, components, screen, title, price1, price2, promo, total, footer, buy, detachedButton, hiddenBadge, root, primary, bold, theme }

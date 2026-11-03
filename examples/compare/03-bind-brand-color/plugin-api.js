// Bind every hard-coded brand purple to the color/primary variable.
const primary = (await figma.variables.getLocalVariablesAsync('COLOR')).find((v) => v.name === 'color/primary')
if (!primary) throw new Error('no variable color/primary')
const to255 = (x) => Math.round(x * 255)
const isBrand = (p) => p.type === 'SOLID' && to255(p.color.r) === 0x6c && to255(p.color.g) === 0x5c && to255(p.color.b) === 0xe7
for (const node of [screen, ...screen.findAll()]) {
  if (!('fills' in node) || node.fills === figma.mixed || !node.fills.some(isBrand)) continue
  // Paints are read-only, and binding returns a new paint: rebuild the list and reassign it.
  node.fills = node.fills.map((p) => (isBrand(p) ? figma.variables.setBoundVariableForPaint(p, 'color', primary) : p))
}

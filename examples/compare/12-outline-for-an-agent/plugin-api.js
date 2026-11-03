// Read the screen as a compact outline a model can act on.
const lines = []
const walk = async (node, depth) => {
  let line = `${'  '.repeat(depth)}#${node.id} ${node.type.toLowerCase()} "${node.name}" ${Math.round(node.width)}×${Math.round(node.height)}`
  if ('layoutMode' in node && node.layoutMode !== 'NONE') line += ` [${node.layoutMode.toLowerCase()} gap ${node.itemSpacing}]`
  if (node.type === 'TEXT') line += ` "${node.characters.slice(0, 40)}"`
  if (node.type === 'INSTANCE') {
    const main = await node.getMainComponentAsync()
    line += ` of ${main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent.name : main.name}`
    for (const [key, p] of Object.entries(node.componentProperties)) line += ` ${key.replace(/#[^#]*$/, '')}=${p.value}`
  }
  if (node.visible === false) line += ' hidden'
  lines.push(line)
  if ('children' in node && depth < 8) for (const child of node.children) await walk(child, depth + 1)
}
await walk(screen, 0)
return lines.join('\n')

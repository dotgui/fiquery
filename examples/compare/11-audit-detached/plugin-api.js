// Design-system audit: every frame in the file that was detached from Button.
await figma.loadAllPagesAsync()
const found = []
for (const page of figma.root.children) {
  for (const frame of page.findAllWithCriteria({ types: ['FRAME'] })) {
    const info = frame.detachedInfo
    if (!info || info.type !== 'local') continue
    const main = await figma.getNodeByIdAsync(info.componentId)
    const set = main && main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : main
    if (set && set.name === 'Button') found.push(frame.id)
  }
}
return found

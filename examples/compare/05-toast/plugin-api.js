// Show a "Saved" toast, pinned 96px from the bottom of the screen.
await figma.loadAllPagesAsync()
const toast = figma.root.findAllWithCriteria({ types: ['COMPONENT'] }).find((c) => c.name === 'Toast')
if (!toast) throw new Error('no Toast component')
const instance = toast.createInstance()
screen.appendChild(instance)
// Out of the screen's auto layout, or it joins the stack.
if (screen.layoutMode !== 'NONE') instance.layoutPositioning = 'ABSOLUTE'
instance.x = Math.round((screen.width - instance.width) / 2)
instance.y = Math.round(screen.height - instance.height - 96)
const key = Object.keys(instance.componentProperties).find((k) => k.replace(/#[^#]*$/, '') === 'Message')
if (!key) throw new Error('Toast has no Message property')
instance.setProperties({ [key]: 'Saved' })

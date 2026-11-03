// Sketch a new checkout screen from the file's own components.
await figma.loadAllPagesAsync()
const components = figma.root.findAllWithCriteria({ types: ['COMPONENT', 'COMPONENT_SET'] })
const find = (name) => {
  const c = components.find((n) => n.name === name && !(n.type === 'COMPONENT' && n.parent.type === 'COMPONENT_SET'))
  if (!c) throw new Error(`no component ${name}`)
  return c
}
const textKey = (instance) => Object.keys(instance.componentProperties).find((k) => instance.componentProperties[k].type === 'TEXT')
const page = figma.currentPage
const frame = figma.createFrame()
frame.name = 'Checkout'
frame.layoutMode = 'VERTICAL'
frame.itemSpacing = 16
frame.paddingTop = frame.paddingBottom = frame.paddingLeft = frame.paddingRight = 24
frame.resize(390, 100)
frame.primaryAxisSizingMode = 'AUTO'
frame.counterAxisSizingMode = 'FIXED'
// To the right of everything already on the page.
const others = page.children.filter((n) => n !== frame)
frame.x = others.length ? Math.max(...others.map((n) => n.x + n.width)) + 120 : 0
frame.y = others.length ? Math.min(...others.map((n) => n.y)) : 0
await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
const heading = figma.createText()
frame.appendChild(heading)
heading.characters = 'Pay for your order'
// A variant is a component of its own: pick it by its properties, then create the instance.
const button = find('Button')
const variant = button.children.find((v) => v.variantProperties.Style === 'Primary' && v.variantProperties.State === 'Disabled')
if (!variant) throw new Error('Button has no Style=Primary, State=Disabled')
const pay = variant.createInstance()
frame.appendChild(pay)
pay.layoutSizingHorizontal = 'FILL'
pay.setProperties({ [textKey(pay)]: 'Pay $120' })
const toast = find('Toast').createInstance()
frame.appendChild(toast)
toast.setProperties({ [textKey(toast)]: 'Paid' })

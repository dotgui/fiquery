// Turn the footer into a component with a Disabled variant.
const footer = await figma.getNodeByIdAsync('12:40')
const base = figma.createComponentFromNode(footer)
base.name = 'State=Default'
const disabled = base.clone()
disabled.name = 'State=Disabled'
for (const inst of disabled.findAllWithCriteria({ types: ['INSTANCE'] })) {
  const main = await inst.getMainComponentAsync()
  const set = main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : main
  if (set.name === 'Button') inst.setProperties({ State: 'Disabled' })
}
const parent = base.parent
const set = figma.combineAsVariants([base, disabled], parent, parent.children.indexOf(base))
set.name = 'Footer'
// combineAsVariants piles the variants at 0,0: lay them out, then fit the set around them.
let x = 40
for (const v of set.children) { v.x = x; v.y = 40; x += v.width + 40 }
set.resizeWithoutConstraints(x, Math.max(...set.children.map((v) => v.height)) + 80)

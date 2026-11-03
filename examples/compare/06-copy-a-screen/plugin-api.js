// A copy of the screen beside it, in its "added to cart" state.
const copy = screen.clone()
copy.name = 'Product / Added to cart'
copy.x = screen.x + screen.width + 120
copy.y = screen.y
// The copy's layers have new ids: find each original's counterpart by its path.
const pathTo = (node) => { const path = []; for (let n = node; n !== screen; n = n.parent) path.unshift(n.parent.children.indexOf(n)); return path }
const inCopy = async (id) => pathTo(await figma.getNodeByIdAsync(id)).reduce((n, i) => n.children[i], copy)
const buy = await inCopy('12:58')
const promo = await inCopy('12:55')
const label = Object.keys(buy.componentProperties).find((k) => k.replace(/#[^#]*$/, '') === 'Label')
buy.setProperties({ Style: 'Secondary', [label]: 'Added ✓' })
promo.visible = false

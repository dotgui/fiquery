// Add a note row under the footer's button.
const footer = await figma.getNodeByIdAsync('12:40')
const row = figma.createFrame()
row.name = 'Note'
row.layoutMode = 'HORIZONTAL'
row.itemSpacing = 8
row.paddingTop = row.paddingBottom = row.paddingLeft = row.paddingRight = 12
row.fills = []
footer.appendChild(row)
// Fill and hug only work once the frame is inside an auto layout parent.
row.layoutSizingHorizontal = 'FILL'
row.layoutSizingVertical = 'HUG'
await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
const text = figma.createText()
row.appendChild(text)
text.characters = 'Free returns within 30 days'
text.fontSize = 12

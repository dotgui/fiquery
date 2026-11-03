// Change the checkout button's label.
const button = await figma.getNodeByIdAsync('12:58')
// The label is a component property: its key is "Label#<id>", and editing the text layer directly is ignored.
const key = Object.keys(button.componentProperties).find((k) => k.replace(/#[^#]*$/, '') === 'Label')
if (!key) throw new Error(`no property Label (it has: ${Object.keys(button.componentProperties).join(', ')})`)
button.setProperties({ [key]: 'Pay now' })

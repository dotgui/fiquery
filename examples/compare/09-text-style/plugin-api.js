// Put every price in the Body/16 Bold text style.
const style = (await figma.getLocalTextStylesAsync()).find((s) => s.name === 'Body/16 Bold')
if (!style) throw new Error('no text style Body/16 Bold')
await figma.loadFontAsync(style.fontName)
for (const text of screen.findAllWithCriteria({ types: ['TEXT'] })) {
  if (!/^price/i.test(text.name)) continue
  const fonts = text.fontName === figma.mixed ? text.getRangeAllFontNames(0, text.characters.length) : [text.fontName]
  for (const font of fonts) await figma.loadFontAsync(font)
  await text.setTextStyleIdAsync(style.id)
}

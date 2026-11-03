// Make every price bold.
const available = await figma.listAvailableFontsAsync()
for (const text of screen.findAllWithCriteria({ types: ['TEXT'] })) {
  if (!/^price/i.test(text.name)) continue
  // Every font the layer uses must be loaded before it can change.
  const fonts = text.fontName === figma.mixed ? text.getRangeAllFontNames(0, text.characters.length) : [text.fontName]
  for (const font of fonts) await figma.loadFontAsync(font)
  // 700 is a style name, and families spell it differently.
  const family = fonts[0].family
  const styles = available.filter((f) => f.fontName.family === family).map((f) => f.fontName.style)
  const bold = ['Bold', 'Bold 700', '700'].find((s) => styles.includes(s))
  if (!bold) throw new Error(`${family} has no bold (styles: ${styles.join(', ')})`)
  await figma.loadFontAsync({ family, style: bold })
  text.fontName = { family, style: bold }
}

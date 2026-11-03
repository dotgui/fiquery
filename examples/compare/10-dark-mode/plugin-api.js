// Show the screen in dark mode.
const theme = (await figma.variables.getLocalVariableCollectionsAsync()).find((c) => c.name === 'Theme')
if (!theme) throw new Error('no variable collection Theme')
const dark = theme.modes.find((m) => m.name === 'Dark')
if (!dark) throw new Error(`Theme has no Dark mode (modes: ${theme.modes.map((m) => m.name).join(', ')})`)
screen.setExplicitVariableModeForCollection(theme, dark.modeId)

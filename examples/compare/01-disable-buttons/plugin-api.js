// Disable every Button on the screen.
for (const node of screen.findAllWithCriteria({ types: ['INSTANCE'] })) {
  const main = await node.getMainComponentAsync()
  const set = main && main.parent && main.parent.type === 'COMPONENT_SET' ? main.parent : main
  if (!set || set.name !== 'Button') continue
  // Definitions live on the set (reading them on a variant throws); check the value exists.
  const state = set.componentPropertyDefinitions.State
  if (!state || !state.variantOptions.includes('Disabled')) throw new Error('Button has no State=Disabled')
  node.setProperties({ State: 'Disabled' })
}

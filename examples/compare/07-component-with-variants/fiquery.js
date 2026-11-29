// Turn the footer into a component with a Disabled variant.
$('#12:40').toComponent('Footer').addVariants({
  'State=Default': null,
  'State=Disabled': (v) => v.find('instance', { of: 'Button' }).props({ State: 'Disabled' }),
})

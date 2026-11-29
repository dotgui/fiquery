// Sketch a new checkout screen from the file's own components.
$.screen('Checkout', `
  <text value="Pay for your order"/>
  <Button State="Disabled" w="fill">Pay $120</Button>
  <Toast>Paid</Toast>`, { gap: 16, p: 24 })

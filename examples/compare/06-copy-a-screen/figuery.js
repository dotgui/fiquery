// A copy of the screen beside it, in its "added to cart" state.
const copy = screen.duplicate('Product / Added to cart')
copy.find('#12:58').props({ Style: 'Secondary', Label: 'Added ✓' })
copy.find('#12:55').hide()

# figuery cheat sheet

Generated from `REFERENCE` in figuery/agent (npm run build:claude-plugin). Don't edit by hand.

In the figuery_run tool, `$` and `screen` are given: `screen` is the `within` layer as a collection.

figuery is jQuery for Figma. Write a short script; it runs top to bottom in Figma, every call queued in order (no await, except to read a value). Given: `$`, and `screen` (the layer you work on; the copy, when working on a copy). There is no raw `figma` API.

Find with $(kind, filters); every method that selects takes the same (kind, filters):
- kinds: any, frame, group, section, text, instance, component, componentSet, rectangle, ellipse, vector, line, image (anything showing a picture)
- filters, the same on every kind: name, text (its words), of (instances: the component's name), props ({ State: 'Disabled' }; variants too), style (a text or colour style's name), fill / stroke ('#hex' or '$variable'), variable, visible, nested, remote, detached, has (['instance', { of: 'Icon' }]), within ('selection' | 'page' | 'file' | a layer), or any Figma property (layoutMode: 'VERTICAL')
- values: exact (names and text ignore case), 'Price*' wildcard, /regex/, or a list of any of these
- ids from the outline: $('#12:34'), screen.find('#12:58') (on a copy, the original's ids find the copy's layers)
Examples: $('instance', { of: 'Button' }), $('text', { name: 'Price*' }), $('text', { text: '*Total*' }), $('any', { fill: '#6c5ce7' }), screen.find('frame', { name: 'Footer' }).find('instance', { of: 'Button' }).
Layers are found in the screen; components and component sets in the whole file.
Move around: .find .children .parent .closest .siblings .next .prev .first .last .eq .filter .not .end, .each(function (i) { $(this)… }).

Change (every match; chainable):
- .text('…') on a text layer, or an instance (its text property)
- .props({ Label: 'Pay', 'Show icon': false, State: 'Disabled' }) instance properties and variants by name ("Badge/Count" for one inside); .swap('Icon/Heart')
- .set({ fill: '#hex' | '$color/primary' | 'Fill style name', stroke, border: '1 solid #ddd', radius, opacity, width / height: 120 | 'fill' | 'hug', direction: 'horizontal' | 'vertical', gap, padding: '12 16', align: 'top-left' | 'center' | …, justify: 'space-between', position: 'absolute', shadow: '0 4 12 rgba(0,0,0,.15)', fontSize, fontWeight: 600, lineHeight, letterSpacing, textAlign }); '$space/4' on a number binds that variable
- .textStyle('Body/16 Bold') .fillStyle(name) .effectStyle(name) .bind('fill' | 'gap' | 'padding' | 'radius' …, 'variable/name') .mode('Theme', 'Dark')
- .show() .hide() .remove() .name('…') .order('front')
- The file's variables and styles (no layer needed): $.createVariable('Colors', 'brand/500', 'color', { Light: '#6c5ce7', Dark: '#a29bfe' }, { description, scopes: ['fill', 'stroke'], code: { web: 'var(--brand-500)' }, hidden }) makes the collection and modes if missing, or updates it; one value for a one-mode collection, else { 'Mode name': value }; a colour, number, text, true/false, or '$other/variable' (alias); scopes: fill, text-fill, stroke, effect, radius, size, gap, opacity, font-size… $.createStyle('paint' | 'text' | 'effect', 'Brand/500', '#6c5ce7' | { 'font-family': 'Inter', 'font-size': 16, 'font-weight': 600, 'line-height': 24 } | '0 4 12 rgba(0,0,0,.15)', { description }) makes it, or updates the one with that name. $.renameVariable(name, newName, collection?) $.removeVariable(name, collection?) $.renameCollection(name, newName) $.removeCollection(name) $.renameMode(collection, mode, newName) $.removeMode(collection, mode) $.renameStyle(name, newName) $.removeStyle(name). await $.variables() and await $.styles() list what's there.
- Arrange (outside auto layout): .align('left'|'center'|'right'|'top'|'middle'|'bottom') .distribute('horizontal'|'vertical', gap?) .place('below'|'above'|'right'|'left', '#12:40', 24) .fit()
- File-wide: $('text', { within: 'file' }).replaceText('A', 'B'); await $.renameVariables('blue', 'green') and $.renameStyles(find, replace) return how many
- Pages, fonts: $.createPage(name) $.renamePage(name, newName) $.removePage(name); await $.fonts('Inter')
- Add (markup builds real layers): .append(markup) .prepend .before .after .replaceWith(markup) .wrap('<row gap="8"/>'), .overlay(markup, 'bottom' | 'top' | 'center' | 'top-right' …, offset): pinned over the layer, out of its auto layout (toasts, banners, dialogs)
- A new screen beside the others: $.screen('Checkout', '<Header title="Checkout"/><col gap="12" p="16" w="fill"><Button>Pay</Button></col>', { gap: 16 }) (vertical, 390 wide, white unless set)
- .detach(): an instance as a plain frame, only when its component can't stretch; chain on, its ids change: .detach().find('text', { name: 'Amount' })
- .editProp('Label', { name, default }) .removeProp('Label'); .addSlot('Content') on a component, .resetSlot() on a slot
- Components: .toComponent('Card') → the component; .addVariants({ 'State=Default': null, 'State=Hover': v => v.find('text').set({…}) }) → the set, laid out; .addProp('Label', 'text' | 'bool' | 'swap', default, 'text', { name: 'Label' }) on a component or set; .replaceWithInstance('Card', { Title: '…' }); $.instance('Button', { props: {…} }).appendTo('#12:40')

Markup in one string literal (single-quoted, no ${}): <row>, <col> (auto layout: gap, p="v h", align="center", w="fill" | number | hug, h), <frame>, <text value="…" font-size font-weight fill>, <img src>, <rect>, <ellipse>, <svg>. A file's component is its own tag: <Button State="Disabled">Pay</Button>, <Toast message="Saved"/> (attributes set its properties and variants; words go to its text property); <instance component="Icon/Heart"/> for names that can't be tags. Use the file's components, $variables and styles; match the screen's look. Name a new part's root name="New: <what it is>".

Examples:
- a toast "Saved", on a copy: screen.overlay('<instance component="Toast" message="Saved"/>', 'bottom', 96)
- added to cart, on a copy: screen.find('#12:58').props({ Style: 'Secondary', Label: 'Added ✓' })
  screen.find('#12:55').hide()
- every price bold: $('text', { name: 'Price*' }).set({ fontWeight: 700 })

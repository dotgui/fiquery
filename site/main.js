// fiquery site: install tabs, the benchmark metric toggle, and the example tabs.
// The page works without this file; it shows the first tab of each and tokens.
(() => {
  const installs = [
    ['npm install fiquery'],
    ['claude plugin marketplace add dotgui/fiquery', 'claude plugin install fiquery@fiquery'],
    ['Plugins → Development → Import plugin from manifest…'],
  ]

  const examples = [
    "$('text', { name: 'Price*' }).set({ fontWeight: 700 })\n$('frame', { detachedFrom: 'Button', within: 'file' }).ids()\n$('#12:58').closest('frame', { name: 'Card*' })",
    "$('#12:58').props({ Label: 'Pay now' })\n$('#12:40').toComponent('Footer').addVariants({\n  'State=Default': null,\n  'State=Disabled': (v) => v.find('instance', { of: 'Button' }).props({ State: 'Disabled' }),\n})",
    "$('any', { fill: '#6c5ce7' }).bind('fill', 'color/primary')\nscreen.mode('Theme', 'Dark')\n$('text', { name: 'Price*' }).textStyle('Body/16 Bold')",
    "screen.overlay('<instance component=\"Toast\" message=\"Saved\"/>', 'bottom', 24)\n$.screen('Sketch', '<text value=\"Hello\" font-size=\"24\"/><Button>Continue</Button>', { gap: 16, p: 24 })",
    "$('instance').main().names()\n$('any', { fill: /^#/ }).names()\nscreen.outline()",
  ]

  // A tablist with arrow keys, Home and End, and a roving tabindex.
  const tablist = (list, panel, show) => {
    const tabs = [...list.querySelectorAll('[role="tab"]')]
    const select = (i, focus) => {
      tabs.forEach((t, j) => {
        t.setAttribute('aria-selected', String(i === j))
        t.tabIndex = i === j ? 0 : -1
      })
      panel.setAttribute('aria-labelledby', tabs[i].id)
      show(i)
      if (focus) tabs[i].focus()
    }
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(i, false))
      t.addEventListener('keydown', (e) => {
        const n = tabs.length
        const to = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key]
        if (to === undefined) return
        e.preventDefault()
        select(to, true)
      })
    })
  }

  // 1. Install tabs swap the command lines.
  const installPanel = document.getElementById('install-panel')
  tablist(document.querySelector('[data-tabs="install"]'), installPanel, (i) => {
    installPanel.replaceChildren(...installs[i].map((line) => {
      const row = document.createElement('div')
      row.className = 'install-line'
      const prompt = document.createElement('span')
      prompt.className = 'prompt'
      prompt.setAttribute('aria-hidden', 'true')
      prompt.textContent = '$ '
      row.append(prompt, line)
      return row
    }))
  })

  // 2. Benchmarks: Tokens or Lines. Each row carries "lines,tokens" for both ways.
  const fmt = new Intl.NumberFormat('en-US')
  const table = document.querySelector('.bench')
  const rows = [...table.querySelectorAll('.bench-row[data-fq]')]
  const metricButtons = [...document.querySelectorAll('[data-metric]')]
  const showMetric = (k) => {
    rows.forEach((row) => {
      const fq = Number(row.dataset.fq.split(',')[k])
      const api = Number(row.dataset.api.split(',')[k])
      row.querySelector('.bar-fq').style.width = Math.max((fq / api) * 100, 1.5) + '%'
      row.querySelector('.val-fq').textContent = fmt.format(fq)
      row.querySelector('.val-api').textContent = fmt.format(api)
    })
    table.setAttribute('aria-label', 'fiquery against the Plugin API, in ' + (k ? 'tokens' : 'lines'))
    metricButtons.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.metric) === k)))
  }
  metricButtons.forEach((b) => b.addEventListener('click', () => showMetric(Number(b.dataset.metric))))
  showMetric(1)

  // 3. "One line each" example tabs swap the code.
  const exPanel = document.getElementById('ex-panel')
  tablist(document.querySelector('[data-tabs="examples"]'), exPanel, (i) => {
    exPanel.querySelector('code').textContent = examples[i]
  })
})()

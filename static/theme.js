// Set the page palette before CSS loads. This preference is independent of every hero.
(() => {
  const themes = new Map([
    ['blue', 'Синий WSGuild'], ['black', 'Чёрный'], ['guild', 'Печать гильдии'],
    ['graphite', 'Графит'], ['ivory', 'Слоновая кость'], ['white', 'Белый'], ['emerald', 'Изумруд']
  ])
  const key = 'ccl.theme'
  const root = document.documentElement
  function apply(value) {
    root.dataset.theme = themes.has(value) ? value : 'blue'
    for (const select of document.querySelectorAll('ccl-theme select')) select.value = root.dataset.theme
    const meta = document.querySelector('meta[name=theme-color]')
    if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim() || '#080f1c'
  }
  try { apply(localStorage.getItem(key)) } catch { apply('blue') }
  addEventListener('storage', event => {
    if (event.key === key || event.key === null) apply(event.newValue)
  })
  class ThemeSelector extends HTMLElement {
    connectedCallback() {
      if (this.firstElementChild) return
      const label = document.createElement('label')
      label.textContent = 'Оформление'
      const select = document.createElement('select')
      for (const [value,name] of themes) select.add(new Option(name,value))
      select.value = root.dataset.theme
      const warning = document.createElement('small')
      warning.setAttribute('role','status')
      select.addEventListener('change', () => {
        if (!themes.has(select.value)) return
        apply(select.value)
        try {
          localStorage.setItem(key,select.value)
          warning.textContent = ''
        } catch {
          warning.textContent = 'Хранилище недоступно. Стиль действует до перезагрузки.'
        }
      })
      label.append(select)
      this.append(label,warning)
    }
  }
  customElements.define('ccl-theme',ThemeSelector)
  addEventListener('DOMContentLoaded', () => apply(root.dataset.theme))
})()

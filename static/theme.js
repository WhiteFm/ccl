// Apply the approved palette before the first paint. Only presentation preferences live here.
(() => {
  const themes = {
    sapphire: {"name":["Сапфир","Sapphire"],"base":"#0a1729","panel":"#11243c","raised":"#193958","line":"#497ba4","metal":"#82c7fc","bright":"#d9efff","ink":"#f3f8ff","soft":"#b6cfe8","hint":"#67dcff","cut":"#102337","onMetal":"#0a1729"},
    black: {"name":["Чёрный","Black"],"base":"#171618","panel":"#211f20","raised":"#343131","line":"#91573d","metal":"#ffc08a","bright":"#ffe2c2","ink":"#fff4ea","soft":"#dbbaa4","hint":"#ffb93f","cut":"#272426","onMetal":"#171618"},
    guild: {"name":["Печать гильдии","Guild Seal"],"base":"#1e0d18","panel":"#351422","raised":"#681b34","line":"#aa773f","metal":"#e8bb70","bright":"#ffe6a1","ink":"#fff1cf","soft":"#e4c4ab","hint":"#54d7bd","cut":"#42132b","onMetal":"#1e0d18"},
    graphite: {"name":["Графит","Graphite"],"base":"#0b0c11","panel":"#181d27","raised":"#2e3542","line":"#737e8f","metal":"#c2cfe6","bright":"#f1f7ff","ink":"#ebf2ff","soft":"#b7c4da","hint":"#71d1ff","cut":"#181b24","onMetal":"#0b0c11"},
    ivory: {"name":["Слоновая кость","Ivory"],"base":"#fffdf1","panel":"#f8f6e6","raised":"#eaebdc","line":"#7d896d","metal":"#375448","bright":"#183730","ink":"#203129","soft":"#3f564a","hint":"#006f5b","cut":"#f9f7e4","onMetal":"#fffdf1"},
    white: {"name":["Белый","White"],"base":"#ffffff","panel":"#fbfdff","raised":"#e5effc","line":"#5778a4","metal":"#1b4288","bright":"#0b2452","ink":"#0b1d3c","soft":"#314669","hint":"#1758d1","cut":"#f8fbff","onMetal":"#ffffff"},
    emerald: {"name":["Изумруд","Emerald"],"base":"#031b15","panel":"#07362b","raised":"#0a5948","line":"#5aab85","metal":"#d0f7b4","bright":"#f5ffe0","ink":"#eaffeb","soft":"#b3dfc3","hint":"#c3fc5f","cut":"#05382b","onMetal":"#031b15"}
  }
  const root = document.documentElement
  const themeKey = 'ccl.theme', layoutKey = 'ccl.layout'
  function get(key) {
    try { return localStorage.getItem(key) } catch { return null }
  }
  function apply(theme,layout) {
    if (theme==='blue' || !Object.hasOwn(themes,theme)) theme = 'sapphire'
    layout = layout === 'B' ? 'B' : 'A'
    const changed = theme !== root.dataset.theme || layout !== root.dataset.layout
    root.dataset.theme = theme
    root.dataset.layout = layout
    for (const [k,v] of Object.entries(themes[theme])) {
      if (k !== 'name') root.style.setProperty('--'+k,v)
    }
    const meta = document.querySelector('meta[name=theme-color]')
    if (meta) meta.content = themes[theme].base
    for (const select of document.querySelectorAll('ccl-theme select')) select.value = theme
    for (const b of document.querySelectorAll('ccl-layout button')) b.setAttribute('aria-pressed',String(b.value===layout))
    if (changed) document.dispatchEvent(new Event('ccl-appearance'))
  }
  function choose(control,key,value) {
    apply(key===themeKey ? value : root.dataset.theme, key===layoutKey ? value : root.dataset.layout)
    const notice = control.querySelector('[role=status]')
    try {
      localStorage.setItem(key,value)
      notice.textContent = ''
    } catch {
      notice.textContent = 'Хранилище недоступно. Выбор действует до перезагрузки.'
    }
  }
  const initial = get(themeKey)
  apply(initial,get(layoutKey))
  if (initial === 'blue') {
    try { localStorage.setItem(themeKey,'sapphire') } catch { /* still applied in memory */ }
  }
  addEventListener('storage',e=>{
    if (e.key===themeKey || e.key===layoutKey || e.key===null) apply(get(themeKey),get(layoutKey))
  })
  customElements.define('ccl-theme',class extends HTMLElement {
    connectedCallback() {
      if (this.firstElementChild) return
      this.innerHTML = '<label><ccl-icon data-icon="17" data-size="24" aria-hidden="true"></ccl-icon>Оформление<select></select></label><small role="status"></small>'
      const select = this.querySelector('select')
      for (const value of ['black','guild','graphite','ivory','white','emerald','sapphire']) select.add(new Option(themes[value].name[0],value))
      select.value = root.dataset.theme
      select.addEventListener('change',()=>choose(this,themeKey,select.value))
    }
  })
  customElements.define('ccl-layout',class extends HTMLElement {
    connectedCallback() {
      if (this.firstElementChild) return
      this.innerHTML = '<div role="group" aria-label="Компоновка снаряжения"><ccl-icon data-icon="19" data-size="26" aria-hidden="true"></ccl-icon><button type="button" value="A">A · С фигурой</button><button type="button" value="B">B · Слоты</button></div><small role="status"></small>'
      for (const b of this.querySelectorAll('button')) {
        b.setAttribute('aria-pressed',String(b.value===root.dataset.layout))
        b.addEventListener('click',()=>choose(this,layoutKey,b.value))
      }
    }
  })
})()

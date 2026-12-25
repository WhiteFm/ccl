import {books, ref, rich} from './knowledge.js'
import {esc} from './model.js'

const rarityOrder = ['Обычный', 'Необычный', 'Редкий', 'Очень редкий', 'Легендарный']
const methods = {
  standard:'Изготовление', fast:'Быстрое изготовление', magic:'Магический предмет',
  scribe:'Написание свитка', brew:'Варка зелья', poison:'Яд', meal:'Блюдо', treat:'Угощение'
}
const fold = text => text.trim().toLowerCase().replaceAll('ё', 'е')
const decimal = n => n.toLocaleString('ru-RU', {maximumFractionDigits: 4})
const itemLink = id => ref('items', id)
const options = (values, chosen, label = x => x) => values.map(value =>
  `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(label(value))}</option>`
).join('')

// Forms share the probability of a single table row. Never draw a random item ID.
export function lootTables(items) {
  const tables = new Map()
  for (const [id, item] of Object.entries(items)) {
    for (const {theme, min, max, page} of item.loot || []) {
      if (!tables.has(theme)) tables.set(theme, new Map())
      const rarities = tables.get(theme)
      if (!rarities.has(item.rarity)) rarities.set(item.rarity, new Map())
      const table = rarities.get(item.rarity)
      if (!table.has(min)) table.set(min, {min, max, page, ids: []})
      const row = table.get(min)
      if (row.max !== max || row.page !== page) throw Error('Несогласованный диапазон таблицы.')
      row.ids.push(id)
    }
  }
  return tables
}

export function lootAt(tables, theme, rarity, roll) {
  if (!Number.isInteger(roll) || roll < 1 || roll > 100) throw Error('Введите целое число от 1 до 100.')
  for (const row of tables.get(theme)?.get(rarity)?.values() || []) {
    if (row.min <= roll && roll <= row.max) return row
  }
  throw Error('Для этого сочетания нет строки в таблице.')
}

export const rollD100 = () => Math.floor(Math.random() * 100) + 1

export function recipeTotals(recipe, batches) {
  if (!Number.isInteger(batches) || batches < 1 || batches > 999) throw Error('Укажите от 1 до 999 полных партий.')
  // Multiply the printed amounts, including half-days. Unknown costs must stay unknown.
  return {
    cost: recipe.cost == null ? null : Number((recipe.cost * batches).toFixed(4)),
    days: recipe.days == null ? null : recipe.days * batches,
    count: typeof recipe.batch === 'string' ? `${batches} × (${recipe.batch.replace('PB', 'БМ')})`
      : batches * (recipe.batch ?? 1)
  }
}

export function treasurePage() {
  const themes = [...lootTables(books.items).keys()].sort((a,b) => a.localeCompare(b, 'ru'))
  return `<div class="wrap page" data-treasure-page>
    <div class="page-title"><div><h1>Сокровища и ремесло</h1>
      <p>Подготовьте награду и оцените затраты на изготовление. Карточка героя не изменится.</p>
    </div><a class="secondary btn" href="#catalog">Справочник</a></div>
    <div class="treasure-grid">
      <section class="panel">
        <h2>Случайная добыча</h2>
        <div class="build-options">
          <label>Тема<select id="loot-theme">${options(themes, 'Вооружение')}</select></label>
          <label>Редкость<select id="loot-rarity">${options(rarityOrder, 'Необычный')}</select></label>
        </div>
        <div class="build-options">
          <label>Бросок к100<input type="number" id="loot-number" value="86" min="1" max="100" required></label>
          <div class="actions"><button type="button" class="primary" id="loot-roll">Бросить к100</button></div>
        </div>
        <div id="loot-result" aria-live="polite"></div>
        <small>Введите свой результат или бросьте кость. На процентных костях 00 означает 100.</small>
      </section>
      <section class="panel" id="craft-panel">
        <h2>Изготовление</h2>
        <label>Найти рецепт<input type="search" id="craft-query" placeholder="Например, зелье лечения" autocomplete="off"></label>
        <small id="craft-count"></small>
        <label>Предмет<select id="craft-item"></select></label>
        <label>Число партий<input type="number" id="craft-batches" min="1" max="999" value="1" required></label>
        <div id="craft-result" aria-live="polite"></div>
        <small>Расчёт для одного мастера. Для работы по дням взяты смены по 8 часов. Уточните дополнительные условия в книге.</small>
      </section>
    </div>
  </div>`
}

function showRecipe(recipe, batches) {
  const {count, days, cost} = recipeTotals(recipe, batches)
  const tools = recipe.tool ? [recipe.tool] : recipe.tools || []
  const base = recipe.baseId ? `<p>Основа отдельно · ${itemLink(recipe.baseId)}</p>` : ''
  const skill = recipe.skill === 'arcana' ? `<p>Требуется владение навыком «${rich('Тайная магия')}».</p>` : ''
  const components = recipe.method === 'scribe' ? '<p>Дополнительно нужны компоненты заклинания.</p>' : ''
  return `<div class="explain"><b>${esc(methods[recipe.method])}</b> · ${recipe.source === 'tm' ? 'ТМ' : 'ПХБ'}, с. ${recipe.page}
    <div class="pair"><span>Выход, шт.</span><b>${esc(count)}</b></div>
    <div class="pair"><span>Материалы</span><b>${cost == null ? 'По условиям' : decimal(cost) + ' зм'}</b></div>
    <div class="pair"><span>Время</span><b>${days == null ? 'По условиям' : decimal(days) + ' дн.'}</b></div>
    <p>${tools.length > 1 ? 'Подходящий инструмент' : 'Инструмент'} · ${tools.map(itemLink).join(' / ')}</p>
    ${base}${skill}${components}
  </div>`
}

export function mountTreasure(root) {
  const page = root.matches?.('[data-treasure-page]') ? root : root.querySelector('[data-treasure-page]')
  if (!page) return
  const get = id => page.querySelector('#' + id)
  const items = books.items
  const tables = lootTables(items)
  const names = id => items[id].name
  const recipes = Object.keys(items).filter(id => items[id].craft?.length)
    .sort((a,b) => names(a).localeCompare(names(b), 'ru'))
  const search = get('craft-query'), item = get('craft-item'), number = get('loot-number')

  function craft() {
    const target = get('craft-result')
    const entry = items[item.value]
    if (!entry?.craft) { target.textContent = ''; return }
    try {
      const blocks = entry.craft.map(r => showRecipe(r, Number(get('craft-batches').value)))
      target.innerHTML = `<h3>${itemLink(item.value)}</h3>` +
        (blocks.length > 1 ? '<p>Выберите один из способов.</p>' : '') + blocks.join('')
    } catch (error) { target.textContent = error.message }
  }

  function searchCraft(preferred) {
    const q = fold(search.value)
    const matches = recipes.filter(id => !q || fold([items[id].name, items[id].nameEn, items[id].family].join(' ')).includes(q))
    const subset = matches.slice(0, 60)
    if (preferred && matches.includes(preferred) && !subset.includes(preferred)) { subset.pop(); subset.unshift(preferred) }
    item.innerHTML = options(subset, preferred, names)
    item.disabled = !subset.length
    get('craft-count').textContent = !matches.length ? 'Нет рецептов. Измените запрос.' :
      (matches.length > subset.length ? `Показано ${subset.length} из ${matches.length}. Уточните поиск.` : `Найдено · ${matches.length}`)
    craft()
  }

  function showForm(id) {
    const selected = items[id]
    get('loot-item').innerHTML = `<h3>${itemLink(id)}</h3>
      <p>${esc(selected.category)}${selected.attunement ? ' · Требуется настройка' : ''}</p>
      ${selected.price != null ? `<p>${selected.estimatedPrice ? 'Ориентир' : 'Цена'} · ${decimal(selected.price)} зм</p>` : ''}
      ${selected.craft ? `<button type="button" class="link" id="loot-recipe">Рассчитать изготовление →</button>` : ''}`
    const action = get('loot-recipe')
    if (action) action.onclick = () => {
      search.value = selected.name
      get('craft-batches').value = '1'
      searchCraft(id)
      get('craft-batches').focus()
    }
  }

  function lookup() {
    const target = get('loot-result')
    try {
      const row = lootAt(tables, get('loot-theme').value, get('loot-rarity').value, Number(number.value))
      const [id] = row.ids
      const range = row.min === row.max ? String(row.min) : row.min + '–' + row.max
      const forms = row.ids.length > 1 ? `<p>${esc(items[id].family)}. Бросок определил группу. Выберите подходящую форму по ситуации.</p>
        <label>Варианты · ${row.ids.length}<select id="loot-variant">${options(row.ids, id, names)}</select></label>` : ''
      target.innerHTML = `<div class="explain"><small>к100 · ${number.valueAsNumber} · диапазон ${range} · ТМ, с. ${row.page}</small>
        ${forms}<section id="loot-item"></section></div>`
      const variant = get('loot-variant')
      if (variant) variant.onchange = () => showForm(variant.value)
      showForm(id)
    } catch (error) { target.textContent = error.message }
  }

  // Every handler belongs to this page's own controls. Replacing the page drops them.
  get('loot-theme').onchange = lookup
  get('loot-rarity').onchange = lookup
  number.oninput = lookup
  get('loot-roll').onclick = () => { number.value = String(rollD100()); lookup() }
  search.oninput = () => searchCraft()
  item.onchange = craft
  get('craft-batches').oninput = craft
  lookup()
  searchCraft('potion_of_healing')
}

import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile} from 'node:fs/promises'

globalThis.document = {documentElement: {dataset: {mode: 'demo'}}}
const {books} = await import('../static/knowledge.js')
const {lootTables, lootAt, recipeTotals, rollD100, treasurePage, mountTreasure} =
    await import('../static/treasure.js')
const source = await readFile(new URL('../data/items.json', import.meta.url), 'utf8')
books.items = JSON.parse(source)
const tables = lootTables(books.items)

test('each of 2,000 rolls leads to exactly one range, independent of how many forms it has', () => {
    let count = 0, forms = 0
    assert.equal(tables.size, 4)
    for (const [theme, rarities] of tables) {
        assert.equal(rarities.size, 5)
        for (const [rarity, ranges] of rarities) {
            count += ranges.size
            for (const row of ranges.values()) {
                forms += row.ids.length
                assert.equal(row.ids.length, new Set(row.ids).size)
                assert.ok(row.page > 0)
                for (const id of row.ids) assert.equal(books.items[id].rarity, rarity)
            }
            for (let n = 1; n <= 100; n++) {
                const exact = [...ranges.values()].filter(r => r.min <= n && n <= r.max)
                assert.equal(exact.length, 1)
                assert.equal(lootAt(tables, theme, rarity, n), exact[0])
            }
        }
    }
    assert.equal(count, 544)
    assert.equal(forms, 2454)
})

test('all weapon forms share 86–90, with no extra chance for a large family', t => {
    const lookup = n => lootAt(tables, 'Вооружение', 'Необычный', n)
    const result = lookup(86)
    assert.equal(result.ids.length, 38)
    assert.ok(result.ids.includes('dagger_plus_1'))
    assert.equal(result, lookup(90))
    assert.notEqual(result, lookup(91))
    assert.equal(lookup(50).ids.length, 1)
    for (const bad of [0, -1, 101, 2.2, NaN, '86', null]) assert.throws(() => lookup(bad))
    assert.throws(() => lootAt(tables, 'Нет такой темы', 'Редкий', 50))
    const random = t.mock.method(Math, 'random', () => 0)
    assert.equal(rollD100(), 1)
    random.mock.mockImplementation(() => 1 - Number.EPSILON)
    assert.equal(rollD100(), 100)
})

test('recipe totals respect batches, fractional days, missing values and separate bases', () => {
    const total = (id, count) => recipeTotals(books.items[id].craft[0], count)
    assert.deepEqual(total('arrows', 3), {count: 60, cost: 1.5, days: 3})
    assert.deepEqual(total('dagger_plus_1', 2), {count: 2, cost: 400, days: 20})
    assert.deepEqual(total('potion_of_healing', 4), {count: 4, cost: 100, days: 4})
    assert.deepEqual(total('chef_treat', 2), {count: '2 × (БМ)', cost: null, days: null})
    assert.equal(recipeTotals({days: 2.5, cost: 0.05}, 3).cost, 0.15)
    assert.equal(recipeTotals({days: 2.5, cost: 0.05}, 3).days, 7.5)
    for (const value of [0, -1, 2.5, 1000, NaN, true, '1']) {
        assert.throws(() => total('arrows', value))
    }
})

// Small local double for the form controls. The app root never receives handlers.
test('mount, change variant, open its recipe, search, reroll and handle empty results', t => {
    const markup = treasurePage()
    assert.match(markup, /data-treasure-page/)
    assert.doesNotMatch(markup, /data-act=/)
    const fields = {}
    function control(id, value = '') {
        fields[id] = {
            value, focus() {}, get valueAsNumber() { return Number(this.value) },
            set innerHTML(html) {
                this.html = html
                if (id === 'loot-result') {
                    if (html.includes('id="loot-variant"')) control('loot-variant')
                    else delete fields['loot-variant']
                    control('loot-item')
                }
                if (id === 'loot-item' && html.includes('id="loot-recipe"')) control('loot-recipe')
                if (id === 'craft-item') {
                    this.value = (html.match(/<option value="([^"]+)" selected/) ||
                                  html.match(/<option value="([^"]+)"/) || [null, ''])[1]
                }
            },
        }
    }
    for (const [, id] of markup.matchAll(/ id="([^"]+)"/g)) control(id)
    fields['loot-theme'].value = 'Вооружение'
    fields['loot-rarity'].value = 'Необычный'
    fields['loot-number'].value = '86'
    fields['craft-batches'].value = '1'
    const page = {querySelector: selector => fields[selector.slice(1)]}
    mountTreasure({querySelector: () => page})
    assert.match(fields['loot-result'].html, /Варианты · 38/)
    fields['loot-variant'].value = 'dagger_plus_1'
    fields['loot-variant'].onchange()
    assert.match(fields['loot-item'].html, /data-id="dagger_plus_1"/)
    fields['loot-recipe'].onclick()
    assert.equal(fields['craft-item'].value, 'dagger_plus_1')
    assert.match(fields['craft-result'].html, /data-id="dagger"/)
    fields['craft-query'].value = 'ЗЕЛЬЕ ЛЕЧЕНИЯ'
    fields['craft-query'].oninput()
    fields['craft-batches'].value = '3'
    fields['craft-batches'].oninput()
    assert.match(fields['craft-result'].html, /75 зм/)
    fields['craft-query'].value = 'No such item!'
    fields['craft-query'].oninput()
    assert.ok(fields['craft-item'].disabled)
    assert.equal(fields['craft-result'].textContent, '')
    t.mock.method(Math, 'random', () => 0.49)
    fields['loot-roll'].onclick()
    assert.equal(fields['loot-number'].value, '50')
    assert.match(fields['loot-item'].html, /potion_of_giant_strength_hill/)
    assert.deepEqual(books.items, JSON.parse(source))
})

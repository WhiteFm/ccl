// Local in-memory browser adapter checks. No browser profile or network is used.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculate, demoRequest} from '../static/demo.js';

const rules = JSON.parse(readFileSync(new URL('../data/rules.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const fixture = {
    name: ' Морин ', portrait: 'warden', classId: 'fighter', speciesId: 'dwarf',
    backgroundId: 'soldier', armorId: 'chain_shield', skills: ['perception', 'survival'],
    base: {str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8},
    bonus: {str: 2, dex: 0, con: 1, int: 0, wis: 0, cha: 0},
};

if (process.argv.includes('--parity')) {
    // Python's test suite passes valid choices and independently computed full results.
    const cases = JSON.parse(readFileSync(0, 'utf8'));
    for (const [data, expected] of cases) assert.deepEqual(calculate(data, rules), expected);
    console.log(cases.length);
} else {
    let calls = 0;
    globalThis.fetch = async path => {
        assert.equal(path, './data/rules.json');
        calls++;
        return {ok: true, json: async () => rules};
    };
    const storage = new Map([['unrelated', 'unchanged']]);
    // Keep this test independent of Node's experimental Web Locks lifecycle.
    Object.defineProperty(globalThis, 'navigator', {
        configurable: true, value: {locks: {request: async (_key, fn) => fn()}},
    });
    // Node's native localStorage getter can be read-only or require a file.
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            get length() { return storage.size; },
            key: i => [...storage.keys()][i],
            getItem: key => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, value),
        },
    });
    assert.deepEqual(await demoRequest('/session'), {user: null, csrf: '', rules});
    const {stats} = await demoRequest('/preview', 'POST', {data: fixture});
    assert.deepEqual([stats.hp, stats.ac, stats.pb, stats.gold, stats.passive], [13, 18, 2, 120, 12]);
    assert.equal(stats.mods.cha, -1);
    assert.equal(stats.saves.str, 5);
    for (const patch of [
        {skills: ['perception', 'perception']}, {skills: ['athletics', 'history']},
        {base: {...fixture.base, str: true}}, {bonus: {...fixture.bonus, int: 1, con: 0}},
        {armorId: 'toString'}, {speciesId: '__proto__'}, {classId: 'constructor'},
        {name: ''}, {notes: 'x'.repeat(1501)}, {portrait: []}, {stats: {ac: 50}},
    ]) {
        await assert.rejects(demoRequest('/characters', 'POST', {data: {...fixture, ...patch}}));
    }
    assert.equal((await demoRequest('/characters')).cards.length, 0);
    const {card} = await demoRequest('/characters', 'POST', {data: fixture});
    assert.equal(card.data.name, 'Морин');
    assert.equal(card.status, 'draft');
    const path = '/characters/' + card.id;
    for (const blocked of ['/register', '/login', '/queue', path + '/status']) {
        await assert.rejects(demoRequest(blocked, 'POST', {action: 'approve'}), /сервере/);
    }
    assert.deepEqual((await demoRequest(path)).card, card);
    const change = {version: 1, data: {...fixture, notes: 'Путь\nдомой.', armorId: 'none'}};
    const edited = await demoRequest(path, 'PUT', change);
    assert.equal(edited.card.stats.ac, 12);
    assert.equal(edited.card.version, 2);
    await assert.rejects(demoRequest(path, 'PUT', change), /изменилась/);
    assert.deepEqual((await demoRequest(path)).events.map(e => e.action), ['edit', 'create']);
    const key = [...storage.keys()].find(k => k.endsWith('.' + card.id));
    const record = JSON.parse(storage.get(key));
    storage.set(key, JSON.stringify({...record, stats: {ac: 50}, status: 'approved', owner: 'forged'}));
    assert.deepEqual((await demoRequest(path)).card, edited.card);
    storage.set(key, JSON.stringify({...record, dates: ['broken']}));
    await assert.rejects(demoRequest(path), /прочитать/);
    const second = await demoRequest('/characters', 'POST', {data: fixture});
    const remaining = await demoRequest('/characters');
    assert.ok(remaining.warning);
    assert.deepEqual(remaining.cards, [second.card]);
    assert.equal(storage.get('unrelated'), 'unchanged');
    assert.equal(calls, 1);
    console.log('Static demo checks passed.');
}

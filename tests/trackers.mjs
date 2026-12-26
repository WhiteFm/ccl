import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {validated, calculate} from '../static/demo.js';
import {adaptPlay, coinValues, conditionIds, rest} from '../static/play.js';
import {readCharacter} from '../static/portable.js';

globalThis.document = {documentElement: {dataset: {mode: 'demo'}}};
const {initRules, template} = await import('../static/model.js');
const {upgrade} = await import('../static/advancement.js');
const {loadBooks} = await import('../static/knowledge.js');
const {combatTrackers, walletControls, readPlay, playPanel, changeWallet} = await import('../static/session.js');
const read = async path => JSON.parse(await readFile(new URL('../' + path, import.meta.url), 'utf8'));
globalThis.fetch = async path => ({ok: true, json: () => read(path)});
const rules = await read('data/rules.json');
initRules(rules);
const books = await loadBooks();
const wallet = {gp: 5, cp: 2, sp: 4, ep: 1, pp: 0};
const total = w => Object.entries(w).reduce((sum, [k, n]) => sum + n * coinValues[k], 0);
const asFile = data => new Blob([JSON.stringify({schemaVersion: 2, rulesVersion: 'CCL-2024-v2', data})]);

function fields(entries) {
    const f = new FormData();
    for (const [k,v] of Object.entries({xp: 25, tempHp: 1, current: 0, 'fighter.second_wind': 1, ...entries})) {
        for (const n of [v].flat()) f.append(k, String(n));
    }
    return f;
}

test('combat controls, checkbox clearing, HP recovery and structural changes', () => {
    const d = upgrade(template(0)), s = calculate(d, rules);
    const html = combatTrackers(d, s);
    assert.equal((html.match(/name="successes"/g) || []).length, 3);
    assert.equal((html.match(/name="failures"/g) || []).length, 3);
    assert.equal((html.match(/name="conditions"/g) || []).length, 14);
    assert.equal(conditionIds(books).includes('exhaustion'), false);
    assert.doesNotMatch(combatTrackers(d, s, true), /type="submit"/);
    const marked = readPlay(d, fields({
        combatTrackers: 1, heroicInspiration: 'heroic_inspiration', exhaustion: 2,
        successes: [1, 2], failures: 1, conditions: ['poisoned', 'prone']
    }));
    assert.equal(marked.play.heroicInspiration, true);
    assert.equal(marked.play.exhaustion, 2);
    assert.deepEqual(marked.play.conditions, ['poisoned', 'prone']);
    assert.deepEqual(marked.play.deathSaves, {successes: 2, failures: 1});
    assert.equal(marked.play.damage, s.hp);
    const healed = readPlay(marked, fields({current: 1}));
    assert.equal(healed.play.deathSaves, undefined);
    assert.equal(healed.play.heroicInspiration, true);
    const cleared = readPlay(marked, fields({combatTrackers: 1, exhaustion: 0}));
    for (const key of ['heroicInspiration', 'conditions', 'exhaustion', 'deathSaves']) assert.ok(!(key in cleared.play));
    adaptPlay(marked, {...s, hp: s.hp + 1}, books);
    assert.equal(marked.play.deathSaves, undefined);
    assert.ok(!d.play.conditions);
});

test('both rests preserve notes and coins, long rest updates human inspiration and exhaustion across tabs', () => {
    const d = upgrade({...template(0), speciesId: 'human'});
    const s = calculate(d, rules);
    const sheet = {notes: [{title: 'Привал', body: 'Переправа'}]};
    Object.assign(d.play, {wallet, sheet, exhaustion: 2, conditions: ['blinded'], damage: s.hp,
        deathSaves: {successes: 1, failures: 0}});
    const original = structuredClone(d);
    rest(d, s, books, false);
    assert.deepEqual(d, original);
    rest(d, s, books, true);
    assert.equal(d.play.deathSaves, undefined);
    assert.equal(d.play.exhaustion, 1);
    assert.equal(d.play.heroicInspiration, true);
    const panel = playPanel(d, s);
    assert.match(panel, /name="restInspiration" value="1"/);
    assert.match(panel, /name="restExhaustion" value="1"/);
    const saved = readPlay(original, fields({current: s.hp, restInspiration: 1, restExhaustion: 1}));
    for (const key of ['deathSaves', 'heroicInspiration', 'exhaustion', 'wallet', 'conditions', 'sheet']) {
        assert.deepEqual(saved.play[key], d.play[key]);
    }
});

test('wallet starts at calculated gold, accepts a distinct balance and never changes the build', () => {
    const d = upgrade(template(0)), s = calculate(d, rules);
    const html = walletControls(d, {...s, gold: 12.35});
    assert.match(html, /name="wallet-gp" [^>]+value="12"/);
    assert.match(html, /name="wallet-sp" [^>]+value="3"/);
    assert.match(html, /name="wallet-cp" [^>]+value="5"/);
    assert.doesNotMatch(walletControls(d, s, true), /wallet-add|wallet-spend|type="submit"/);
    const f = fields({walletList: 'initial', 'wallet-gp': s.gold, 'wallet-cp': 0, 'wallet-sp': 0, 'wallet-ep': 0, 'wallet-pp': 0});
    assert.equal(readPlay(d, f).play.wallet, undefined);
    for (const [key, count] of Object.entries(wallet)) f.set('wallet-' + key, String(count));
    const updated = readPlay(d, f);
    assert.deepEqual(updated.play.wallet, wallet);
    assert.deepEqual(updated.build, d.build);
    assert.equal(calculate(updated, rules).gold, s.gold);
    f.delete('wallet-sp');
    assert.throws(() => readPlay(d, f));
});

test('adding or spending coins preserves exact copper value and avoids overdraft', () => {
    for (const [key, unit] of Object.entries(coinValues)) {
        const richer = changeWallet(wallet, key, 3, false);
        assert.equal(total(richer), total(wallet) + 3 * unit);
        assert.deepEqual(changeWallet(richer, key, 3, true), wallet);
    }
    const change = changeWallet(wallet, 'sp', 5, true);
    assert.equal(total(change), total(wallet) - 50);
    assert.ok(Object.values(change).every(n => Number.isInteger(n) && n >= 0));
    assert.throws(() => changeWallet(wallet, 'pp', 1, true), /Недостаточно/);
    for (const n of [0, -1, 0.1, '1', NaN, 1e9]) assert.throws(() => changeWallet(wallet, 'gp', n, false));
    assert.throws(() => changeWallet(wallet, 'gp', 999999999, false));
    assert.throws(() => changeWallet(wallet, 'gold', 1, false));
});

test('strict import of optional counters, balances and player notes', async () => {
    const d = upgrade(template(0));
    Object.assign(d.play, {wallet, damage: calculate(d, rules).hp, heroicInspiration: false, exhaustion: 6,
        conditions: conditionIds(books), deathSaves: {successes: 3, failures: 2}, sheet: {notes: [{title: 'Ёж', body: 'Лес'}]}});
    assert.deepEqual(await readCharacter(asFile(d), rules), d);
    for (const patch of [
        {wallet: null}, {wallet: {gp: 3}}, {wallet: {...wallet, ep: false}}, {wallet: {...wallet, gp: -1}},
        {wallet: {...wallet, ownerId: 1}}, {conditions: ['exhaustion']}, {conditions: ['prone', 'prone']},
        {conditions: ['system']}, {conditions: false}, {exhaustion: 7}, {exhaustion: '5'}, {heroicInspiration: 0},
        {damage: 0}, {deathSaves: {successes: 3, failures: 3}}, {deathSaves: {successes: 1.5, failures: 0}},
        {deathSaves: {successes: 1, failures: 0, status: 'approved'}}, {sheet: {active: 3}}, {sheet: {ownerId: 7}}
    ]) {
        const bad = {...d, play: {...d.play, ...patch}};
        assert.throws(() => validated(bad, rules));
        await assert.rejects(readCharacter(asFile(bad), rules));
    }
});

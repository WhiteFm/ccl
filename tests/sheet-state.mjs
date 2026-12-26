import assert from 'node:assert/strict';
import {resolveObjectURL} from 'node:buffer';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {validated} from '../static/demo.js';
import {downloadCharacter, readCharacter} from '../static/portable.js';
import {reconcileGear, validateSheet} from '../static/sheetState.js';

globalThis.document = {documentElement: {dataset: {mode: 'demo'}}};
const {initRules, template} = await import('../static/model.js');
const {upgrade} = await import('../static/advancement.js');
const {loadBooks} = await import('../static/knowledge.js');
const {editable, applyCommand, forge, notePanel, loadout, localItems, editor} = await import('../static/controls.js');
const read = async path => JSON.parse(await readFile(new URL('../' + path, import.meta.url), 'utf8'));
globalThis.fetch = async path => ({ok: true, json: () => read(path)});
const rules = await read('data/rules.json');
initRules(rules);
await loadBooks();

const id = 'custom_0123456789abcdef01234567';
const ring = {
    id, name: 'Кольцо «Север»', kind: 'ring', qty: 2, cp: 14, grams: 5,
    type: 'Реликвия', damage: '', damageType: '', scaling: '', properties: 'Гравировка',
    protection: 'КЗ +90', requires: 'Владелец', effects: 'Ёж на печати.\n<Собственное описание>',
};
const note = {title: 'Мост', body: 'Берег\n<Заметка> & «Путь»'};

function hero() {
    const d = upgrade(template(0));
    d.build.items = [{id: 'dagger', qty: 2, attuned: false}];
    d.play.sheet = {
        notes: [{...note}], extra: {vision: 'Свет', tools: 'Игла'}, items: [{...ring}], active: 2,
        gear: {ring1: id, ring2: id, main1: 'dagger', off1: 'dagger', main2: 'dagger', off2: 'dagger'},
    };
    return d;
}

function form(values) {
    const f = new FormData();
    for (const [k,v] of Object.entries(values)) f.set(k, String(v));
    return f;
}

function exported(d) {
    let output;
    document.body = {append() {}};
    document.createElement = tag => {
        assert.equal(tag, 'a');
        return {click() { output = resolveObjectURL(this.href); }, remove() {}};
    };
    try {
        downloadCharacter(d, rules);
        assert.ok(output instanceof Blob);
        return output;
    } finally {
        delete document.body;
        delete document.createElement;
    }
}

test('two alternative sets share stock, worn items consume a copy in each set', () => {
    const d = hero(), sheet = d.play.sheet, inv = d.build.items;
    const before = structuredClone(d);
    validateSheet({}, []);
    validateSheet(sheet, inv);
    assert.deepEqual(d, before);
    for (const gear of [
        {...sheet.gear, belt: 'dagger'}, {...sheet.gear, cloak: id},
        {main3: id}, {off2: 'unknown'}, {head: 3}, {ring1: [id]},
    ]) assert.throws(() => validateSheet({...sheet, gear}, inv));
    for (const active of [1, 2]) {
        assert.throws(() => validateSheet({...sheet, active}, [{id: 'dagger', qty: 1}]));
    }
    assert.throws(() => validateSheet(sheet, [...inv, {id, qty: 1}]));
});

test('reconciliation follows explicit quantity changes and keeps labels, notes and the active set', () => {
    const d = hero(), sheet = d.play.sheet;
    d.build.items[0].qty = 1;
    sheet.items[0].qty = 1;
    assert.throws(() => validated(d, rules));
    reconcileGear(d);
    assert.deepEqual(sheet.gear, {ring1: id, main1: 'dagger', main2: 'dagger'});
    assert.equal(sheet.active, 2);
    assert.equal(sheet.items[0].effects, ring.effects);
    assert.deepEqual(sheet.notes, [note]);
    const once = structuredClone(d);
    reconcileGear(d);
    assert.deepEqual(d, once);
    d.build.items = [];
    reconcileGear(d);
    assert.deepEqual(sheet.gear, {ring1: id});
    sheet.items = [];
    reconcileGear(d);
    assert.deepEqual(sheet.gear, {});
    validated(d, rules);
    const old = template(0), plain = structuredClone(old);
    reconcileGear(old);
    assert.deepEqual(old, plain);
});

test('remove an equipped stack at zero quantity even when "take off all" was selected', () => {
    const d = hero();
    globalThis.confirm = () => true;
    try {
        assert.equal(applyCommand(d, 'stack', 'dagger', form({qty: 0, wear: 'remove'})), true);
        assert.deepEqual(d.build.items, []);
        assert.deepEqual(d.play.sheet.gear, {ring1: id, ring2: id});
        assert.equal(applyCommand(d, 'deleteItem', id, form({})), true);
        assert.deepEqual(d.play.sheet.gear, {});
        assert.deepEqual(d.play.sheet.items, []);
        validated(d, rules);
    } finally {
        delete globalThis.confirm;
    }
});

test('personal item and note editing uses the real controls and keeps descriptions as plain text', () => {
    const blank = upgrade(template(0));
    const card = {data: blank, ownerId: 5, status: 'draft'};
    assert.throws(() => editable(card, {id: 6}, false));
    assert.throws(() => editable({...card, status: 'submitted'}, {id: 5}, false));
    const d = editable(card, {id: 5}, false);
    applyCommand(d, 'note', 'new', form({caption: note.title, body: note.body}));
    applyCommand(d, 'item', 'new', form({...ring, caption: ring.name}));
    const sheet = d.play.sheet, generated = sheet.items[0].id;
    assert.match(generated, /^custom_[0-9a-f]{24}$/);
    assert.deepEqual(sheet.notes, [note]);
    assert.deepEqual(sheet.items[0], {...ring, id: generated});
    applyCommand(d, 'slot', 'ring1', form({wear: generated}));
    applyCommand(d, 'slot', 'ring2', form({wear: generated}));
    applyCommand(d, 'swap', '', form({}));
    applyCommand(d, 'item', generated, form({...ring, caption: 'Кольцо <Лёд>', qty: 1}));
    assert.deepEqual(sheet.gear, {ring1: generated});
    assert.equal(sheet.active, 2);
    assert.equal(sheet.items[0].id, generated);
    assert.equal(blank.play.sheet, undefined);
    for (const html of [forge(d, true), loadout(d, true), localItems(d, true), editor(d, 'item', generated)]) {
        assert.match(html, /Кольцо &lt;Лёд&gt;/);
        assert.doesNotMatch(html, /<Лёд>|<Собственное описание>/);
    }
    assert.match(forge(d, false), /&lt;Собственное описание&gt;/);
    assert.match(notePanel(d, false), /&lt;Заметка&gt; &amp;/);
    assert.doesNotMatch(notePanel(d, false) + forge(d, false) + loadout(d, false), /data-act="sheet"/);
    assert.throws(() => applyCommand(structuredClone(d), 'slot', 'ring2', form({wear: generated})), /экземпляров/);
    validated(d, rules);
});

test('personal field boundaries and invalid or repeated identifiers', () => {
    const longNote = {title: 'Ё'.repeat(80), body: '⚓'.repeat(2500)};
    const items = Array.from({length: 60}, (_, i) => ({
        ...ring, id: 'custom_' + i.toString(16).padStart(24, '0'), qty: 999, cp: 999999999, grams: 9999999,
        name: 'Я'.repeat(80), damage: 'Я'.repeat(160), effects: 'Ё'.repeat(1000),
    }));
    validateSheet({items, notes: Array(40).fill(longNote), extra: {resistances: 'Я'.repeat(160)}}, []);
    for (const patch of [
        null, [], {active: true}, {active: 3}, {notes: Array(41).fill(note)}, {notes: [{...note, title: '  '}]},
        {notes: [{...note, body: 'Я'.repeat(2501)}]}, {notes: [{...note, title: 'Ё\0'}]},
        {extra: {flight: '10'}}, {extra: {vision: 'Я'.repeat(161)}}, {items: [...items, ring]}, {items: [ring, ring]},
    ]) assert.throws(() => validateSheet(patch, []));
    for (const patch of [
        {id: 'dagger'}, {id: 'custom_' + 'Z'.repeat(24)}, {qty: 0}, {qty: true}, {qty: 1000}, {qty: 1.5},
        {cp: -1}, {cp: 1e9}, {grams: 1e7}, {name: ''}, {kind: 'skill'}, {effects: 'Ё'.repeat(1001)},
        {damageType: 'Я'.repeat(161)}, {properties: '\ud800'}, {requires: {}},
    ]) assert.throws(() => validateSheet({items: [{...ring, ...patch}]}, []));
});

test('the portable file retains player notes and stacks, never authorization or derived stats', async () => {
    const d = hero(), bare = structuredClone(d);
    delete bare.play.sheet;
    assert.deepEqual(validated(d, rules).stats, validated(bare, rules).stats);
    const file = exported(d);
    const envelope = JSON.parse(await file.text());
    assert.deepEqual(envelope, {schemaVersion: 2, rulesVersion: 'CCL-2024-v2', data: d});
    assert.deepEqual(await readCharacter(file, rules), d);
    for (const patch of [
        {status: 'approved'}, {ownerId: 5}, {role: 'moderator'}, {stats: {ac: 100}}, {extra: {ownerId: '5'}},
        {notes: [{...note, status: 'approved'}]}, {items: [{...ring, approved: true}]},
        {items: [{...ring, qty: 1}]}, {items: [{...ring, ownerId: 5}]},
    ]) {
        const bad = structuredClone(envelope);
        Object.assign(bad.data.play.sheet, patch);
        assert.throws(() => downloadCharacter(bad.data, rules), /заметки/);
        await assert.rejects(readCharacter(new Blob([JSON.stringify(bad)]), rules), /заметки/);
    }
    const large = hero();
    large.play.sheet.notes = Array(20).fill({title: 'Лес', body: 'Ё'.repeat(2000)});
    assert.throws(() => downloadCharacter(large, rules), /слишком велика|64 КиБ/);
    const oversized = new Blob([JSON.stringify({...envelope, data: large})]);
    await assert.rejects(readCharacter(oversized, rules), /64 КиБ/);
});

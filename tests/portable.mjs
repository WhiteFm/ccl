import assert from 'node:assert/strict';
import {resolveObjectURL} from 'node:buffer';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {downloadCharacter, readCharacter} from '../static/portable.js';

const rules = JSON.parse(await readFile(new URL('../data/rules.json', import.meta.url), 'utf8'));
const hero = {
    name: 'Ёрн Северный', portrait: 'warden', notes: 'Книга «Север».\n№ 3\t🦊\n{"путь":"Горы\\лес"}',
    classId: 'fighter', speciesId: 'dwarf', backgroundId: 'soldier', armorId: 'chain_shield',
    base: {str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8},
    bonus: {str: 2, dex: 0, con: 1, int: 0, wis: 0, cha: 0},
    skills: ['perception', 'survival'],
};
const envelope = {schemaVersion: 1, rulesVersion: 'SRD-5.2.1-2024-L1', data: hero};
const encode = value => new Blob([JSON.stringify(value)], {type: 'application/json'});

test('export and import Cyrillic names, notes, stable identifiers and no private fields', async () => {
    let saved, name, attached, removed;
    const link = {
        click() {
            assert.equal(attached, this);
            saved = resolveObjectURL(this.href);
            name = this.download;
        },
        remove() { removed = true; },
    };
    globalThis.document = {
        createElement(tag) { assert.equal(tag, 'a'); return link; },
        body: {append(element) { attached = element; }},
    };
    try {
        downloadCharacter(hero, rules);
    } finally {
        delete globalThis.document;
    }
    assert.ok(removed && saved instanceof Blob);
    assert.equal(name, 'CCL-Ёрн-Северный.json');
    assert.match(saved.type, /^application\/json/);
    assert.deepEqual(JSON.parse(await saved.text()), envelope);
    assert.deepEqual(await readCharacter(saved, rules), hero);
});

test('read exactly 64 KiB, reject larger, malformed UTF-8, invalid JSON and duplicates', async () => {
    const file = encode(envelope);
    const padded = new Blob([file, ' '.repeat(65536 - file.size)]);
    assert.deepEqual(await readCharacter(padded, rules), hero);
    await assert.rejects(readCharacter(new Blob([padded, ' ']), rules), /64 КиБ/);
    await assert.rejects(readCharacter(new Blob([]), rules), /непустой/);
    await assert.rejects(readCharacter(null, rules), /непустой/);
    await assert.rejects(readCharacter(new Blob(['{"bad":']), rules), /JSON/);
    const text = JSON.stringify(envelope);
    const [before, after] = text.split(hero.name);
    await assert.rejects(readCharacter(new Blob([before, Uint8Array.of(255), after]), rules), /UTF-8/);
    const dup = text.replace('"name":', '"\\u006eame":"Второе имя","name":');
    await assert.rejects(readCharacter(new Blob([dup]), rules), /повторяется/);
});

test('require an exact supported envelope', async () => {
    for (const bad of [hero, null, [], {}, {...envelope, status: 'approved'},
        {...envelope, schemaVersion: '1'}, {...envelope, schemaVersion: 2},
        {...envelope, rulesVersion: 'custom'}, {...envelope, data: null}]) {
        await assert.rejects(readCharacter(encode(bad), rules));
    }
});

test('reject omissions, injected fields, bad types and impossible choices both ways', async () => {
    const changes = [
        {xp: 200}, {ownerId: 5}, {owner: 'Пользователь'}, {status: 'approved'}, {stats: {hp: 50}},
        {version: 3}, {csrf: 'x'}, {name: 12}, {name: ' '}, {name: 'я'.repeat(41)},
        {notes: []}, {notes: 'а'.repeat(1501)}, {portrait: 'unknown'},
        {classId: 'toString'}, {armorId: []}, {speciesId: 3}, {backgroundId: 'custom'},
        {skills: ['perception', 'perception']}, {skills: [true, 'perception']},
        {base: {...hero.base, dex: '14'}}, {base: {...hero.base, hp: 100}},
        {bonus: {...hero.bonus, int: 1}}, {classId: 'wizard'},
    ];
    const missing = Object.keys(hero).map(key => {
        const data = {...hero};
        delete data[key];
        return data;
    });
    for (const data of missing.concat(changes.map(change => ({...hero, ...change})))) {
        await assert.rejects(readCharacter(encode({...envelope, data}), rules));
        assert.throws(() => downloadCharacter(data, rules), error => error.constructor === Error);
    }
});

// Exercise the real book loader and character file functions without a network or browser.
import assert from 'node:assert/strict';
import {resolveObjectURL} from 'node:buffer';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {validated, calculate} from '../static/demo.js';
import {adaptPlay, emptyPlay, resourceList, rest} from '../static/play.js';
import {downloadCharacter, readCharacter} from '../static/portable.js';

globalThis.document = {documentElement: {dataset: {mode: 'server'}}};
const {initRules, template} = await import('../static/model.js');
const {upgrade, addLevel, undoLevel} = await import('../static/advancement.js');
const {playPanel, readPlay} = await import('../static/session.js');
const {loadBooks, articleBody, clearNotes, readNotes} = await import('../static/knowledge.js');
const dataFile = async name => JSON.parse(await readFile(new URL('../data/' + name + '.json', import.meta.url), 'utf8'));
const rules = await dataFile('rules');
initRules(rules);
const requests = [];
globalThis.fetch = async path => {
    const [, name] = /^\.\/data\/(classes|feats|spells|items|terms)\.json$/.exec(path) || [];
    assert.ok(name, 'Only public catalogs may be loaded: ' + path);
    requests.push(name);
    return {ok: true, json: () => dataFile(name)};
};
const books = await loadBooks();
const encode = value => new Blob([JSON.stringify(value)], {type: 'application/json'});
const envelope = data => ({schemaVersion: 2, rulesVersion: 'CCL-2024-v2', data});

function wizard() {
    const d = upgrade(template(1));
    d.build.spells = ['magic_missile', 'shield'];
    d.build.items = [{id: 'dagger', qty: 2, attuned: false}];
    d.play.prepared = ['shield'];
    d.play.xp = 987;
    d.play.damage = 3;
    d.play.tempHp = 5;
    d.play.slots[0] = 2;
    return d;
}

function download(data) {
    let output, attached;
    const link = {
        click() {
            assert.equal(attached, this);
            output = resolveObjectURL(this.href);
        },
        remove() { attached = null; },
    };
    document.createElement = tag => { assert.equal(tag, 'a'); return link; };
    document.body = {append(element) { attached = element; }};
    try {
        downloadCharacter(data, rules);
        assert.equal(attached, null);
        assert.ok(output instanceof Blob);
        return output;
    } finally {
        delete document.createElement;
        delete document.body;
    }
}

test('migrate all six original presets without changing choices; repeat upgrade safely', async () => {
    for (let i = 0; i < 6; i++) {
        const original = template(i);
        const oldFile = encode({schemaVersion: 1, rulesVersion: 'SRD-5.2.1-2024-L1', data: original});
        const data = upgrade(await readCharacter(oldFile, rules));
        const {build, play, ...choices} = data;
        assert.deepEqual(choices, original);
        assert.deepEqual(build.levels, {[original.classId]: 1});
        assert.deepEqual(build.levelOrder, [original.classId]);
        assert.deepEqual(play, emptyPlay());
        const stats = validated(data, rules).stats;
        const old = validated(original, rules).stats;
        for (const k of ['hp', 'ac', 'pb', 'level', 'skills', 'saves', 'scores']) {
            assert.deepEqual(stats[k], old[k], original.classId + ': ' + k);
        }
        data.play.xp = 600;
        assert.deepEqual(upgrade(structuredClone(data)), data);
        const file = download(data);
        assert.deepEqual(JSON.parse(await file.text()), envelope(data));
        assert.deepEqual(await readCharacter(file, rules), data);
    }
});

test('read remaining HP, XP and available slots from the same fields as the game form', () => {
    const data = wizard(), before = structuredClone(data);
    const stats = validated(data, rules).stats;
    assert.equal(stats.level, 1);
    assert.match(playPanel(data, stats, true), /<fieldset disabled/);
    const form = new FormData();
    for (const [k, n] of Object.entries({xp: 90000, current: stats.hp - 1, tempHp: 3, 'slot-0': 1})) {
        form.set(k, String(n));
    }
    const edited = readPlay(data, form);
    assert.deepEqual(data, before);
    assert.equal(edited.play.xp, 90000);
    assert.equal(edited.play.damage, 1);
    assert.equal(edited.play.tempHp, 3);
    assert.deepEqual(edited.play.slots, [1, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(validated(edited, rules).stats, stats);
    form.set('current', '0');
    assert.equal(readPlay(data, form).play.damage, stats.hp);
    form.set('current', String(stats.hp + 1));
    assert.throws(() => readPlay(data, form));
});

test('short rest partially restores Second Wind and fully restores Action Surge; long rest retains XP', () => {
    const d = upgrade(template(0));
    addLevel(d, 'fighter');
    const s = validated(d, rules).stats;
    assert.equal(resourceList(d, s, books)['fighter.second_wind'].limit, 2);
    Object.assign(d.play, {xp: 400, tempHp: 8, damage: 6, uses: {'fighter.second_wind': 2, 'fighter.action_surge': 1}});
    rest(d, s, books, false);
    assert.deepEqual(d.play.uses, {'fighter.second_wind': 1, 'fighter.action_surge': 0});
    assert.deepEqual([d.play.xp, d.play.tempHp, d.play.damage], [400, 8, 6]);
    rest(d, s, books, true);
    assert.deepEqual(d.play, {...emptyPlay(), xp: 400});
    assert.equal(validated(d, rules).stats.level, 2);
});

test('short rest restores pact slots without ordinary slots; long rest preserves a prepared spell', () => {
    const d = wizard();
    d.base = {str: 8, dex: 12, con: 13, int: 15, wis: 10, cha: 14};
    addLevel(d, 'warlock');
    d.play.pactSpent = 1;
    const s = validated(d, rules).stats;
    assert.equal(s.pact.count, 1);
    rest(d, s, books, false);
    assert.equal(d.play.pactSpent, 0);
    assert.equal(d.play.slots[0], 2);
    assert.equal(d.play.damage, 3);
    rest(d, s, books, true);
    assert.deepEqual(d.play, {...emptyPlay(), xp: 987, prepared: ['shield']});
    assert.equal(validated(d, rules).stats.level, 2);
});

test('only explicit edits may reconcile counters after removing levels and spells', async () => {
    const d = wizard();
    addLevel(d, 'wizard');
    d.play.slots[0] = 3;
    d.play.damage = validated(d, rules).stats.hp;
    undoLevel(d);
    d.build.spells = ['magic_missile'];
    await assert.rejects(readCharacter(encode(envelope(d)), rules));
    const s = calculate(d, rules);
    adaptPlay(d, s, books);
    assert.deepEqual(d.play.prepared, []);
    assert.equal(d.play.slots[0], s.slots[0]);
    assert.equal(d.play.damage, s.hp);
    assert.deepEqual(await readCharacter(download(d), rules), d);
});

test('round trip only public choices and play, keeping private notes separate from output', async () => {
    assert.deepEqual([...requests].sort(), ['classes', 'feats', 'items', 'spells', 'terms']);
    const d = wizard();
    d.notes = 'Страница журнала.\nВ пути.';
    const note = '<b>Личное пояснение</b>';
    await readNotes(encode({'spells/shield': note}));
    try {
        const article = articleBody('spells', 'shield');
        assert.ok(article.includes('&lt;b&gt;Личное пояснение&lt;/b&gt;'));
        assert.ok(!article.includes(note));
        const downloaded = download(d), serialized = await downloaded.text();
        assert.deepEqual(JSON.parse(serialized), envelope(d));
        assert.ok(!serialized.includes('Личное пояснение'));
        assert.deepEqual(await readCharacter(downloaded, rules), d);
    } finally {
        clearNotes();
    }
    assert.ok(!articleBody('spells', 'shield').includes('Личное пояснение'));
    assert.equal(requests.length, 5);
});

test('refuse private, derived and unauthorized fields at every JSON boundary', async () => {
    const d = wizard(), file = envelope(d);
    const bad = [
        {...file, schemaVersion: 1, rulesVersion: 'SRD-5.2.1-2024-L1'},
        {...file, rulesVersion: 'SRD-5.2.1-2024-L1'},
        {...file, data: template(1)},
    ];
    for (const key of ['status', 'version', 'owner', 'ownerId', 'stats', 'events', 'csrf', 'role', 'privateText']) {
        bad.push({...file, [key]: 'hidden'});
        for (const path of [[], ['build'], ['build', 'items', 0], ['play']]) {
            const data = structuredClone(d);
            path.reduce((obj, field) => obj[field], data)[key] = 'hidden';
            bad.push(envelope(data));
            assert.throws(() => download(data), Error);
        }
    }
    for (const value of bad) await assert.rejects(readCharacter(encode(value), rules));
    const twice = JSON.stringify(file).replace('"xp":987', '"xp":567,"\\u0078p":987');
    await assert.rejects(readCharacter(new Blob([twice]), rules), /повторяется/);
});

test('reject XP outside play and counters exceeding derived limits in both directions', async () => {
    const d = wizard();
    const invalid = [
        {...d, xp: 333}, {...d, build: {...d.build, xp: 333}},
        {...d, build: {...d.build, levelOrder: ['fighter']}},
        {...d, build: {...d.build, items: [{id: 'dagger', qty: 1, attuned: true}]}},
        {...d, build: {...d.build, spells: ['fireball']}},
        {...d, play: null},
        ...[
            {xp: -1}, {xp: 1e9}, {xp: 0.1}, {xp: '3'}, {tempHp: 10000}, {damage: -1},
            {damage: calculate(d, rules).hp + 1}, {slots: [1]}, {slots: [3, ...Array(8).fill(0)]},
            {pactSpent: 1}, {uses: {'fighter.second_wind': 0}}, {uses: {constructor: 1}},
            {prepared: ['magic_missile', 'magic_missile']}, {prepared: ['fireball']},
        ].map(change => ({...d, play: {...d.play, ...change}})),
    ];
    for (const data of invalid) {
        await assert.rejects(readCharacter(encode(envelope(data)), rules));
        assert.throws(() => download(data), Error);
    }
});


test('removing a feat keeps extra skill controls available until the conflict is resolved', async () => {
    const {choicesChanged, skillRows} = await import('../static/advancement.js');
    const d = upgrade(template(0));
    for (let n = 2; n <= 4; n++) addLevel(d, 'fighter');
    d.build.subclasses.fighter = 'champion';
    d.build.feats['fighter-4'] = 'skilled';
    d.build.extraSkills = ['arcana', 'history', 'nature'];
    assert.equal(validated(d, rules).stats.level, 4);
    undoLevel(d);
    assert.throws(() => validated(d, rules));
    assert.equal(skillRows(d).match(/data-build="extraSkill"/g).length, 3);
    for(let i = 0; i < 3; i++) choicesChanged(d, {dataset: {build: 'extraSkill', pos: '0'}, value: ''});
    assert.equal(validated(d, rules).stats.level, 3);
});

test('worn armor and a real hit die survive transfer and undo only clears the removed roll', async () => {
    const {choicesChanged} = await import('../static/advancement.js');
    const d = upgrade(template(0));
    const first = calculate(d, rules);
    addLevel(d, 'fighter');
    choicesChanged(d, {dataset: {build:'hpRoll', pos:'2'}, value:'10'});
    choicesChanged(d, {dataset: {build:'wornArmor'}, value:'plate_shield'});
    const s = validated(d, rules).stats;
    assert.equal(s.ac, 20);
    assert.equal(s.hp, first.hp * 2);
    assert.equal(s.gold, first.gold);
    assert.deepEqual(await readCharacter(download(d), rules), d);
    undoLevel(d);
    assert.deepEqual(d.build.hpRolls, {});
    assert.equal(calculate(d, rules).ac, 20);
});

test('play form updates preparation without changing the spellbook', () => {
    const d = wizard();
    const form = new FormData();
    for (const [k,v] of Object.entries({xp: 0, current: 1, tempHp: 0, 'slot-0': 1, spellList: 1})) form.set(k, String(v));
    assert.deepEqual(readPlay(d, form).play.prepared, []);
    form.append('prepared', 'magic_missile');
    const e = readPlay(d, form);
    assert.deepEqual(e.play.prepared, ['magic_missile']);
    assert.deepEqual(e.build, d.build);
    form.append('prepared', 'fireball');
    assert.throws(() => readPlay(d, form));
});

test('every public card renders without raw identifiers or source labels, compound terms get one link', async () => {
    const {rich, article} = await import('../static/knowledge.js');
    const linked = rich('Психический урон и снова психический урон. СИЛ, СИЛ.');
    assert.equal(linked.match(/data-act="article"/g).length, 2);
    assert.ok(linked.includes('>Психический урон</button>'));
    const domains = {classes: rules.classes, species: rules.species, backgrounds: rules.backgrounds, armor: rules.armor, traits: rules.traits, languages: rules.languages};
    for (const k of ['features', 'subclasses', 'items', 'spells', 'feats', 'terms']) domains[k] = books[k];
    for (const [type, records] of Object.entries(domains)) {
        for (const key of Object.keys(records)) {
            const html = article(type, key);
            assert.doesNotMatch(html, /undefined|NaN|\[object Object\]|SRD|СРД|5\.2\.1/i, type + ' ' + key);
        }
    }
});

test('track remaining hit dice on the game form, preserve manual healing and recover on long rest', async () => {
    const data = wizard();
    addLevel(data, 'wizard');
    const before = structuredClone(data);
    const stats = validated(data, rules).stats;
    assert.deepEqual(stats.hitDice, {d6: 2});
    const form = new FormData();
    for (const [key, value] of Object.entries({xp: 987, current: stats.hp - 3, tempHp: 5, 'slot-0': 1, 'hit-d6': 2})) {
        form.set(key, String(value));
    }
    const original = readPlay(data, form);
    assert.ok(!Object.hasOwn(original.play, 'hitDiceSpent'));
    assert.deepEqual(await readCharacter(download(data), rules), before);
    form.set('hit-d6', '1');
    const short = readPlay(data, form, 'rest-short');
    assert.deepEqual(data, before);
    assert.deepEqual(short.play.hitDiceSpent, {d6: 1});
    assert.equal(short.play.damage, 3);
    assert.match(playPanel(short, stats, false), /max="2" required step="1" value="1" name="hit-d6"/);
    assert.deepEqual(await readCharacter(download(short), rules), short);
    form.set('current', String(stats.hp - 1));
    const healed = readPlay(short, form);
    assert.equal(healed.play.damage, 1);
    assert.deepEqual(healed.play.hitDiceSpent, {d6: 1});
    const long = readPlay(healed, form, 'rest-long');
    assert.equal(long.play.damage, 0);
    assert.equal(long.play.hitDiceSpent?.d6 ?? 0, 0);
    assert.match(playPanel(long, stats, true), /value="2" name="hit-d6"/);
    for (const bad of ['-1', '3', '1.5', '', 'abc']) {
        form.set('hit-d6', bad);
        assert.throws(() => readPlay(data, form, 'rest-short'), /к6/);
    }
});

test('reject invalid or unavailable dice on import; reconcile only on explicit level edits', async () => {
    const d = wizard();
    d.base = {str: 8, dex: 14, con: 13, int: 15, wis: 10, cha: 12};
    addLevel(d, 'wizard');
    addLevel(d, 'fighter');
    d.play.hitDiceSpent = {d6: 2, d10: 1};
    const s = validated(d, rules).stats;
    assert.deepEqual(s.hitDice, {d6: 2, d10: 1});
    rest(d, s, books, false);
    assert.deepEqual(d.play.hitDiceSpent, {d6: 2, d10: 1});
    for (const value of [null, [], 1, {d10: 2}, {d6: 3}, {d12: 0}, {d6: -1}, {d6: 0.5},
                         {d6: true}, {d6: '1'}, {constructor: 1}, {privateText: 'hidden'}]) {
        const bad = {...d, play: {...d.play, hitDiceSpent: value}};
        await assert.rejects(readCharacter(encode(envelope(bad)), rules));
        assert.throws(() => download(bad), Error);
    }
    undoLevel(d);
    undoLevel(d);
    await assert.rejects(readCharacter(encode(envelope(d)), rules));
    adaptPlay(d, calculate(d, rules), books);
    assert.deepEqual(d.play.hitDiceSpent, {d6: 1});
    assert.deepEqual(await readCharacter(download(d), rules), d);
});

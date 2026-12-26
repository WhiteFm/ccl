// Exercise language grants and the actual v1/v2 portable code without storage or network.
import assert from 'node:assert/strict';
import {resolveObjectURL} from 'node:buffer';
import {readFileSync as read} from 'node:fs';
import {test} from 'node:test';
import {calculate, languagePlan, setBooks, validated} from '../static/demo.js';
import {downloadCharacter, readCharacter} from '../static/portable.js';
import {emptyPlay} from '../static/play.js';

globalThis.document = {documentElement: {dataset: {mode: 'demo'}}};
const {initRules} = await import('../static/model.js');
const {upgrade, addLevel, undoLevel, changePrimary, choicesChanged} = await import('../static/advancement.js');
const load = name => JSON.parse(read(new URL('../data/' + name + '.json', import.meta.url), 'utf8'));
const rules = load('rules');
initRules(rules);
setBooks(Object.fromEntries(['classes', 'feats', 'spells', 'items', 'terms'].map(k => [k, load(k)])));

function hero(classId = 'rogue') {
    const cls = rules.classes[classId];
    return upgrade({
        name: 'Лира Северная', portrait: 'rogue', notes: '', classId,
        speciesId: 'dwarf', backgroundId: 'soldier', armorId: 'none',
        base: {str:8, dex:14, con:12, int:13, wis:15, cha:10},
        bonus: {str:2, dex:0, con:1, int:0, wis:0, cha:0},
        skills: cls.skills.filter(k => !['athletics', 'intimidation'].includes(k)).slice(0, cls.skillCount)
    });
}

const encode = data => new Blob([JSON.stringify({schemaVersion:2, rulesVersion:'CCL-2024-v2', data})]);
function download(data) {
    let output;
    document.body = {append() {}};
    document.createElement = () => ({click() { output = resolveObjectURL(this.href); }, remove() {}});
    try {
        downloadCharacter(data, rules);
        return output;
    } finally {
        delete document.createElement;
        delete document.body;
    }
}

test('v1 recalculates grants on import and upgrade without altering saved choices', async () => {
    for (const id of Object.keys(rules.classes)) {
        const {build, play, ...data} = hero(id);
        const stats = calculate(data, rules);
        const file = download(data);
        assert.equal(JSON.parse(await file.text()).schemaVersion, 1);
        const restored = await readCharacter(file, rules);
        assert.deepEqual(restored, data);
        const upgraded = upgrade(restored);
        assert.deepEqual(calculate(upgraded, rules).languageSources, stats.languageSources);
        assert.deepEqual(upgraded.build.languages, []);
    }
});

test('legacy v2 can carry its guaranteed languages once, never a free pick from a different class', async () => {
    const data = hero();
    addLevel(data, 'druid');
    data.build.languages = ['lang_common', 'lang_thieves_cant', 'lang_druidic', 'lang_orc', 'lang_giant'];
    const restored = await readCharacter(encode(data), rules);
    assert.deepEqual(restored.build.languages, ['lang_orc', 'lang_giant']);
    const stats = calculate(restored, rules);
    assert.equal(stats.languages.length, 5);
    assert.equal(stats.languageRemaining, 1);
    assert.deepEqual(await readCharacter(download(restored), rules), restored);
    for (const picks of [['lang_common', 'lang_common'], ['lang_druidic', 'lang_druidic'],
                         ['lang_druidic', 'lang_sylvan'], ['lang_common', 'lang_orc', 'lang_giant', 'lang_elvish']]) {
        data.build.languages = picks;
        await assert.rejects(readCharacter(encode(data), rules));
    }
    undoLevel(data);
    data.build.languages = ['lang_druidic'];
    await assert.rejects(readCharacter(encode(data), rules));
    data.build.languages = ['lang_thieves_cant'];
    data.build.languageChoices = {rogue: ['lang_sylvan']};
    await assert.rejects(readCharacter(encode(data), rules));
});

test('each choice excludes other grants but preserves its own selected options', () => {
    const data = hero();
    const plan = () => languagePlan(data, rules);
    assert.equal(plan().choices[0].options.length, 9);
    assert.equal(plan().choices[1].options.length, 17);
    addLevel(data, 'ranger');
    assert.equal(plan().choices.length, 2);
    addLevel(data, 'ranger');
    data.build.languages = ['lang_orc', 'lang_common_sign_language'];
    const pick = (cls, pos, value) => choicesChanged(data, {dataset:{build:'languageChoice', class:cls, pos}, value});
    pick('rogue', 0, 'lang_elvish');
    pick('ranger', 0, 'lang_sylvan');
    pick('ranger', 1, 'lang_deep_speech');
    const before = structuredClone(data);
    assert.equal(plan().remaining, 0);
    for (const choice of plan().choices) {
        for (const id of Object.keys(rules.languages)) {
            const available = choice.selected.includes(id) || !plan().known.includes(id);
            const allowed = choice.key !== 'creation' || rules.languages[id].category === 'standard';
            assert.equal(choice.options.includes(id), available && allowed, id);
        }
    }
    assert.deepEqual(data, before);
    pick('ranger', 0, '');
    assert.equal(plan().remaining, 1);
    assert.deepEqual(data.build.languageChoices.ranger, ['lang_deep_speech']);
    pick('rogue', 0, '');
    pick('ranger', 0, '');
    assert.equal(data.build.languageChoices, undefined);
});

test('class edits release choices replaced by automatic grants, and undo removes only lost sources', () => {
    const data = hero('ranger');
    const plan = () => languagePlan(data, rules);
    data.build.languages = ['lang_dwarvish', 'lang_elvish'];
    addLevel(data, 'ranger');
    data.build.languageChoices = {ranger:['lang_druidic', 'lang_thieves_cant']};
    assert.equal(plan().remaining, 0);
    addLevel(data, 'druid');
    assert.deepEqual(data.build.languageChoices.ranger, ['lang_thieves_cant']);
    assert.equal(plan().remaining, 1);
    addLevel(data, 'rogue');
    assert.equal(plan().remaining, 3);
    assert.equal(data.build.languageChoices, undefined);
    data.build.languageChoices = {ranger:['lang_sylvan'], rogue:['lang_infernal']};
    undoLevel(data);
    assert.deepEqual(data.build.languageChoices, {ranger:['lang_sylvan']});
    assert.ok(!plan().known.includes('lang_thieves_cant'));
    undoLevel(data);
    assert.ok(!plan().known.includes('lang_druidic'));
    undoLevel(data);
    assert.equal(data.build.languageChoices, undefined);
    assert.equal(plan().remaining, 0);
    data.classId = 'rogue';
    changePrimary(data, 'ranger');
    data.build.languageChoices = {rogue:['lang_sylvan']};
    data.classId = 'druid';
    changePrimary(data, 'rogue');
    assert.deepEqual(data.build.languages, ['lang_dwarvish', 'lang_elvish']);
    assert.deepEqual(plan().known.sort(), ['lang_common', 'lang_druidic', 'lang_dwarvish', 'lang_elvish']);
});

test('v2 exports independent choices only, recalculates on import and rejects forged sources', async () => {
    const data = hero();
    for (const id of ['druid', 'ranger', 'ranger']) addLevel(data, id);
    Object.assign(data.build, {
        languages:['lang_orc', 'lang_giant'], multiclassSkills:{ranger:['nature']},
        languageChoices:{rogue:['lang_abyssal'], ranger:['lang_sylvan', 'lang_celestial']}
    });
    data.play.sheet = {notes:[{title:'Запись', body:'От наставника'}]};
    const file = download(data);
    const raw = JSON.parse(await file.text());
    assert.deepEqual(raw.data, data);
    assert.equal(raw.schemaVersion, 2);
    assert.doesNotMatch(await file.text(), /lang_thieves_cant|lang_druidic|languageSources|languageRemaining/);
    const loaded = await readCharacter(file, rules);
    assert.equal(validated(loaded, rules).stats.languages.length, 8);
    for (const extra of [{rogue:['lang_thieves_cant']}, {rogue:['lang_druidic']}, {rogue:['lang_orc']},
                         {ranger:['lang_sylvan'], rogue:['lang_sylvan']}, {druid:['lang_sylvan']}]) {
        data.build.languageChoices = extra;
        await assert.rejects(readCharacter(encode(data), rules));
    }
    data.play.sheet.extra = {languages:'lang_sylvan'};
    delete data.build.languageChoices;
    await assert.rejects(readCharacter(encode(data), rules));
});

test('the 62 KiB UTF-8 data limit leaves space for the v2 envelope and includes sheet notes', async () => {
    const d = hero();
    const notes = Array.from({length: 16}, () => ({title:'Языки', body:''}));
    d.play = {...emptyPlay(), sheet:{notes}};
    let left = 62 * 1024 - Buffer.byteLength(JSON.stringify(d));
    for (const note of notes) {
        const bytes = Math.min(4000, left);
        note.body = 'я'.repeat(Math.floor(bytes / 2)) + 'a'.repeat(bytes % 2);
        left -= bytes;
    }
    assert.equal(Buffer.byteLength(JSON.stringify(d)), 62 * 1024);
    const file = download(d);
    assert.ok(file.size < 64 * 1024);
    assert.deepEqual(await readCharacter(file, rules), d);
    notes.at(-1).body += 'a';
    assert.throws(() => validated(d, rules), /слишком велика/);
    await assert.rejects(readCharacter(encode(d), rules), /слишком велика/);
});

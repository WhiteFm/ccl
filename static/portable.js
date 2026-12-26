import {languagePlan, validated} from './demo.js';

const versions = new Map([[1, 'SRD-5.2.1-2024-L1'], [2, 'CCL-2024-v2']]);
const maxBytes = 64 * 1024;
const fields = ['name', 'portrait', 'notes', 'classId', 'speciesId', 'backgroundId',
    'base', 'bonus', 'skills', 'armorId'];

function exactFields(value, keys) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function choices(input, rules) {
    const keys = input && Object.hasOwn(input, 'build') ? [...fields, 'build', ...(Object.hasOwn(input,'play') ? ['play'] : [])] : fields;
    if (!exactFields(input, keys)) {
        throw new Error('В карточке есть лишние поля или отсутствуют обязательные данные.');
    }
    const {data, stats} = validated(input, rules);
    if (stats.pending?.length) throw new Error(stats.pending[0]);
    return data;
}

// JSON.parse keeps only the last occurrence of a key. Check keys in each object
// after syntax validation so an earlier value cannot disappear unnoticed.
function checkUniqueKeys(text) {
    const stack = [];
    for (const [token] of text.matchAll(/[{}]|"(?:[^"\\]|\\.)*"\s*:?/g)) {
        if (token === '{') stack.push(new Set());
        else if (token === '}') stack.pop();
        else if (token.endsWith(':')) {
            const key = JSON.parse(token.slice(0, -1));
            const keys = stack.at(-1);
            if (keys.has(key)) throw new Error('В JSON повторяется имя поля.');
            keys.add(key);
        }
    }
}

export async function readCharacter(file, rules) {
    if (!(file instanceof Blob) || file.size === 0) throw new Error('Выберите непустой файл JSON.');
    if (file.size > maxBytes) throw new Error('Размер файла превышает 64 КиБ.');
    let text, envelope;
    try {
        text = new TextDecoder('utf-8', {fatal: true}).decode(await file.arrayBuffer());
        envelope = JSON.parse(text);
    } catch {
        throw new Error('Не удалось прочитать файл. Нужен корректный JSON в кодировке UTF-8.');
    }
    checkUniqueKeys(text);
    if (!exactFields(envelope, ['schemaVersion', 'rulesVersion', 'data'])) {
        throw new Error('Неверная структура файла. Выберите JSON, сохранённый в CCL.');
    }
    if (!versions.has(envelope.schemaVersion) || envelope.rulesVersion !== versions.get(envelope.schemaVersion)
        || Boolean(envelope.data && Object.hasOwn(envelope.data, 'build')) !== (envelope.schemaVersion === 2)) {
        throw new Error('Эта версия файла или правил пока не поддерживается.');
    }
    // Some portable lists include known languages alongside the two starting choices.
    // Normalize only guaranteed grants in a legacy list. Reject duplicates, unearned
    // languages and invalid classes through the same validator used for new records.
    const build = envelope.data?.build;
    if (Array.isArray(build?.languages) && !Object.hasOwn(build, 'languageChoices') &&
        new Set(build.languages).size === build.languages.length) {
        const {automatic} = languagePlan({build: {levels: build.levels}}, rules);
        build.languages = build.languages.filter(id => !automatic.some(grant => grant.id === id));
    }
    return choices(envelope.data, rules);
}

export function downloadCharacter(input, rules) {
    const data = choices(input, rules);
    const schemaVersion = Object.hasOwn(data, 'build') ? 2 : 1;
    const rulesVersion = versions.get(schemaVersion);
    const text = JSON.stringify({schemaVersion, rulesVersion, data}) + '\n';
    if (new TextEncoder().encode(text).length > maxBytes) throw new Error('Файл превышает 64 КиБ. Сократите список предметов или заклинаний.');
    const blob = new Blob([text], {type: 'application/json;charset=utf-8'});
    const name = data.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'hero';
    const link = document.createElement('a');
    link.download = 'CCL-' + name + '.json';
    link.href = URL.createObjectURL(blob);
    try {
        document.body.append(link);
        link.click();
    } finally {
        link.remove();
        // Keep the object URL valid until the browser has started processing the download.
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
}

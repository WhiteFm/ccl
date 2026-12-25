import {validated} from './demo.js';

const schemaVersion = 1;
const rulesVersion = 'SRD-5.2.1-2024-L1';
const maxBytes = 64 * 1024;
const fields = ['name', 'portrait', 'notes', 'classId', 'speciesId', 'backgroundId',
    'base', 'bonus', 'skills', 'armorId'];

function exactFields(value, keys) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function choices(input, rules) {
    if (!exactFields(input, fields)) {
        throw new Error('В карточке есть лишние поля или отсутствуют обязательные данные.');
    }
    const {data} = validated(input, rules);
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
    if (envelope.schemaVersion !== schemaVersion || envelope.rulesVersion !== rulesVersion) {
        throw new Error('Эта версия файла или правил пока не поддерживается.');
    }
    return choices(envelope.data, rules);
}

export function downloadCharacter(input, rules) {
    const data = choices(input, rules);
    const text = JSON.stringify({schemaVersion, rulesVersion, data}, null, 2) + '\n';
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

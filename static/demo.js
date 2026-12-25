// Static Pages edition. Only choices and revision dates are kept in this browser.
// The Flask edition always validates its own inputs and derives its own results.
const storagePrefix = 'ccl.demo.v1.card.';
const owner = 'Этот браузер';
const portraits = ['warden', 'mage', 'ranger', 'rogue', 'cleric', 'bard'];
const allowed = ['classId', 'speciesId', 'backgroundId', 'armorId', 'base', 'bonus',
    'skills', 'name', 'notes', 'portrait'];
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const requireValid = (ok, message) => { if (!ok) throw new Error(message); };
const term = (n, title) => ' ' + (n < 0 ? '−' : '+') + ' ' + Math.abs(n) + ' (' + title + ')';

function choice(table, key, label) {
    requireValid(typeof key === 'string' && Object.hasOwn(table, key), 'Выберите ' + label + ' из списка.');
    return table[key];
}

function abilityScores(data, rules, background) {
    const keys = Object.keys(rules.abilities);
    function distribution(values) {
        if (!isObject(values) || Object.keys(values).length !== keys.length ||
            !keys.every(key => Object.hasOwn(values, key) && Number.isInteger(values[key]))) {
            throw new Error('Укажите шесть целых значений характеристик и бонусов.');
        }
        return Object.values(values).sort((a, b) => b - a).join(',');
    }
    requireValid(distribution(data.base) === rules.standardArray.join(','),
        'Распределите 15, 14, 13, 12, 10 и 8 по одному разу между шестью характеристиками.');
    requireValid(['2,1,0,0,0,0', '1,1,1,0,0,0'].includes(distribution(data.bonus)),
        'Распределите бонусы предыстории как +2 и +1 или по +1 к трём характеристикам.');
    const scores = {};
    for (const key of keys) {
        requireValid(!data.bonus[key] || background.abilities.includes(key),
            'Предыстория «' + background.name + '» не повышает характеристику «' + rules.abilities[key] + '».');
        scores[key] = data.base[key] + data.bonus[key];
    }
    return scores;
}

function defense(cls, armor, mods) {
    let ac = armor.base;
    let acReason = String(ac) + (armor.shield ? '' : ' (' + armor.name + ')');
    if (armor.category !== 'heavy') {
        const medium = armor.category === 'medium';
        const dex = medium ? Math.min(mods.dex, 2) : mods.dex;
        ac += dex;
        acReason += term(dex, medium ? 'ЛОВ, до +2' : 'ЛОВ');
    }
    const extra = cls.unarmored;
    if (armor.category === 'none' && extra && mods[extra] > 0) {
        ac += mods[extra];
        acReason += term(mods[extra], extra === 'con' ? 'ТЕЛ' : 'МДР');
    }
    if (armor.shield) {
        ac += 2;
        acReason += term(2, 'щит');
    }
    return {ac, acReason};
}

export function calculate(data, rules) {
    requireValid(isObject(data), 'Передайте параметры персонажа в виде объекта.');
    const level = 1, pb = 2;
    const cls = choice(rules.classes, data.classId, 'класс');
    const species = choice(rules.species, data.speciesId, 'вид');
    const background = choice(rules.backgrounds, data.backgroundId, 'предысторию');
    const armor = choice(rules.armor, data.armorId, 'вариант защиты');
    requireValid(cls.armor.includes(data.armorId), 'Этот вариант защиты недоступен для класса в конструкторе.');
    const scores = abilityScores(data, rules, background);
    const mods = {}, saves = {}, skills = {};
    for (const [key, score] of Object.entries(scores)) {
        mods[key] = Math.floor((score - 10) / 2);
        saves[key] = mods[key] + (cls.saves.includes(key) ? pb : 0);
    }
    const chosen = data.skills;
    requireValid(Array.isArray(chosen) && chosen.length === cls.skillCount,
        'Выберите ровно ' + cls.skillCount + ' навыка класса.');
    requireValid([...chosen].every(key => cls.skills.includes(key)), 'Выберите навыки из списка доступных классу.');
    requireValid(new Set(chosen).size === chosen.length, 'Каждый навык класса можно выбрать только один раз.');
    requireValid(chosen.every(key => !background.skills.includes(key)),
        'Предыстория уже даёт этот навык. Выберите другой навык класса.');
    const proficient = [...background.skills, ...chosen];
    for (const [key, skill] of Object.entries(rules.skills)) {
        skills[key] = mods[skill.ability] + (proficient.includes(key) ? pb : 0);
    }
    const extraHP = species.hpPerLevel * level;
    const hp = cls.hitDie + mods.con + extraHP;
    const hpReason = cls.hitDie + ' (' + cls.name + ')' + term(mods.con, 'ТЕЛ') +
        (extraHP ? term(extraHP, species.name) : '');
    const slow = scores.str < armor.strength;
    const speed = species.speed - (slow ? 10 : 0);
    const speedReason = species.speed + ' фт. (' + species.name + ')' +
        (slow ? ' − 10 фт. (Сила ниже ' + armor.strength + ')' : '');
    const initiative = mods.dex + (background.initiativeProficiency ? pb : 0);
    const initiativeReason = (mods.dex >= 0 ? '+' : '') + mods.dex + ' (ЛОВ)' +
        (background.initiativeProficiency ? term(pb, background.feat) : '');
    const gold = cls.gold + background.gold - armor.cost;
    requireValid(gold >= 0, 'На этот вариант защиты не хватает стартового золота.');
    const goldReason = cls.gold + ' (класс) + ' + background.gold + ' (предыстория) − ' + armor.cost + ' (защита)';
    return {
        level, pb, hp, hpReason, ...defense(cls, armor, mods), speed, speedReason,
        initiative, initiativeReason, passive: 10 + skills.perception, gold, goldReason,
        scores, mods, saves, skills, proficient, stealthDisadvantage: armor.stealthDisadvantage,
    };
}

export function validated(input, rules, preview = false) {
    requireValid(isObject(input) && Object.keys(input).every(key => allowed.includes(key)), 'Проверьте состав карточки.');
    const {name = '', notes = ''} = input;
    requireValid(typeof name === 'string' && !/[\p{Cc}\p{Cs}]/u.test(name) &&
        [...name.trim()].length <= 40 && (preview || name.trim()),
        'Имя героя должно содержать от 1 до 40 символов.');
    requireValid(typeof notes === 'string' && !/[\p{Cc}\p{Cs}]/u.test(notes.replace(/[\n\r\t]/g, '')) &&
        [...notes].length <= 1500, 'Заметки могут содержать до 1500 символов.');
    if (!preview || Object.hasOwn(input, 'portrait')) {
        requireValid(portraits.includes(input.portrait), 'Выберите один из доступных портретов.');
    }
    const data = {...input, name: name.trim(), notes};
    return {data, stats: calculate(data, rules)};
}

let rulesPromise;
async function loadRules() {
    try {
        const response = await fetch('./data/rules.json');
        if (response.ok) return await response.json();
    } catch { /* Retry on the next request. */ }
    rulesPromise = null;
    throw new Error('Не удалось загрузить правила. Обновите страницу.');
}

const invalidCard = 'Не удалось прочитать локальный черновик. Исходная запись сохранена.';
function decode(storage, id, rules) {
    const raw = storage.getItem(storagePrefix + id);
    requireValid(raw !== null, 'Этот черновик недоступен в текущем браузере.');
    try {
        const {data, dates} = JSON.parse(raw);
        requireValid(Array.isArray(dates) && dates.length > 0 && dates.every(value =>
            typeof value === 'string' && value.length === 24 && new Date(value).toISOString() === value), invalidCard);
        const card = {id, version: dates.length, ownerId: 0, owner, status: 'draft',
            updatedAt: dates.at(-1), ...validated(data, rules)};
        return {card, dates};
    } catch {
        throw new Error(invalidCard);
    }
}

function list(storage, rules) {
    const cards = [];
    let warning = '';
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(storagePrefix)) continue;
        const id = Number(key.slice(storagePrefix.length));
        if (!Number.isSafeInteger(id) || id < 1 || storagePrefix + id !== key) continue;
        try {
            cards.push(decode(storage, id, rules).card);
        } catch (error) {
            if (error.message !== invalidCard) throw error;
            warning = invalidCard;
        }
    }
    cards.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id);
    return {cards, warning};
}

function save(storage, id, body, rules) {
    const {data} = validated(body.data, rules);
    let dates = [];
    if (id) {
        const previous = decode(storage, id, rules);
        requireValid(previous.card.version === body.version, 'Карточка уже изменилась. Откройте свежую версию.');
        dates = previous.dates;
    } else {
        id = Date.now();
        while (storage.getItem(storagePrefix + id) !== null) id++;
    }
    dates.push(new Date().toISOString());
    storage.setItem(storagePrefix + id, JSON.stringify({data, dates}));
    return {card: decode(storage, id, rules).card};
}

export async function demoRequest(path, method = 'GET', body = {}) {
    const rules = await (rulesPromise ??= loadRules());
    if (path === '/session' && method === 'GET') return {user: null, csrf: '', rules};
    if (path === '/preview' && method === 'POST') return {stats: validated(body?.data, rules, true).stats};

    const match = /^\/characters\/([1-9]\d*)$/.exec(path);
    const id = match ? Number(match[1]) : null;
    requireValid(path === '/characters' || Number.isSafeInteger(id),
        'Авторизация и модерация доступны только на сервере CCL.');
    try {
        const storage = globalThis.localStorage;
        requireValid(storage, 'Включите локальное хранилище браузера для работы с черновиками.');
        if (method === 'GET') {
            if (!id) return list(storage, rules);
            const {card, dates} = decode(storage, id, rules);
            const events = dates.map((createdAt, i) => ({
                action: i ? 'edit' : 'create', actor: owner, comment: '', createdAt, version: i + 1,
            })).reverse();
            return {card, events};
        }
        requireValid((id ? method === 'PUT' : method === 'POST') && isObject(body), 'Недоступное действие.');
        const write = () => save(storage, id, body, rules);
        // Where available serialize read-check-write across tabs of this origin.
        const locks = globalThis.navigator?.locks;
        return await (locks ? locks.request(storagePrefix, write) : write());
    } catch (error) {
        if (error.name === 'QuotaExceededError') throw new Error('В браузере нет места для нового сохранения.');
        if (error.name === 'SecurityError') throw new Error('Браузер заблокировал доступ к локальным черновикам.');
        throw error;
    }
}

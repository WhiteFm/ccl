import {validatePlay} from './play.js';
// Static Pages edition. Only choices and revision dates are kept in this browser.
// The Flask edition always validates its own inputs and derives its own results.
const storagePrefix = 'ccl.demo.v1.card.';
const owner = 'Этот браузер';
const portraits = ['warden', 'mage', 'ranger', 'rogue', 'cleric', 'bard'];
const allowed = ['classId', 'speciesId', 'backgroundId', 'armorId', 'base', 'bonus',
    'skills', 'name', 'notes', 'portrait', 'build', 'play'];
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


let books = {};
export function setBooks(value) { books = value; }

const buildKeys = ['levels', 'levelOrder', 'subclasses', 'lineage', 'size', 'spellAbility', 'speciesSkill', 'originFeat',
    'extraSkills', 'multiclassSkills', 'increases', 'feats', 'spells', 'items'];
const sum = list => list.reduce((a,b) => a+b, 0);
const own = (map, key) => typeof key === 'string' && Object.hasOwn(map, key);
function build(data, species, rules) {
    const first = data.classId;
    if (!own(data, 'build')) {
        return {levels:{[first]:1}, levelOrder:[first], subclasses:{}, lineage:'', size:species.sizes[0], spellAbility:'',
            speciesSkill:'', originFeat:'', extraSkills:[], multiclassSkills:{}, increases:{}, feats:{},
            spells:[], items:[]};
    }
    const b = data.build;
    const optional = ['fightingStyles','expertise','metamagic','maneuvers'];
    requireValid(isObject(b) && Object.keys(b).every(k => buildKeys.includes(k) || optional.includes(k) || k === 'hpRolls' || k === 'wornArmorId' || k === 'scholar' || k === 'languages' || k === 'languageChoices' || k === 'terrain' || k === 'starMap') &&
        buildKeys.every(k => own(b,k)),
        'Проверьте состав данных развития.');
    requireValid(optional.every(k => !own(b,k) || Array.isArray(b[k])), 'Проверьте списки выбранных умений.');
    requireValid(['levels','subclasses','multiclassSkills','increases','feats'].every(k => isObject(b[k])),
        'Проверьте параметры классов и развития.');
    requireValid(['extraSkills','items','spells'].every(k => Array.isArray(b[k])),
        'Навыки, заклинания и вещи должны быть списками.');
    const levels = b.levels;
    requireValid(own(levels,first) && Object.entries(levels).every(([k,n]) =>
        own(rules.classes,k) && Number.isInteger(n) && n >= 1 && n <= 20) && sum(Object.values(levels)) <= 20,
        'Укажите от 1 до 20 уровней суммарно, включая основной класс.');
    const order = b.levelOrder;
    requireValid(Array.isArray(order) && order.length === sum(Object.values(levels)) && order[0] === first &&
        Object.entries(levels).every(([key,count]) => order.filter(k => k === key).length === count),
        'История повышения должна начинаться с основного класса и совпадать с уровнями.');
    requireValid(Object.keys(b.subclasses).every(k => own(levels,k)) &&
        Object.keys(b.multiclassSkills).every(k => k !== first && own(levels,k)),
        'Уберите выборы, которые не относятся к текущим классам.');
    requireValid(books.classes && books.feats && books.items && books.spells, 'Загрузите справочники.');
    return b;
}

function origin(b, species, bg, warnings, rules) {
    const options = [
        ['lineage', Object.keys(species.lineages), 'наследие'],
        ['spellAbility', species.spellAbilities, 'характеристику магии вида'],
        ['speciesSkill', species.skillOptions, 'навык вида'],
        ['originFeat', species.featOptions, 'черту происхождения'],
    ];
    requireValid(species.sizes.includes(b.size), 'Выберите доступный размер.');
    for (const [field,allowed,label] of options) {
        const key = b[field];
        requireValid(key === '' || allowed.includes(key), 'Выберите ' + label + ' из списка.');
        if (allowed.length && !key && field !== 'speciesSkill') warnings.push('Выберите ' + label + '.');
    }
    const ids = [bg.featId];
    if (b.originFeat) {
        requireValid(!ids.includes(b.originFeat) || rules.originFeats[b.originFeat].repeatable,
            'Предыстория уже даёт эту черту.');
        ids.push(b.originFeat);
    }
    return ids;
}

function plan(b, first, scores, origins, warnings, rules, features, bg) {
    const levels = b.levels, taken = {};
    const armor = [], weapons = [], tools = [], slots = [];
    let total = 0, caster = false, fighting = false;
    for (const key of b.levelOrder) {
        total++;
        const n = taken[key] = (taken[key] || 0) + 1;
        const level = levels[key], cls = rules.classes[key], book = books.classes[key];
        const sub = own(b.subclasses,key) ? b.subclasses[key] : '';
        requireValid(sub === '' || (level >= 3 && own(book.subclasses,sub)),
            'Проверьте подкласс. ' + cls.name + ' получает его с 3-го уровня.');
        if (n === 3 && !sub) warnings.push('Не указан подкласс (' + cls.name + ').');
        if (n === 1 && key !== first) {
            for (const check of [first,key]) {
                const target = rules.classes[check];
                requireValid(target.multiclass.every(group => group.some(stat => scores[stat] >= 13)),
                    'Для мультикласса не выполнены требования класса «' + target.name + '».');
            }
        }
        if (n === 1) {
            armor.push(...(key === first ? cls.armorProficiencies : cls.multiclassArmor));
            weapons.push(...(key === first ? cls.weapons : cls.multiclassWeapons));
            tools.push(...(key === first ? cls.tools : cls.multiclassTools));
        }
        if (n === 3 && sub === 'college_of_valor') {
            armor.push('medium','shield');
            weapons.push('Воинское оружие');
        }
        caster ||= Boolean(cls.caster) || n >= 3 && ['eldritch_knight','arcane_trickster'].includes(sub);
        fighting ||= key === 'fighter' || ['paladin','ranger'].includes(key) && n >= 2;
        if (![4,8,12,16,19].includes(n) && !(key === 'fighter' && [6,14].includes(n) || key === 'rogue' && n === 10)) continue;
        const slot = key + '-' + n;
        slots.push(slot);
        const increase = own(b.increases,slot) ? b.increases[slot] : {};
        requireValid(isObject(increase) && Object.entries(increase).every(([k,v]) =>
            own(scores,k) && (v === 1 || v === 2)),
            'Укажите только повышаемые характеристики и целые бонусы +1 или +2.');
        let gain = 2, cap = 20;
        if (own(b.feats,slot)) {
            const id = b.feats[slot];
            requireValid(own(books.feats,id), 'Выберите черту из списка.');
            const feat = books.feats[id], req = feat.requires;
            requireValid((feat.kind !== 'style' || fighting) && total >= feat.minLevel &&
                (!req.caster || caster) && (!req.armor || armor.includes(req.armor)) &&
                (!req.any13.length || req.any13.some(k => scores[k] >= 13)),
                'Не выполнены требования черты «' + feat.name + '».');
            requireValid(feat.repeatable || !(features.includes(id) || origins.includes(id)),
                'Эту черту нельзя выбрать повторно.');
            requireValid(Object.keys(increase).every(k => feat.abilities.includes(k)),
                'Черта не позволяет повысить эту характеристику.');
            if (id === 'resilient') {
                const already = [...rules.classes[first].saves];
                if (taken.rogue >= 15) already.push('wis','cha');
                requireValid(!(taken.monk >= 14) && Object.keys(increase).every(k => !already.includes(k)),
                    'Выберите спасбросок без владения.');
            }
            gain = feat.gain;
            cap = feat.cap;
            features.push(id);
            const training = {lightly_armored:['light','shield'], moderately_armored:['medium'], heavily_armored:['heavy']};
            armor.push(...(training[id] || []));
        }
        const spent = sum(Object.values(increase));
        requireValid(spent <= gain, 'Превышено число повышений характеристик.');
        if (spent < gain) warnings.push(cls.name + ', ур. ' + n + ' — осталось распределить ' + (gain-spent) + '.');
        for (const [stat,amount] of Object.entries(increase)) {
            scores[stat] += amount;
            requireValid(scores[stat] <= cap, 'Нельзя повысить характеристику выше ' + cap + '.');
        }
    }
    requireValid([...Object.keys(b.increases), ...Object.keys(b.feats)].every(k => slots.includes(k)),
        'Это повышение ещё не доступно на выбранных уровнях.');
    for (const [key,stats] of [['barbarian',['str','con']], ['monk',['dex','wis']]]) {
        if (levels[key] === 20) for (const stat of stats) scores[stat] = Math.min(25, scores[stat]+4);
    }
    tools.push(...(bg.tools || []));
    return {armorProficiencies:[...new Set(armor)], weapons:[...new Set(weapons)],
        tools:[...new Set(tools)], featSlots:slots};
}

function otherSkills(b, known, extraCount, warnings, rules) {
    function add(ids, candidates, count) {
        requireValid(Array.isArray(ids) && ids.length <= count, 'Проверьте число дополнительных навыков.');
        for (const skill of ids) {
            requireValid(candidates.includes(skill) && !known.includes(skill),
                'Выберите доступные дополнительные навыки без повторов.');
            known.push(skill);
        }
        return count - ids.length;
    }
    if (b.speciesSkill) add([b.speciesSkill], Object.keys(rules.skills), 1);
    for (const [key,ids] of Object.entries(b.multiclassSkills)) {
        const cls = rules.classes[key];
        add(ids, cls.skills, cls.multiclassSkills);
    }
    if (add(b.extraSkills, Object.keys(rules.skills), extraCount)) {
        warnings.push('Остались владения от черты. Выберите навыки или отметьте инструменты в заметках.');
    }
}

function spellAccess(spell,key,limits) {
    const source = ['fighter','rogue'].includes(key) ? 'wizard' : key;
    return spell.classes.includes(source) && (spell.level > 0 && spell.level <= limits.maxLevel ||
        spell.level === 0 && limits.cantrips > 0);
}

// A spell shared by several classes can move to another class when one limit is full.
export function validatePrepared(data, stats, catalog = books) {
    if (!own(data,'play')) return;
    const {prepared} = data.play, {spellcasting:casting,grantedSpells} = stats;
    requireValid(Array.isArray(prepared) && prepared.every(id =>
        own(catalog.spells,id) && data.build.spells.includes(id)) && new Set(prepared).size === prepared.length,
        'Отмечать можно только заклинания из своей книги.');
    for (const kind of ['cantrips','prepared']) {
        const positions = Object.entries(casting).flatMap(([key,row]) => Array(row[kind]).fill(key));
        const assigned = [];
        function place(id, visited) {
            const spell = catalog.spells[id];
            for (const [i,key] of positions.entries()) {
                if (visited.has(i) || !spellAccess(spell,key,casting[key])) continue;
                visited.add(i);
                if (!assigned[i] || place(assigned[i],visited)) {
                    assigned[i] = id;
                    return true;
                }
            }
            return false;
        }
        for (const id of prepared) {
            if (grantedSpells.includes(id) || (catalog.spells[id].level === 0) !== (kind === 'cantrips')) continue;
            requireValid(place(id, new Set()), kind === 'cantrips' ? 'Превышено число заговоров у доступных классов.' :
                'Превышено число подготовленных заклинаний у доступных классов.');
        }
    }
}

function magic(b, mods, pb, species, lineage, rules) {
    const casting = {}, extraSpells = new Set(), rows = [];
    let pact = {count:0, level:0}, attacks = 1;
    if (own(b,'terrain')) requireValid(b.subclasses.druid === 'circle_of_the_land' &&
        ['arid','polar','temperate','tropical'].includes(b.terrain), 'Выберите местность для Круга земли.');
    if (own(b,'starMap')) requireValid(b.subclasses.druid === 'circle_of_the_stars' &&
        typeof b.starMap === 'boolean', 'Звёздная карта доступна только друиду Круга звёзд.');
    for (const source of [species,lineage]) {
        for (const [threshold,ids] of Object.entries(source.spells || {})) {
            if (sum(Object.values(b.levels)) >= Number(threshold)) ids.forEach(id => extraSpells.add(id));
        }
    }
    for (const [key,level] of Object.entries(b.levels)) {
        const cls = rules.classes[key], book = books.classes[key];
        const sub = book.subclasses[b.subclasses[key]] || {};
        let row = book.levels[level-1];
        attacks = Math.max(attacks,row.attacks);
        for (const grant of [...(book.grants || []), ...(sub.grants || [])]) {
            if (grant.map && !b.starMap) continue;
            if (grant.level <= level && (!grant.option || grant.option === b.terrain)) extraSpells.add(grant.spellId);
        }
        let caster = cls.caster, stat = cls.spellAbility;
        if (sub.levels?.length) {
            row = sub.levels[level-1];
            caster = 'third';
            stat = 'int';
        }
        if (!caster) continue;
        let maximum;
        if (caster === 'pact') {
            pact = {count:row.pactSlots, level:row.pactLevel};
            maximum = pact.level;
        } else {
            maximum = row.slots.findLastIndex(n => n > 0) + 1;
            const effective = caster === 'full' ? level : caster === 'half' ? 0 : Math.floor(level/3);
            rows.push([effective, row.slots]);
        }
        casting[key] = {ability:stat, dc:8 + pb + mods[stat], attack:pb + mods[stat],
            maxLevel:maximum, cantrips:row.cantrips, prepared:row.prepared};
    }
    let slots = Array(9).fill(0);
    if (rows.length === 1) slots = rows[0][1];
    else if (rows.length) {
        const half = (b.levels.paladin || 0) + (b.levels.ranger || 0);
        const combined = sum(rows.map(r => r[0])) + Math.ceil(half/2);
        slots = books.classes.advancement[combined - 1].slots;
    }
    const seen = new Set();
    if (b.subclasses.bard === 'college_of_valor' && b.levels.bard >= 6) attacks = Math.max(2,attacks);
    for (const id of b.spells) {
        requireValid(own(books.spells,id) && !seen.has(id), 'Выберите заклинания из каталога без повторов.');
        seen.add(id);
        const spell = books.spells[id];
        requireValid(extraSpells.has(id) || Object.entries(casting).some(([key,limits]) =>
            spellAccess(spell,key,limits)),
            '«' + spell.name + '» недоступно для выбранных классов и уровней.');
    }
    return {slots, pact, spellcasting:casting, attacks, grantedSpells:[...extraSpells].sort()};
}

function inventory(items, speciesId, armor, strength, warnings) {
    const seen = new Set();
    requireValid(items.length <= 500, 'Допустимо не более 500 строк инвентаря.');
    let weight = armor.weight, attuned = 0, unknown = 0;
    for (const entry of items) {
        requireValid(isObject(entry) && Object.keys(entry).length === 3 &&
            ['id','qty','attuned'].every(k => own(entry,k)), 'Проверьте поля предмета.');
        const {id,qty,attuned:bond} = entry;
        requireValid(own(books.items,id) && !seen.has(id), 'Выберите предметы из каталога без повторов.');
        seen.add(id);
        const item = books.items[id];
        requireValid(Number.isInteger(qty) && qty >= 1 && qty <= 999 && typeof bond === 'boolean',
            'Укажите количество от 1 до 999 и признак настройки.');
        if (bond) {
            requireValid(qty === 1 && item.attunement, 'Настройте один подходящий предмет.');
            attuned++;
        }
        if (item.weight == null) unknown++;
        else weight += item.weight * qty;
    }
    requireValid(attuned <= 3, 'Можно настроиться максимум на три предмета.');
    const capacity = strength * (speciesId === 'goliath' ? 30 : 15);
    if (unknown) warnings.push('Вес некоторых позиций не указан (' + unknown + ').');
    if (weight > capacity) warnings.push('Превышена грузоподъёмность.');
    return {weight:Math.floor(weight*1000 + 0.5)/1000, capacity, attuned};
}

// Character Rules pc_02, Druidic, Thieves' Cant and Deft Explorer. Class levels
// unlock each grant once. A spell or a temporary means of reading is not fluency.
function languageGrants(d) {
    const levels = d.build?.levels ?? {[d.classId]:1};
    const automatic = [{id:'lang_common', source:'pc_02'}];
    const choices = [{key:'creation', source:'pc_02', count:2}];
    if (levels.druid >= 1) automatic.push({id:'lang_druidic', source:'cf_cls_druid_01_01'});
    if (levels.rogue >= 1) {
        automatic.push({id:'lang_thieves_cant', source:'cf_cls_rogue_01_03'});
        choices.push({key:'rogue', source:'cf_cls_rogue_01_03', count:1});
    }
    if (levels.ranger >= 2) choices.push({key:'ranger', source:'cf_cls_ranger_02_01', count:2});
    return {automatic, choices};
}

// Apply only after an explicit class edit. Imports must go through strict validation.
export function reconcileLanguages(d) {
    const extra = d.build?.languageChoices;
    if (!extra) return;
    const {automatic,choices} = languageGrants(d);
    const guaranteed = new Set(automatic.map(v=>v.id));
    for (const key of ['rogue','ranger']) {
        if (!own(extra,key)) continue;
        if (!choices.some(c=>c.key===key)) delete extra[key];
        else {
            extra[key] = extra[key].filter(id=>!guaranteed.has(id));
            if (!extra[key].length) delete extra[key];
        }
    }
    if (!Object.keys(extra).length) delete d.build.languageChoices;
}

export function languagePlan(d, rules) {
    const b = d.build || {};
    const {automatic,choices} = languageGrants(d);
    const sources = Object.fromEntries(automatic.map(({id,source})=>[id,source]));
    const extra = own(b,'languageChoices') ? b.languageChoices : {};
    requireValid(isObject(extra) && Object.keys(extra).every(key=>key!=='creation' && choices.some(c=>c.key===key)),
        'Проверьте источники дополнительных языков и уровни классов.');
    let remaining = 0;
    for (const c of choices) {
        const base = c.key==='creation';
        const picks = base ? (own(b,'languages') ? b.languages : []) : (own(extra,c.key) ? extra[c.key] : []);
        if (base) {
            requireValid(Array.isArray(picks) && picks.length<=2 && [...picks].every(id=>
                own(rules.languages,id) && rules.languages[id].category==='standard' && !rules.languages[id].initial)
                && new Set(picks).size===picks.length, 'Выберите до двух разных стандартных языков помимо Общего.');
        } else {
            requireValid(Array.isArray(picks) && picks.length<=c.count,
                'Превышено число дополнительных языков или указан неверный формат.');
        }
        for (const id of picks) {
            requireValid(own(rules.languages,id) && !own(sources,id),
                'Выберите дополнительные языки из списка без повторения уже известных.');
            sources[id] = c.source;
        }
        c.selected = picks.slice();
        remaining += c.count - picks.length;
    }
    const ids = Object.keys(rules.languages);
    for (const c of choices) {
        c.options = ids.filter(id=>(!own(sources,id) || c.selected.includes(id)) &&
            (c.key!=='creation' || rules.languages[id].category==='standard'));
    }
    return {known:Object.keys(sources), automatic, choices, sources, remaining};
}

function classChoices(b, advice) {
    const {sorcerer = 0, fighter = 0} = b.levels;
    const sorcery = books.classes.sorcerer, battle = books.classes.fighter.subclasses.battle_master;
    const metamagicCount = sorcerer ? sorcery.levels[sorcerer-1].metamagic_count : 0;
    // PHB 2024 p. 71, Combat Superiority. This count is not in the class table.
    const maneuverCount = b.subclasses.fighter === 'battle_master' && fighter >= 3 ?
        3 + 2 * [7,10,15].filter(n => fighter >= n).length : 0;

    function options(book, tag, field, count, label) {
        const ids = count ? book.features.filter(row => row.option === tag).map(row => row.id) : [];
        const picks = b[field] || [];
        requireValid(picks.length <= count, label + ' — можно выбрать не более ' + count + '.');
        requireValid(picks.every(id => ids.includes(id)) && new Set(picks).size === picks.length,
            label + ' — укажите доступные варианты без повторов.');
        if (picks.length < count) advice.push(label + ' — ещё можно выбрать ' + (count-picks.length) + '.');
        return ids;
    }

    return {
        metamagicCount, maneuverCount,
        metamagicOptions:options(sorcery,'metamagic','metamagic',metamagicCount,'Метамагия'),
        maneuverOptions:options(battle,'maneuver','maneuvers',maneuverCount,'Приёмы мастера боя'),
    };
}

function training(b, proficient, features, warnings, rules) {
    const {levels, fightingStyles:styles=[], expertise=[]} = b;
    const styleCount = Number(Boolean(levels.fighter)) + Number(levels.paladin >= 2) +
        Number(levels.ranger >= 2) + Number(levels.fighter >= 7 && b.subclasses.fighter === 'champion');
    requireValid(styles.length <= styleCount && styles.every(k => !features.includes(k) &&
        own(books.feats,k) && books.feats[k].kind === 'style') && new Set(styles).size === styles.length,
        'Выберите доступные боевые стили без повторов.');
    if (styles.length < styleCount) warnings.push('Можно выбрать боевые стили.');
    if (features.includes('boon_of_skill')) {
        proficient.push(...Object.keys(rules.skills).filter(k => !proficient.includes(k)));
    }
    const picks = [['rogue',1,2],['rogue',6,2],['bard',2,2],['bard',9,2],['ranger',2,1],['ranger',9,2]];
    const count = sum(picks.map(([key,n,num]) => levels[key] >= n ? num : 0)) +
        Number(features.includes('skill_expert')) + Number(features.includes('boon_of_skill'));
    const academic = ['arcana','history','investigation','medicine','nature','religion'];
    const scholarOptions = levels.wizard >= 2 ? academic.filter(k => proficient.includes(k) && !expertise.includes(k)) : [];
    if (own(b,'scholar')) requireValid(scholarOptions.includes(b.scholar),
        'Для академических знаний выберите доступный освоенный навык без экспертности.');
    else if (scholarOptions.length) warnings.push('Можно выбрать академическую экспертность волшебника.');
    const expertiseCount = Math.min(count,proficient.length-Number(own(b,'scholar')));
    requireValid(expertise.length <= expertiseCount && expertise.every(k => proficient.includes(k)) &&
        new Set(expertise).size === expertise.length, 'Для экспертности выберите разные освоенные навыки.');
    if (expertise.length < expertiseCount) warnings.push('Можно выбрать навыки для экспертности.');
    return {styleCount, expertiseCount, scholarOptions};
}

function defense(levels, armor, mods, features, subs) {
    let ac = armor.base;
    let acReason = String(ac) + (armor.shield ? '' : ' (' + armor.name + ')');
    const category = armor.category;
    if (category !== 'heavy') {
        let dex = mods.dex;
        if (category === 'medium') dex = Math.min(features.includes('medium_armor_master') ? 3 : 2, dex);
        ac += dex;
        acReason += term(dex, 'ЛОВ');
    }
    let extra;
    if (category === 'none') {
        if (levels.barbarian && mods.con > 0) extra = 'con';
        if (levels.monk && !armor.shield && mods.wis > (extra ? mods[extra] : 0)) extra = 'wis';
        if (subs.sorcerer === 'draconic_sorcery' || subs.bard === 'college_of_dance' && !armor.shield) {
            if (mods.cha > (extra ? mods[extra] : 0)) extra = 'cha';
        }
    }
    if (extra) {
        ac += mods[extra];
        acReason += term(mods[extra], {con:'ТЕЛ',wis:'МДР',cha:'ХАР'}[extra]);
    }
    if (features.includes('defense') && category !== 'none') {
        ac++;
        acReason += term(1, 'стиль');
    }
    if (armor.shield) {
        ac += 2;
        acReason += term(2, 'щит');
    }
    return {ac, acReason};
}

function health(b, con, species, tough, rules) {
    const {levelOrder, hpRolls:rolls={}} = b;
    const allowed = levelOrder.slice(1).map((_,i) => String(i+2));
    requireValid(isObject(rolls) && Object.keys(rolls).every(k => allowed.includes(k)),
        'Проверьте уровни бросков костей хитов.');
    let hp = 0, floor = 0;
    const hitDice = {}, terms = [], fixed = {};
    for (const [i,key] of levelOrder.entries()) {
        const cls = rules.classes[key], die = cls.hitDie, label = 'd'+die, n = i+1;
        hitDice[label] = (hitDice[label] || 0) + 1;
        let raw;
        if (n === 1) {
            raw = die;
            terms.push(die + ' (' + cls.name + ')');
        } else if (own(rolls,String(n))) {
            raw = rolls[n];
            requireValid(Number.isInteger(raw) && raw >= 1 && raw <= die,
                'Уровень ' + n + ' — укажите бросок от 1 до ' + die + '.');
            terms.push(raw + ' (' + label + ', ур. ' + n + ')');
        } else {
            raw = Math.floor(die/2) + 1;
            fixed[key] = (fixed[key] || 0) + 1;
        }
        const gain = Math.max(1, raw+con);
        floor += gain - raw - con;
        hp += gain;
    }
    for (const [key,count] of Object.entries(fixed)) {
        const cls = rules.classes[key];
        terms.push(count + ' × ' + (Math.floor(cls.hitDie/2)+1) + ' (' + cls.name + ')');
    }
    const total = levelOrder.length;
    hp += total*(species.hpPerLevel + tough);
    let hpReason = terms.join(' + ') + term(total*con, 'ТЕЛ');
    if (floor) hpReason += term(floor, 'минимум 1 за кость');
    if (species.hpPerLevel) hpReason += term(total*species.hpPerLevel,species.name);
    if (tough) hpReason += term(total*tough,'черта');
    return {hp,hpReason,hitDice};
}

export function calculate(data, rules) {
    requireValid(isObject(data), 'Передайте параметры персонажа в виде объекта.');
    const cls = choice(rules.classes, data.classId, 'класс');
    const species = choice(rules.species, data.speciesId, 'вид');
    const background = choice(rules.backgrounds, data.backgroundId, 'предысторию');
    const startingArmor = choice(rules.armor, data.armorId, 'вариант защиты');
    const advanced = own(data,'build'), b = build(data,species,rules), first = data.classId;
    const armor = own(b,'wornArmorId') ? choice(rules.armor,b.wornArmorId,'текущую защиту') : startingArmor;
    const levels = b.levels, level = sum(Object.values(levels)), pb = 2 + Math.floor((level-1)/4);
    const scores = abilityScores(data,rules,background);
    const chosen = data.skills;
    requireValid(Array.isArray(chosen) && chosen.length === cls.skillCount,
        'Выберите ровно ' + cls.skillCount + ' навыка класса.');
    requireValid([...chosen].every(key => cls.skills.includes(key)), 'Выберите навыки из списка доступных классу.');
    requireValid(new Set(chosen).size === chosen.length, 'Каждый навык класса можно выбрать только один раз.');
    requireValid(chosen.every(key => !background.skills.includes(key)),
        'Предыстория уже даёт этот навык. Выберите другой навык класса.');
    const proficient = [...background.skills, ...chosen];
    const warnings = [], features = [];
    let extra = {}, origins = [background.featId];
    if (advanced) {
        origins = origin(b,species,background,warnings,rules);
        extra = plan(b,first,scores,origins,warnings,rules,features,background);
        const trained = extra.armorProficiencies;
        for (const kit of [startingArmor,armor]) {
            requireValid((kit.category === 'none' || trained.includes(kit.category)) &&
                (!kit.shield || trained.includes('shield')), 'Нет владения выбранной бронёй или щитом.');
        }
    } else {
        requireValid(cls.armor.includes(data.armorId), 'Этот вариант защиты недоступен для класса в конструкторе.');
    }
    const langs = languagePlan(data,rules);
    extra.languageSources = langs.sources;
    extra.languageRemaining = langs.remaining;
    if (!advanced || own(b,'languages') || own(b,'languageChoices') || langs.known.length>1 || langs.remaining>2) {
        extra.languages = langs.known;
    }
    const passive = [...origins,...features].map(k => rules.originFeats[k] || {});
    if (advanced) {
        const advice = [];
        const count = sum(passive.map(f => f.skillCount || 0)) + Number(features.includes('skill_expert'));
        otherSkills(b,proficient,count,advice,rules);
        Object.assign(extra,training(b,proficient,features,advice,rules),classChoices(b,advice));
        if (extra.languages && langs.remaining) advice.push('Языки — ещё можно выбрать ' + langs.remaining + '.');
        if (!b.speciesSkill && species.skillOptions.some(k => !proficient.includes(k))) {
            warnings.push('Выберите навык вида.');
        }
        for (const key of Object.keys(levels)) {
            const c = rules.classes[key];
            if (key !== first && c.multiclassSkills > (b.multiclassSkills[key]?.length || 0) &&
                c.skills.some(k => !proficient.includes(k))) {
                warnings.push('Выберите навык мультикласса (' + c.name + ').');
            }
        }
        extra.pending = [...warnings];
        warnings.push(...advice);
        if (features.length) warnings.push('У черт развития учтены повышения характеристик и отдельные постоянные эффекты.');
    }
    const mods = {}, saves = {}, skills = {}, trainedSaves = new Set(cls.saves);
    const half = levels.bard >= 2 ? Math.floor(pb/2) : 0;
    if (levels.monk >= 14) Object.keys(scores).forEach(k => trainedSaves.add(k));
    if (levels.rogue >= 15) ['wis','cha'].forEach(k => trainedSaves.add(k));
    for (const [slot,id] of Object.entries(b.feats)) {
        if (id === 'resilient') {
            for (const stat of Object.keys(b.increases[slot] || {})) {
                trainedSaves.add(stat);
            }
        }
    }
    for (const [key,score] of Object.entries(scores)) {
        mods[key] = Math.floor((score - 10)/2);
        saves[key] = mods[key] + (trainedSaves.has(key) ? pb : 0);
    }
    for (const [key,skill] of Object.entries(rules.skills)) {
        skills[key] = mods[skill.ability] + (proficient.includes(key) ? pb : half);
    }
    for (const skill of b.expertise || []) skills[skill] += pb;
    if (b.scholar) skills[b.scholar] += pb;
    let {hp,hpReason,hitDice} = health(b,mods.con,species,sum(passive.map(f => f.hpPerLevel || 0)),rules);
    if (features.includes('boon_of_fortitude')) {
        hp += 40;
        hpReason += term(40,'эпический дар');
    }
    if (b.subclasses.sorcerer === 'draconic_sorcery') {
        hp += levels.sorcerer;
        hpReason += term(levels.sorcerer,'драконья стойкость');
    }
    const lineage = species.lineages[b.lineage] || {};
    let speed = lineage.speed ?? species.speed;
    let speedReason = speed + ' фт. (' + (lineage.name || species.name) + ')';
    if (scores.str < armor.strength) {
        speed -= 10;
        speedReason += ' − 10 фт. (Сила ниже порога)';
    }
    for (const key of ['barbarian','monk','ranger']) {
        const n = levels[key];
        if (!n || !advanced || armor.category === 'heavy') continue;
        if (key === 'monk' && (armor.shield || armor.category !== 'none')) continue;
        let bonus = books.classes[key].levels[n-1].speedBonus;
        if (key === 'barbarian' && n >= 5 || key === 'ranger' && n >= 6) bonus = 10;
        if (bonus) {
            speed += bonus;
            speedReason += term(bonus,rules.classes[key].name);
        }
    }
    for (const [key,amount] of [['speedy',10],['boon_of_speed',30]]) {
        if (features.includes(key)) {
            speed += amount;
            speedReason += term(amount, books.feats[key].name);
        }
    }
    let initiative = mods.dex;
    let initiativeReason = (mods.dex >= 0 ? '+' : '') + mods.dex + ' (ЛОВ)';
    if (passive.some(f => f.initiativeProficiency)) {
        initiative += pb;
        initiativeReason += term(pb,rules.originFeats.alert.name);
    }
    const discount = Math.max(...passive.map(f => f.discountPercent || 0));
    const cost = startingArmor.cost*(100-discount)/100;
    const gold = Math.round((cls.gold + background.gold - cost)*100)/100;
    requireValid(gold >= 0, 'На этот вариант защиты не хватает стартового золота.');
    const goldReason = cls.gold + ' (класс) + ' + background.gold + ' (предыстория) − ' + cost +
        ' (защита)' + (discount ? ' со скидкой ' + discount + '%' : '');
    if (advanced) {
        Object.assign(extra,magic(b,mods,pb,species,lineage,rules),
            inventory(b.items,data.speciesId,armor,scores.str,warnings),
            {warnings,hitDice,size:b.size,darkvision:lineage.darkvision ?? species.darkvision ?? 0});
    }
    return {
        level, pb, hp, hpReason, ...defense(levels, armor, mods, features.concat(b.fightingStyles || []), b.subclasses), speed, speedReason,
        initiative, initiativeReason, passive: 10 + skills.perception, gold, goldReason,
        scores, mods, saves, skills, proficient, stealthDisadvantage: armor.stealthDisadvantage, ...extra,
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
        requireValid(portraits.includes(input.portrait), 'Проверьте код образа персонажа.');
    }
    const data = {...input, name: name.trim(), notes};
    const stats = calculate(data,rules);
    if (own(input,'play')) {
        requireValid(own(input,'build'), 'Игровое состояние недоступно для старого формата карточки.');
        validatePlay(input,stats,books);
        validatePrepared(input,stats,books);
    }
    if (own(data,'build')) {
        requireValid(new TextEncoder().encode(JSON.stringify(data)).length <= 62 * 1024,
            'Карточка слишком велика для переноса. Сократите заметки, список предметов или заклинаний.');
    }
    return {data,stats};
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
    const {data,stats} = validated(body.data, rules);
    if (stats.pending?.length) throw new Error(stats.pending[0]);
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

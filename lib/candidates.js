"use strict";

const CommonData = require("./common-data.js");
const ClassConfig = require("./class-config.js");

const SLOT_ID_MAP = { "3": "ring", "4": "pendant", "5": "head", "6": "chest", "7": "legs", "8": "hands" };
const SLOTS = ["weapon1", "weapon2", "head", "chest", "ring", "pendant", "legs", "hands"];

function getChengyinValue(type) {
    const max = CommonData.MAX_VALUES[type];
    return max ? Math.round(max * 0.94 * 100) / 100 : 0;
}

function isChengyinEquip(equip) {
    if (!equip || !equip.mainStat) return false;
    const checkStat = (stat) => {
        const cv = getChengyinValue(stat.type);
        if (cv && Math.abs(stat.value - cv) > 0.1) return false;
        return true;
    };
    if (!checkStat(equip.mainStat)) return false;
    for (const s of (equip.subStats || [])) {
        if (!checkStat(s)) return false;
    }
    return true;
}

function getEquipAveragePercent(equip) {
    if (!equip || !equip.mainStat) return 0;
    let total = 0, count = 0;
    const max = CommonData.MAX_VALUES[equip.mainStat.type];
    if (max) { total += equip.mainStat.value / max; count++; }
    for (const s of (equip.subStats || [])) {
        const m = CommonData.MAX_VALUES[s.type];
        if (m) { total += s.value / m; count++; }
    }
    return count > 0 ? total / count : 0;
}

function createChengyinVersion(equip) {
    const copy = JSON.parse(JSON.stringify(equip));
    copy.id = equip.id + "_chengyin";
    copy.isChengyin = true;
    const mv = getChengyinValue(equip.mainStat.type);
    if (mv) copy.mainStat.value = mv;
    for (const s of copy.subStats) {
        const sv = getChengyinValue(s.type);
        if (sv) s.value = sv;
    }
    return copy;
}

function isEquipAvailableForClass(equip, className) {
    const available = equip.availableClasses || [];
    return available.length === 0 || available.includes(className);
}

/**
 * 从导出 JSON 的 equipData 数组构建每个部位的候选装备池
 * @param {Array} equipData - JSON 导出中的装备数组
 * @param {string} className - 流派名（如"鸣金影"）
 * @returns {{ slots: string[], candidates: Object, slotSizes: number[], total: number }}
 */
function buildCandidates(equipData, className) {
    const weaponRules = ClassConfig.WEAPON_RULES[className] || [];
    const weapon1TypeId = weaponRules[0] || null;
    const weapon2TypeId = weaponRules[1] || weapon1TypeId;

    const raw = { weapon1: [], weapon2: [], head: [], chest: [], ring: [], pendant: [], legs: [], hands: [] };

    for (const equip of equipData) {
        if (!isEquipAvailableForClass(equip, className)) continue;
        if (equip.slotId === "1") {
            if (equip.weaponTypeId && equip.weaponTypeId === weapon1TypeId) raw.weapon1.push(equip);
            if (equip.weaponTypeId && equip.weaponTypeId === weapon2TypeId && weapon2TypeId !== weapon1TypeId) raw.weapon2.push(equip);
            if (weapon1TypeId === weapon2TypeId && equip.weaponTypeId === weapon1TypeId) {
                raw.weapon1.push(equip);
                raw.weapon2.push(equip);
            }
        } else {
            const slot = SLOT_ID_MAP[equip.slotId];
            if (slot) raw[slot].push(equip);
        }
    }

    const candidates = {};
    for (const slot of SLOTS) {
        candidates[slot] = [];
        for (const equip of raw[slot]) {
            if (equip.isChengyin || isChengyinEquip(equip)) {
                candidates[slot].push(equip);
            } else {
                const pct = getEquipAveragePercent(equip);
                if (pct < 0.92) {
                    candidates[slot].push(createChengyinVersion(equip));
                } else if (pct >= 0.96) {
                    candidates[slot].push(equip);
                } else {
                    candidates[slot].push(equip);
                    candidates[slot].push(createChengyinVersion(equip));
                }
            }
        }
    }

    const slotSizes = SLOTS.map(s => Math.max(1, candidates[s].length));
    const total = slotSizes.reduce((a, b) => a * b, 1);
    return { slots: SLOTS, candidates, slotSizes, total };
}

module.exports = { buildCandidates, SLOTS, getChengyinValue };

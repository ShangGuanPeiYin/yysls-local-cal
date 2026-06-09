"use strict";

/**
 * 将组合编号解码为每个槽位的装备下标数组
 * @param {number} index - 组合编号（0 到 total-1）
 * @param {number[]} slotSizes - 每个部位的候选数
 * @returns {number[]} 每个部位对应的下标
 */
function decode(index, slotSizes) {
    const result = new Array(slotSizes.length);
    let rem = index;
    for (let i = slotSizes.length - 1; i >= 0; i--) {
        result[i] = rem % slotSizes[i];
        rem = Math.floor(rem / slotSizes[i]);
    }
    return result;
}

/**
 * 将总范围 [0, total) 均分为 n 片，返回各片的 {start, end}
 */
function partition(total, n) {
    const parts = [];
    const base = Math.floor(total / n);
    const remainder = total % n;
    let start = 0;
    for (let i = 0; i < n; i++) {
        const size = base + (i < remainder ? 1 : 0);
        parts.push({ start, end: start + size });
        start += size;
    }
    return parts;
}

module.exports = { decode, partition };

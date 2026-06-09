"use strict";

const { workerData, parentPort } = require("worker_threads");
const { decode } = require("./lib/combinator.js");
const runtime = require("./runtime/excel-runtime.js");

const { candidates, slotSizes, slots, config, start, end } = workerData;

const REPORT_INTERVAL = 100000;

// 小顶堆：维护 topN 结果（按 graduationRate 升序，堆顶最小）
class MinHeap {
    constructor(maxSize) {
        this.maxSize = maxSize;
        this.data = [];
    }
    push(item) {
        if (this.data.length < this.maxSize) {
            this.data.push(item);
            this._bubbleUp(this.data.length - 1);
        } else if (item.rate > this.data[0].rate) {
            this.data[0] = item;
            this._sinkDown(0);
        }
    }
    _bubbleUp(i) {
        while (i > 0) {
            const parent = Math.floor((i - 1) / 2);
            if (this.data[parent].rate <= this.data[i].rate) break;
            [this.data[parent], this.data[i]] = [this.data[i], this.data[parent]];
            i = parent;
        }
    }
    _sinkDown(i) {
        const n = this.data.length;
        while (true) {
            let smallest = i;
            const l = 2 * i + 1, r = 2 * i + 2;
            if (l < n && this.data[l].rate < this.data[smallest].rate) smallest = l;
            if (r < n && this.data[r].rate < this.data[smallest].rate) smallest = r;
            if (smallest === i) break;
            [this.data[smallest], this.data[i]] = [this.data[i], this.data[smallest]];
            i = smallest;
        }
    }
    toSorted() {
        return [...this.data].sort((a, b) => b.rate - a.rate);
    }
}

async function run() {
    await runtime.ready;

    const heap = new MinHeap(config.topN || 20);
    const bowTypes = config.bow === "all" ? ["precision", "crit", "intent"] : [config.bow || "crit"];
    let checked = 0;

    const baseOptions = {
        className: config.className,
        setName: config.setName || "",
        xinfa: config.xinfa || [],
        loanDingyin: true,
    };

    for (let i = start; i < end; i++) {
        const indices = decode(i, slotSizes);
        const equippedItems = {};
        for (let s = 0; s < slots.length; s++) {
            const slot = slots[s];
            const pool = candidates[slot];
            if (pool.length > 0) equippedItems[slot] = pool[indices[s]];
        }

        for (const bow of bowTypes) {
            checked++;
            const result = runtime.calculate({ ...baseOptions, bow, equippedItems });
            if (result && result.graduationRate != null) {
                heap.push({
                    rate: result.graduationRate,
                    damage: result.totalDamage,
                    dps: result.dps,
                    bow,
                    equippedItems,
                });
            }
        }

        if ((i - start + 1) % REPORT_INTERVAL === 0) {
            parentPort.postMessage({ type: "progress", checked });
        }
    }

    parentPort.postMessage({ type: "done", topN: heap.toSorted(), checked });
}

run().catch(err => {
    parentPort.postMessage({ type: "error", message: err.message });
});

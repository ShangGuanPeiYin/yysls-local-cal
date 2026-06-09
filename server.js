"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { Worker } = require("worker_threads");
const { buildCandidates } = require("./lib/candidates.js");
const { partition } = require("./lib/combinator.js");

const PORT = 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const WORKER_PATH = path.join(__dirname, "worker.js");

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css",
    ".js": "application/javascript",
    ".json": "application/json",
};

// 活跃任务 taskId -> { sse: Response, done: bool }
const tasks = new Map();

function serveStatic(req, res) {
    const filePath = req.url === "/" ? path.join(PUBLIC_DIR, "index.html") : path.join(PUBLIC_DIR, req.url);
    const ext = path.extname(filePath);
    fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end("Not found"); return; }
        res.writeHead(200, { "Content-Type": MIME[ext] || "text/plain" });
        res.end(data);
    });
}

function handleStart(req, res) {
    let body = "";
    req.on("data", d => body += d);
    req.on("end", () => {
        let payload;
        try { payload = JSON.parse(body); } catch (e) {
            res.writeHead(400); res.end(JSON.stringify({ error: "JSON 格式错误" })); return;
        }

        const { equipData, config, previewOnly } = payload;
        if (!equipData || !config || !config.className) {
            res.writeHead(400); res.end(JSON.stringify({ error: "缺少 equipData 或 className" })); return;
        }

        const { candidates, slotSizes, slots, total } = buildCandidates(equipData, config.className);
        const threadCount = Math.min(config.threads || os.cpus().length, 16);

        // 仅预览候选池信息，不启动计算
        if (previewOnly) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ total, slotSizes, threadCount }));
            return;
        }

        const parts = partition(total, threadCount);
        const taskId = Date.now().toString(36) + Math.random().toString(36).slice(2);

        tasks.set(taskId, { sseRes: null, results: [], checked: 0, total, done: 0, threadCount, topN: config.topN || 20 });

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ taskId, total, slotSizes, threadCount }));

        // 启动 workers
        for (const part of parts) {
            const worker = new Worker(WORKER_PATH, {
                workerData: { candidates, slotSizes, slots, config, start: part.start, end: part.end }
            });
            worker.on("message", msg => {
                const task = tasks.get(taskId);
                if (!task) return;
                if (msg.type === "progress") {
                    task.checked += msg.checked;
                    sendSSE(task, { type: "progress", checked: task.checked, total });
                } else if (msg.type === "done") {
                    task.checked += msg.checked;
                    task.results.push(...msg.topN);
                    task.done++;
                    sendSSE(task, { type: "progress", checked: task.checked, total });
                    if (task.done === threadCount) {
                        const topN = task.results
                            .sort((a, b) => b.rate - a.rate)
                            .slice(0, task.topN);
                        sendSSE(task, { type: "done", topN, checked: task.checked, total });
                        tasks.delete(taskId);
                    }
                } else if (msg.type === "error") {
                    sendSSE(task, { type: "error", message: msg.message });
                }
            });
            worker.on("error", err => {
                const task = tasks.get(taskId);
                if (task) sendSSE(task, { type: "error", message: err.message });
            });
        }
    });
}

function sendSSE(task, data) {
    if (task.sseRes) {
        try { task.sseRes.write(`data: ${JSON.stringify(data)}\n\n`); } catch (_) {}
    } else {
        task._pending = task._pending || [];
        task._pending.push(data);
    }
}

function handleProgress(req, res, taskId) {
    const task = tasks.get(taskId);
    if (!task) { res.writeHead(404); res.end(); return; }

    res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "Access-Control-Allow-Origin": "*",
    });

    task.sseRes = res;
    if (task._pending) {
        for (const msg of task._pending) res.write(`data: ${JSON.stringify(msg)}\n\n`);
        delete task._pending;
    }

    req.on("close", () => { if (tasks.has(taskId)) task.sseRes = null; });
}

const server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

    if (req.method === "POST" && req.url === "/api/start") return handleStart(req, res);

    const progressMatch = req.url.match(/^\/api\/progress\/(.+)$/);
    if (req.method === "GET" && progressMatch) return handleProgress(req, res, progressMatch[1]);

    if (req.method === "GET") return serveStatic(req, res);

    res.writeHead(404); res.end();
});

server.listen(PORT, () => {
    console.log(`燕云十六声本地配装计算器已启动`);
    console.log(`请用浏览器打开: http://localhost:${PORT}`);
    console.log(`CPU 核心数: ${os.cpus().length}，建议线程数: ${os.cpus().length}`);
});

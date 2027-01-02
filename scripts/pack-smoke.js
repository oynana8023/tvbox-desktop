#!/usr/bin/env node
'use strict';

/**
 * 打包态冒烟（v0.13.1 事故防回归）
 *
 * 背景：蜘蛛 worker 以 ELECTRON_RUN_AS_NODE=1 纯 Node 模式 fork，纯 Node 读不了 app.asar。
 * 若某个 worker 依赖（npm 包 / runtime 文件）没有解包到 app.asar.unpacked，
 * 开发模式一切正常，打包版 worker 启动即退出码 1（v0.13.0 真机事故）。
 *
 * 本脚本对打包产物复刻主进程 launchWorker 的 fork 参数：
 *   1. 检查 app.asar.unpacked 中存在 node_modules/cheerio 与 server/runtime/spider-worker.js
 *   2. 以打包后的 Electron 可执行文件 + ELECTRON_RUN_AS_NODE=1 启动 worker
 *   3. 等待 ready 并调用 status RPC，确认返回 java/python 等运行时字段
 *
 * 用法：
 *   node scripts/pack-smoke.js                     # 自动找 dist/win-unpacked 或 dist/linux-unpacked
 *   node scripts/pack-smoke.js --app-dir <目录>    # 指定已解包的打包目录（含 resources/）
 */

const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');

const ROOT = path.join(__dirname, '..');

function pickAppDir() {
  const i = process.argv.indexOf('--app-dir');
  if (i >= 0 && process.argv[i + 1]) return path.resolve(process.argv[i + 1]);
  for (const name of ['win-unpacked', 'linux-unpacked', 'mac']) {
    const p = path.join(ROOT, 'dist', name);
    if (fs.existsSync(path.join(p, 'resources', 'app.asar'))) return p;
  }
  return '';
}

function pickExecutable(appDir) {
  const candidates = [
    path.join(appDir, 'TVBox Desktop.exe'),
    path.join(appDir, 'tvbox-desktop'),
    path.join(appDir, 'TVBox Desktop'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

function fail(msg) {
  console.error('PASS-FAIL 打包态冒烟: ' + msg);
  process.exit(1);
}

const appDir = pickAppDir();
if (!appDir) fail('未找到打包目录（先执行 electron-builder，或传 --app-dir）');

const resources = path.join(appDir, 'resources');
const unpacked = path.join(resources, 'app.asar.unpacked');
const worker = path.join(unpacked, 'server', 'runtime', 'spider-worker.js');
const cheerio = path.join(unpacked, 'node_modules', 'cheerio', 'package.json');

if (!fs.existsSync(path.join(resources, 'app.asar'))) fail('缺少 resources/app.asar');
if (!fs.existsSync(worker)) fail('缺少 app.asar.unpacked/server/runtime/spider-worker.js（server/runtime 未解包）');
if (!fs.existsSync(cheerio)) fail('缺少 app.asar.unpacked/node_modules/cheerio（node_modules 未解包，worker 会启动即崩）');

const exe = pickExecutable(appDir);
if (!exe) console.warn('提示：未找到打包后的 Electron 可执行文件，将使用当前 node 作为 execPath');

const child = fork(worker, [], {
  stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  execArgv: [],
  execPath: exe || process.execPath,
  windowsHide: true,
});

let settled = false;
const logs = [];
const done = (code) => {
  if (settled) return;
  settled = true;
  clearTimeout(timer);
  try { child.kill('SIGKILL'); } catch (_) {}
  process.exit(code);
};
const timer = setTimeout(() => fail('worker 30 秒内未完成 ready + status（日志：' + (logs.join(' | ') || '无') + '）'), 30000);

child.stderr.on('data', (d) => logs.push(String(d).trim().slice(0, 200)));
child.on('exit', (c, s) => fail(`worker 提前退出 code=${c} signal=${s}（日志：${logs.join(' | ') || '无'}）`));
child.on('message', (m) => {
  if (m && m.ready) {
    child.send({ rpcId: 'pack-smoke', op: 'status' });
    return;
  }
  if (m && m.workerLog) {
    logs.push(`${m.workerLog.tag}: ${String(m.workerLog.msg || '').slice(0, 200)}`);
    return;
  }
  if (m && m.rpcId === 'pack-smoke') {
    if (!m.ok) fail('status RPC 失败：' + (m.error || ''));
    const d = m.data || {};
    if (typeof d.java !== 'boolean' || typeof d.python !== 'boolean') fail('status 返回缺少 java/python 字段：' + JSON.stringify(d).slice(0, 120));
    console.log(`PASS 打包态冒烟：worker ready，status RPC 正常（java=${d.java} python=${d.python} dex2jar=${d.dex2jar}）`);
    done(0);
  }
});

'use strict';

/**
 * 运行日志（环形缓冲）
 *
 * 目的：让终端用户不用看开发者工具也能把「发生了什么」一键复制发给维护者。
 * 记录导入/切换/蜘蛛错误/worker 退出/代理失败/播放失败等关键事件，
 * 默认保留最近 600 条，内存占用有界；通过 /api/logs 读取与清除。
 */

const MAX_ENTRIES = 600;
const LEVELS = new Set(['info', 'warn', 'error']);

/** @type {{id:number, ts:number, level:string, tag:string, msg:string}[]} */
const entries = [];
let nextId = 1;
// 内部计数器：即使缓冲被截断，id 也单调递增，前端可增量拉取
let dropped = 0;

/** 把任意消息安全地转成字符串：undefined / 循环引用 / 抛错的 toString 都不能让日志本身崩掉 */
function toText(msg) {
  if (typeof msg === 'string') return msg;
  if (msg == null) return String(msg);
  try {
    const s = JSON.stringify(msg);
    if (typeof s === 'string') return s;
  } catch (_) {
    /* 循环引用等：退回 String() */
  }
  try {
    return String(msg);
  } catch (_) {
    return '[无法序列化的日志消息]';
  }
}

function push(level, tag, msg) {
  const lv = LEVELS.has(level) ? level : 'info';
  const text = toText(msg);
  entries.push({
    id: nextId++,
    ts: Date.now(),
    level: lv,
    tag: String(tag || '').slice(0, 40),
    msg: text.slice(0, 1200),
  });
  if (entries.length > MAX_ENTRIES) {
    entries.shift();
    dropped++;
  }
}

const logger = {
  info: (tag, msg) => push('info', tag, msg),
  warn: (tag, msg) => push('warn', tag, msg),
  error: (tag, msg) => push('error', tag, msg),
  /** 增量拉取：after 为客户端已见最大 id */
  after(afterId = 0) {
    return entries.filter((e) => e.id > afterId);
  },
  snapshot() {
    return entries.slice();
  },
  count() {
    return { total: entries.length, dropped, nextId };
  },
  clear() {
    entries.length = 0;
    dropped = 0;
  },
};

module.exports = logger;

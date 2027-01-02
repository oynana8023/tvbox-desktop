'use strict';

const http = require('http');
const https = require('https');
const dns = require('dns');
const zlib = require('zlib');
const { URL } = require('url');

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

/* ---------------- 网络工具箱：headers / hosts ---------------- */

let netContext = { hosts: {}, headers: [] };

/** 由当前订阅配置注入：headers 按 host 注入请求头，hosts 做 DNS 覆盖 */
function setNetContext(ctx) {
  const src = ctx && typeof ctx === 'object' ? ctx : {};
  netContext = {
    hosts: src.hosts && typeof src.hosts === 'object' ? { ...src.hosts } : {},
    headers: Array.isArray(src.headers) ? src.headers.filter((h) => h && h.host && h.header) : [],
  };
}

function hostMatches(hostname, pattern) {
  if (!hostname || !pattern) return false;
  if (pattern === '*' || pattern === 'all') return true;
  if (pattern.includes('*')) {
    const re = new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
    return re.test(hostname);
  }
  return hostname === pattern || hostname.endsWith('.' + pattern);
}

/** 按配置里的 headers 规则，为目标地址计算需要注入的请求头 */
function headersFor(url) {
  const out = {};
  let hostname;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch (_) {
    return out;
  }
  for (const rule of netContext.headers) {
    if (hostMatches(hostname, String(rule.host || '').toLowerCase())) {
      Object.assign(out, rule.header || {});
    }
  }
  return out;
}

/** 若配置 hosts 覆盖了该主机，返回自定义 lookup；否则返回 null 走系统解析 */
function lookupFor(hostname) {
  const key = String(hostname || '').toLowerCase();
  const target = netContext.hosts[key];
  if (!target || target === key) return null;
  return (host, options, cb) => {
    if (typeof options === 'function') {
      cb = options;
      options = {};
    }
    const opts = options && typeof options === 'object' ? { ...options } : {};
    const fallback = () => {
      if (opts.all) dns.lookup(host, { ...opts, all: true }, (err, addrs) => cb(err, addrs));
      else dns.lookup(host, opts, (err, address, family) => cb(err, address, family));
    };
    if (opts.all) {
      dns.lookup(target, { ...opts, all: true }, (err, addrs) => (err ? fallback() : cb(null, addrs)));
    } else {
      dns.lookup(target, opts, (err, address, family) => (err ? fallback() : cb(null, address, family)));
    }
  };
}

/**
 * 通用 HTTP 请求：超时、重定向、gzip/br 解压、可忽略证书。
 * 不依赖任何第三方库，方便打包进 Electron 主进程。
 */
function request(url, opts = {}) {
  const {
    method = 'GET',
    headers = {},
    timeout = 10000,
    body = null,
    maxRedirects = 5,
    insecure = true,
  } = opts;

  return new Promise((resolve, reject) => {
    let redirects = 0;
    // 重定向语义：307/308 保留方法体；301/302/303 改为 GET 并丢弃请求体（POST 表单接口常见）
    let curMethod = String(method || 'GET').toUpperCase();
    let curBody = body || null;
    let curHeaders = { ...headers };
    // 结算后到达的错误（源站中途断连等）不能 reject 已 resolve 的 Promise，
    // 必须吞掉，否则会变成 uncaughtException 直接杀掉蜘蛛工作进程（退出码 1）
    let settled = false;
    const settle = {
      resolve: (v) => { if (!settled) { settled = true; resolve(v); } },
      reject: (e) => { if (!settled) { settled = true; reject(e); } },
    };

    const go = (target) => {
      let u;
      try {
        u = new URL(target);
      } catch (e) {
        return settle.reject(new Error('无效地址: ' + target));
      }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        return settle.reject(new Error('不支持的协议: ' + u.protocol));
      }
      const lib = u.protocol === 'https:' ? https : http;
      const lookup = lookupFor(u.hostname);
      const reqOptions = {
        method: curMethod,
        headers: {
          'User-Agent': DEFAULT_UA,
          Accept: '*/*',
          'Accept-Language': 'zh-CN,zh;q=0.9',
          ...headersFor(target),
          ...curHeaders,
        },
        timeout,
        rejectUnauthorized: !insecure,
      };
      if (lookup) reqOptions.lookup = lookup;
      const req = lib.request(u, reqOptions, (res) => {
        // 响应流错误必须在任何分支之前挂监听：包括重定向响应被主动丢弃的分支，
        // 否则上游中途断开会在重定向时变成未处理的 'error' 事件
        res.on('error', (e) => { if (!settled) settle.reject(e); });
        if (
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location &&
          redirects < maxRedirects
        ) {
          redirects++;
          let next;
          try {
            next = new URL(res.headers.location, u).toString();
          } catch (_) {
            res.resume();
            return settle.reject(new Error('无效重定向地址: ' + res.headers.location));
          }
          res.resume();
          const code = res.statusCode;
          if ((code === 301 || code === 302 || code === 303) && curMethod !== 'GET' && curMethod !== 'HEAD') {
            curMethod = 'GET';
            curBody = null;
            // GET 不能再带 Content-Length / Content-Type，否则会把请求体长度当正文导致挂起
            curHeaders = { ...curHeaders };
            for (const k of Object.keys(curHeaders)) {
              if (/^(content-length|content-type)$/i.test(k)) delete curHeaders[k];
            }
          }
          return go(next);
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let buf = Buffer.concat(chunks);
          const enc = String(res.headers['content-encoding'] || '').toLowerCase();
          try {
            if (enc === 'gzip') buf = zlib.gunzipSync(buf);
            else if (enc === 'deflate') buf = zlib.inflateSync(buf);
            else if (enc === 'br') buf = zlib.brotliDecompressSync(buf);
          } catch (_) {
            /* 解压失败则按原样返回 */
          }
          settle.resolve({ status: res.statusCode, headers: res.headers, body: buf });
        });
      });
      req.on('timeout', () => req.destroy(new Error('请求超时')));
      req.on('error', (e) => { if (!settled) settle.reject(e); });
      if (curBody) req.write(curBody);
      req.end();
    };

    go(url);
  });
}

/**
 * 解码响应体：优先按 Content-Type 声明的字符集；没声明时先按严格 UTF-8 解，
 * 解不了再按 GBK 试（不少电视直播 txt 与老采集站仍是 GBK）。
 */
function decodeBody(buf, contentType) {
  const cs = String(contentType || '').match(/charset=["']?([\w-]+)/i);
  if (cs) {
    const name = cs[1].toLowerCase() === 'gb2312' ? 'gbk' : cs[1].toLowerCase();
    try {
      return new TextDecoder(name).decode(buf);
    } catch (_) {
      /* 不认识的字符集，继续走自动判断 */
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (_) {
    try {
      return new TextDecoder('gbk').decode(buf);
    } catch (_) {
      return buf.toString('utf8');
    }
  }
}

async function requestText(url, opts = {}) {
  const res = await request(url, opts);
  return { ...res, text: decodeBody(res.body, res.headers['content-type']) };
}

/* 社区订阅里常见的 GitHub 加速代理前缀（https://gh-proxy.org/https://raw.githubusercontent.com/…）。
 * 代理可用时直接用；代理挂了/被限流时回退到内层原始地址直连，避免整份订阅导入失败。 */
const GH_PROXY_HOSTS = new Set([
  'gh-proxy.org',
  'ghproxy.net',
  'ghproxy.com',
  'mirror.ghproxy.com',
  'gh-proxy.com',
  'gh.ddlc.top',
  'ghfast.top',
  'ghproxy.cc',
  'ghproxy.cn',
  'hub.gitmirror.com',
  'github.moeyy.xyz',
  'gitproxy.click',
  'ghps.cc',
]);

/** 识别「加速代理 + 原始地址」形式，返回被包裹的原始 http(s) 地址；非代理地址返回 '' */
function unwrapProxyUrl(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(https?):\/\/([^/?#]+)\/(https?:\/\/.+)$/i);
  if (!m) return '';
  const host = m[2].toLowerCase().replace(/:\d+$/, '');
  if (!GH_PROXY_HOSTS.has(host)) return '';
  return m[3];
}

module.exports = {
  request,
  requestText,
  decodeBody,
  DEFAULT_UA,
  setNetContext,
  headersFor,
  lookupFor,
  unwrapProxyUrl,
};

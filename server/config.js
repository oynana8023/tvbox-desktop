'use strict';

const crypto = require('crypto');
const live = require('./live');

/* ---------------- 工具 ---------------- */

function normalizeB64(input) {
  let s = String(input || '')
    .trim()
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return s;
}

function tryJson(text) {
  if (typeof text !== 'string') return null;
  const t = text.replace(/^\uFEFF/, '').trim();
  if (!t.startsWith('{') && !t.startsWith('[')) return null;
  try {
    return JSON.parse(t);
  } catch (_) {
    return null;
  }
}

/**
 * 宽松 JSON：去掉 // 与 /* *\/ 注释、尾随逗号、字符串里的裸换行/制表符。
 * 公开的 TVBox 配置里有不少是带注释的，标准 JSON.parse 会直接失败。
 */
function stripJsonNoise(src) {
  const s = String(src || '').replace(/^\uFEFF/, '');
  let out = '';
  let i = 0;
  let inStr = false;
  let lineStart = true;
  while (i < s.length) {
    const c = s[i];
    const n = s[i + 1];
    if (inStr) {
      if (c === '\\') {
        // JS 风格的 \' 转义（Gson 宽松解析允许，严格 JSON 不允许）还原成 '
        if (n === "'") {
          out += "'";
          i += 2;
          continue;
        }
        out += c + (s[i + 1] ?? '');
        i += 2;
        continue;
      }
      if (c === '"') {
        inStr = false;
        out += c;
        i++;
        continue;
      }
      if (c === '\n') {
        out += '\\n';
        lineStart = true;
        i++;
        continue;
      }
      if (c === '\r') {
        i++;
        continue;
      }
      if (c === '\t') {
        out += '\\t';
        i++;
        continue;
      }
      if (c < ' ') {
        i++;
        continue;
      }
      out += c;
      i++;
      continue;
    }
    if (c === '"') {
      inStr = true;
      lineStart = false;
      out += c;
      i++;
      continue;
    }
    // 行内 URL 的 // 不能当注释：只在行首、前置空白或紧跟 , / { 时识别 // 注释
    if (c === '/' && n === '/') {
      const prev = out.trimEnd().slice(-1);
      if (lineStart || !prev || prev === ',' || prev === '{') {
        while (i < s.length && s[i] !== '\n') i++;
        continue;
      }
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    // 公开配置常用 # 作为整行注释（含 #### 分隔与 # type1 ...）
    if (c === '#' && lineStart) {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (c === '\n') {
      lineStart = true;
      out += c;
      i++;
      continue;
    }
    if (!/\s/.test(c)) lineStart = false;
    const prevChar = out.trimEnd().slice(-1);
    // 公开配置里偶有 JS 对象字面量写法：冒号后是未加引号的字符串值（如 "key":爱迪V2），补引号
    if (prevChar === ':' && !/[\s"'{[\]},0-9]/.test(c)) {
      let j = i;
      while (j < s.length && !/[,}\]\n\r]/.test(s[j])) j++;
      const raw = s.slice(i, j).trim();
      if (raw && !/^(true|false|null|-?\d+(\.\d+)?([eE][+-]?\d+)?)$/.test(raw)) {
        out += '"' + raw.replace(/"/g, '\\"') + '"';
        i = j;
        continue;
      }
    }
    // 公开配置里偶有 JS 对象字面量写法（如 ext:{...}），给未加引号的键名补引号
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9_$-]/.test(s[j])) j++;
      const ident = s.slice(i, j);
      let k = j;
      while (k < s.length && /\s/.test(s[k])) k++;
      const bareKey = s[k] === ':' ? 0 : (s[k] === '"' && s[k + 1] === ':' ? 1 : -1);
      if (bareKey >= 0 && /[,{]/.test(prevChar) && !['true', 'false', 'null'].includes(ident)) {
        out += '"' + ident + '"';
        i = j + bareKey;
        continue;
      }
    }
    out += c;
    i++;
  }
  out = dropTrailingCommas(out);
  // eslint-disable-next-line no-control-regex -- 故意清洗控制字符（公开配置里常见的脏字节）
  out = out.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  return out;
}

/** 仅在字符串字面量之外移除尾随逗号（字符串内容里的 `,}` `,]` 是合法数据，不能动） */
function dropTrailingCommas(text) {
  let out = '';
  let i = 0;
  let inStr = false;
  while (i < text.length) {
    const c = text[i];
    if (inStr) {
      out += c;
      if (c === '\\') {
        out += text[i + 1] ?? '';
        i += 2;
        continue;
      }
      if (c === '"') inStr = false;
      i++;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
      i++;
      continue;
    }
    if (c === ',') {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === '}' || text[j] === ']') {
        i++;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

/** 只去掉注释、不动字符串内容，方便先定位 JSON 主体起点 */
function stripComments(src) {
  const s = String(src || '').replace(/^\uFEFF/, '');
  let out = '';
  let i = 0;
  let inStr = false;
  let lineStart = true;
  while (i < s.length) {
    const c = s[i];
    const n = s[i + 1];
    if (inStr) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i += 2;
        continue;
      }
      if (c === '"') inStr = false;
      i++;
      continue;
    }
    if (c === '"') {
      inStr = true;
      lineStart = false;
      out += c;
      i++;
      continue;
    }
    // 行内 URL 的 // 不能当注释：只在行首、前置空白或紧跟 , / { 时识别 // 注释
    if (c === '/' && n === '/') {
      const prev = out.trimEnd().slice(-1);
      if (lineStart || !prev || prev === ',' || prev === '{') {
        while (i < s.length && s[i] !== '\n') i++;
        continue;
      }
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === '#' && lineStart) {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (c === '\n') {
      lineStart = true;
      out += c;
      i++;
      continue;
    }
    if (!/\s/.test(c)) lineStart = false;
    out += c;
    i++;
  }
  return out;
}

/** 把字符串字面量内部的裸控制字符（裸换行等，Gson 容忍、JSON.parse 不容忍）转义成合法形式 */
function escapeRawControls(text) {
  let out = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const code = c.charCodeAt(0);
    if (!inStr) {
      out += c;
      if (c === '"') inStr = true;
      continue;
    }
    if (esc) { out += c; esc = false; continue; }
    if (c === '\\') { out += c; esc = true; continue; }
    if (c === '"') { out += c; inStr = false; continue; }
    if (code < 0x20) {
      out += code === 0x0a ? '\\n' : code === 0x0d ? '\\r' : code === 0x09 ? '\\t' : '\\u' + code.toString(16).padStart(4, '0');
      continue;
    }
    out += c;
  }
  return out;
}

/**
 * Gson lenient 的裸值容忍：数组元素或对象值缺失左引号时补上（如 `,"日韩剧","欧美剧"`）。
 * 只在裸字符后面不远处就有右引号（早于下一个分隔符）时补，避免误伤缺引号的键名等场景。
 */
function fixBareValues(text) {
  const SEP = /[,:}\]\n\r]/;
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      // 字符串原样拷贝（含转义）
      out += c;
      i++;
      while (i < n) {
        const d = text[i];
        out += d;
        i++;
        if (d === '\\') { out += text[i] ?? ''; i++; continue; }
        if (d === '"') break;
      }
      continue;
    }
    if (c === ',' || c === '[' || c === ':') {
      out += c;
      i++;
      while (i < n && (text[i] === ' ' || text[i] === '\t')) { out += text[i]; i++; }
      const nx = text[i];
      if (nx && !/["{[\-0-9tfn]/.test(nx) && nx !== ' ') {
        // 裸值：下一个右引号必须早于下一个分隔符，才能确认只是缺左引号
        const q = text.indexOf('"', i);
        const sep = text.slice(i).search(SEP);
        if (q > 0 && sep >= 0 && q - i < sep) {
          out += '"';
          // 裸值连同右引号整体按字符串消费，保持引号配对不错位
          while (i < n) {
            const d = text[i];
            out += d;
            i++;
            if (d === '"') break;
          }
        }
      }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

function lenientJson(text) {
  if (typeof text !== 'string') return null;
  // 先去注释，避免注释里的 [所有内容…] 或 { 干扰主体起点
  const t = stripComments(text).trim();
  if (!t) return null;
  let start = 0;
  if (!t.startsWith('{') && !t.startsWith('[')) {
    const a = t.indexOf('{');
    const b = t.indexOf('[');
    if (a < 0 && b < 0) return null;
    start = a < 0 ? b : b < 0 ? a : Math.min(a, b);
  }
  const body = stripJsonNoise(t.slice(start));
  try {
    return JSON.parse(body);
  } catch (_) {
    try {
      return JSON.parse(fixBareValues(body));
    } catch (_b) {
      try {
        return JSON.parse(escapeRawControls(body));
      } catch (_) {
        try {
          return JSON.parse(escapeRawControls(fixBareValues(body)));
        } catch (_c) {
          // 安卓 Gson 宽松模式：忽略 JSON 主体之后的尾随垃圾字符
          const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
          if (end > 0) {
            try {
              return JSON.parse(escapeRawControls(body.slice(0, end + 1)));
            } catch (_2) {
              return null;
            }
          }
          return null;
        }
      }
    }
  }
}

function keyCandidates(secret) {
  const raw = Buffer.from(String(secret), 'utf8');
  const zero = Buffer.alloc(16);
  raw.copy(zero, 0, 0, Math.min(raw.length, 16));
  const repeat = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) repeat[i] = raw[i % raw.length];
  const md5 = crypto.createHash('md5').update(raw).digest();
  const sha = crypto.createHash('sha256').update(raw).digest().subarray(0, 16);
  return [zero, repeat, md5, sha];
}

function aesDecrypt(cipher, keyBuf, mode, ivBuf) {
  const alg = mode === 'ecb' ? 'aes-128-ecb' : 'aes-128-cbc';
  const decipher = crypto.createDecipheriv(alg, keyBuf, mode === 'ecb' ? null : ivBuf || keyBuf);
  decipher.setAutoPadding(true);
  return Buffer.concat([decipher.update(cipher), decipher.final()]).toString('utf8');
}

/** 对密文依次尝试常见密钥/模式，返回第一个能解析成 JSON 的结果 */
function decryptByAes(cipher) {
  for (const key of keyCandidates('2423')) {
    for (const mode of ['ecb', 'cbc']) {
      try {
        const text = aesDecrypt(cipher, key, mode);
        const obj = tryJson(text) || lenientJson(text);
        if (obj) return obj;
      } catch (_) {
        /* 继续尝试 */
      }
    }
  }
  return null;
}

/* ---------------- 主解析 ---------------- */

/** 影视仓生态的右补齐：补字符 "0"（0x30），超长截断到 16 位 */
function padChar0(s) {
  s = String(s).slice(0, 16);
  while (s.length < 16) s += '0';
  return s;
}

/** 尝试解析一层解码后的文本：明文 JSON / 再套一层图片伪装 / 再套一层 2423 加密 */
function parseInner(text, depth) {
  if (!text || depth > 3) return null;
  const obj = tryJson(text) || lenientJson(text);
  if (obj) return obj;
  return decodeImageWrap(text, depth) || decodeHexAes(text, depth);
}

/**
 * 图片伪装格式：JPEG/BMP 等图片后追加 `[A-Za-z0-9]{8}**` 标记，标记之后是
 * base64 编码的配置（安卓端 ApiConfig.FindResult() 的 FindResult 分支）。
 */
function decodeImageWrap(source, depth) {
  const m = String(source).match(/[A-Za-z0-9]{8}\*\*/);
  if (!m) return null;
  const tail = source.slice(m.index + m[0].length).replace(/\s+/g, '');
  if (!tail) return null;
  try {
    const buf = Buffer.from(tail, 'base64');
    return parseInner(buf.toString('utf8'), (depth || 0) + 1);
  } catch (_) {
    return null;
  }
}

/**
 * `2423` 开头的纯 hex AES-128-CBC 自解密格式（安卓端 AES.CBC() 分支）：
 * 整体 hex 解码后，`$#` 与 `#$` 之间是 key、末尾 13 字符是 iv，均右补 "0" 到 16 位；
 * 密文取 hex 文本中 `2324`（`#$` 的 hex）之后到倒数第 26 字符。
 */
function decodeHexAes(source, depth) {
  const hex = String(source).replace(/\s+/g, '');
  if (!/^2423[0-9a-fA-F]+$/.test(hex) || hex.length < 100 || hex.length % 2 !== 0) return null;
  const sep = hex.indexOf('2324');
  if (sep <= 4) return null;
  const S = Buffer.from(hex, 'hex').toString('latin1').toLowerCase();
  const a = S.indexOf('$#');
  const b = S.indexOf('#$');
  if (a < 0 || b <= a) return null;
  const keyStr = S.substring(a + 2, b);
  const ivStr = S.slice(-13);
  if (!keyStr || !ivStr) return null;
  const ctHex = hex.slice(sep + 4, hex.length - 26);
  if (!ctHex.length || ctHex.length % 2 !== 0) return null;
  const ct = Buffer.from(ctHex, 'hex');
  const raw = Buffer.from(keyStr, 'latin1');
  const zero = Buffer.alloc(16);
  raw.copy(zero, 0, 0, Math.min(raw.length, 16));
  const keys = [padChar0(keyStr), zero];
  const ivs = [padChar0(ivStr), (() => {
    const z = Buffer.alloc(16);
    Buffer.from(ivStr, 'latin1').copy(z, 0, 0, Math.min(ivStr.length, 16));
    return z;
  })()];
  for (const key of keys) {
    for (const iv of ivs) {
      try {
        const text = aesDecrypt(ct, key, 'cbc', iv);
        const obj = parseInner(text, (depth || 0) + 1);
        if (obj) return obj;
      } catch (_) {
        /* 继续尝试 */
      }
    }
  }
  return null;
}

/** 按响应体智能解码：UTF-8 严格解不动（二进制图片等）时回退 latin1 */
function decodeBest(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (_) {
    return buf.toString('latin1');
  }
}

/**
 * 外部密钥格式：订阅地址写成 `地址;pk;密钥`，响应是 hex 密文，
 * 密钥右补字符 "0" 到 16 位，AES-128-ECB/PKCS7Padding（安卓端 AES.ECB() 分支）。
 */
function decodeExternalKeyAes(source, secret, depth) {
  if (!secret) return null;
  const hex = String(source).replace(/\s+/g, '');
  let cipher = null;
  if (/^[0-9a-fA-F]+$/.test(hex) && hex.length >= 32 && hex.length % 2 === 0) {
    cipher = Buffer.from(hex, 'hex');
  } else if (/^[A-Za-z0-9+/=]+$/.test(hex) && hex.length >= 24) {
    cipher = Buffer.from(normalizeB64(hex), 'base64');
  }
  if (!cipher) return null;
  const zero = Buffer.from(padChar0(secret), 'latin1');
  const keys = [zero, ...keyCandidates(secret)];
  for (const key of keys) {
    for (const mode of ['ecb', 'cbc']) {
      try {
        const text = aesDecrypt(cipher, key, mode);
        const obj = parseInner(text, (depth || 0) + 1);
        if (obj) return obj;
      } catch (_) {
        /* 继续尝试 */
      }
    }
  }
  return null;
}

/**
 * TVBox 配置文本 → JSON 对象
 * 支持：明文 JSON（允许注释/尾随逗号）、Base64、2423 前缀 + AES(ECB/CBC)、
 * 2423 纯 hex AES-CBC 自解密、图片伪装（`8字符**` 标记 + base64）、Base64 包裹的 AES 密文。
 * raw 也可直接传响应体 Buffer（图片伪装格式必须按二进制处理）。
 * opts.key 为订阅地址 `;pk;密钥` 携带的外部密钥（AES-128-ECB）。
 */
/** 识别 m3u / m3u8 / 纯文本直播列表（TVBox 的 lives 支持直接指向此类订阅） */
function isLiveListText(raw) {
  if (Buffer.isBuffer(raw)) {
    // 二进制图片伪装格式不能误判为文本
    if (raw.includes(0)) return false;
  }
  const s = String(raw || '').replace(/^\uFEFF/, '').trim();
  // JSON 配置的 rules 里常带 #EXTINF 去广告正则与 https 地址；必须以结构起始字符先排除，
  // 否则会被下面的 #EXTINF 规则误判成直播列表（社区客户端真实踩过的坑）
  if (/^[{[]/.test(s) && /^[{[]/.test(stripComments(s).trim())) return false;
  if (/^#EXTM3U\b/i.test(s)) return true;
  if (/^#EXTINF\b/im.test(s) && /^https?:\/\//im.test(s)) return true;
  const lines = s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (lines.length >= 2 && !/^[{[]/.test(s)) {
    // 只认「频道名,地址」形态；纯裸 URL 列表是影视仓多仓 TXT，不是直播列表
    const withUrl = lines.filter((l) => /^[^#].*,\s*https?:\/\/\S+/i.test(l)).length;
    if (withUrl >= 2) return true;
  }
  return false;
}

/** 纯 URL 行文本（影视仓多仓 TXT：每行一个单仓配置地址） */
function isUrlDepotText(raw) {
  const s = String(raw || '').replace(/^\uFEFF/, '').trim();
  if (!s || /^[{[]/.test(s)) return false;
  const lines = s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (lines.length < 2) return false;
  if (lines.some((l) => /^#/.test(l) || /[,\s]/.test(l))) return false;
  return lines.every((l) => /^https?:\/\/\S+$/i.test(l));
}

/** 把 m3u / 纯文本直播列表解析为配置对象（内联粘贴 / 直接导入 .m3u 场景） */
function parseLiveListText(raw, name) {
  const groups = live.parseLiveText(String(raw || ''));
  const channels = [];
  for (const g of groups) {
    for (const c of g.channels || []) {
      if (/^https?:\/\//i.test(c.url || '')) channels.push({ name: c.name, url: c.url });
    }
  }
  if (!channels.length) throw new Error('直播列表里没有解析到频道');
  // 所有频道收进同一个 Native 格式直播源，而不是每个频道单独当一个直播源
  return {
    name: name || '直播列表',
    sites: [],
    lives: [{ name: name || '直播列表', url: '', channels: channels.slice(0, 5000) }],
  };
}

function parseConfigText(raw, opts) {
  let source;
  if (Buffer.isBuffer(raw)) source = decodeBest(raw);
  else source = String(raw || '');
  source = source.replace(/^\uFEFF/, '').trim();
  if (!source) throw new Error('配置内容为空');

  // 0. m3u / m3u8 / 纯文本直播订阅
  if (isUrlDepotText(source)) {
    const urls = source.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    return { urls: urls.map((u, i) => ({ name: `线路 ${i + 1}`, url: u })) };
  }
  if (isLiveListText(source)) return parseLiveListText(source, opts && opts.name);

  // 1. 明文（先严格，再宽松）
  const direct = tryJson(source) || lenientJson(source);
  if (direct) return direct;

  // 2. 订阅地址 ;pk;密钥 指定的 AES-ECB 外部密钥密文
  const fromKey = decodeExternalKeyAes(source, opts && opts.key, 0);
  if (fromKey) return fromKey;

  // 3. 图片伪装格式（先于 base64：JPEG/BMP + `8字符**` + base64）
  const fromImage = decodeImageWrap(source, 0);
  if (fromImage) return fromImage;

  // 3. 2423 纯 hex AES-CBC 自解密
  const fromHex = decodeHexAes(source, 0);
  if (fromHex) return fromHex;

  // 2. base64（可能解出明文 JSON，也可能是 AES 密文）
  const b64 = normalizeB64(source);
  if (/^[A-Za-z0-9+/=]+$/.test(b64)) {
    const buf = Buffer.from(b64, 'base64');
    const asText = buf.toString('utf8');
    if (isLiveListText(asText)) return parseLiveListText(asText, opts && opts.name);
    const fromB64 = tryJson(asText) || lenientJson(asText);
    if (fromB64) return fromB64;

    // 3. base64 里包 AES 密文
    const dec = decryptByAes(buf);
    if (dec) return dec;

    // 4. 先 URL 解码再试一次（部分配置多包了一层 encodeURIComponent）
    try {
      const urldecoded = decodeURIComponent(asText);
      const j = tryJson(urldecoded) || lenientJson(urldecoded);
      if (j) return j;
      const b2 = Buffer.from(normalizeB64(urldecoded), 'base64');
      const dec2 = decryptByAes(b2);
      if (dec2) return dec2;
    } catch (_) {}
  }

  // 5. "2423" 前缀 + base64 密文  (TVBox 常见格式)
  if (source.startsWith('2423')) {
    try {
      const buf = Buffer.from(normalizeB64(source.slice(4)), 'base64');
      const dec = decryptByAes(buf);
      if (dec) return dec;
      const plain = tryJson(buf.toString('utf8')) || lenientJson(buf.toString('utf8'));
      if (plain) return plain;
    } catch (_) {}
  }

  // 6. 以 "2423" 结尾或包含前缀标记
  const idx = source.indexOf('2423');
  if (idx > 0 && idx <= 4) {
    try {
      const buf = Buffer.from(normalizeB64(source.slice(idx + 4)), 'base64');
      const dec = decryptByAes(buf);
      if (dec) return dec;
    } catch (_) {}
  }

  throw new Error('无法解析配置：既不是明文 JSON，也不是可识别的 Base64 / AES 加密格式');
}

/* ---------------- 配置归一化 ---------------- */

function detectSiteKind(site) {
  const type = Number(site.type);
  const api = String(site.api || '').trim();
  const isSpiderApi = /^csp_/i.test(api) || /\.(js|py|jar|dex)(?:\?|;|$)/i.test(api);
  if (type === 3 || (site.type === undefined && isSpiderApi)) {
    if (/^csp_/i.test(api)) return 'csp';
    if (/\.py(?:\?|$)/i.test(api)) return 'spider-py';
    if (/\.(jar|dex)(?:\?|;|$)/i.test(api)) return 'spider-jar';
    if (/\.js(?:\?|$)/i.test(api)) return 'spider-js';
    return 'spider';
  }
  if (type === 4) return 'cms-json-remote';
  if (type === 0) return 'cms-xml';
  if (type === 1) return 'cms-json';
  // 一些配置省略 type，按 api 推断
  if (isSpiderApi) return /^csp_/i.test(api) ? 'csp' : /\.py(?:\?|$)/i.test(api) ? 'spider-py' : /\.(jar|dex)(?:\?|;|$)/i.test(api) ? 'spider-jar' : 'spider-js';
  if (/\.(php|json|xml)/i.test(api)) return 'cms-json';
  return 'unknown';
}

// 桌面端 v0.8 起内置蜘蛛运行时（JS 沙箱 + Java JAR 桥接 + Python 桥接）
const SUPPORTED_KINDS = new Set(['cms-json', 'cms-json-remote', 'cms-xml', 'csp', 'spider-js', 'spider-py', 'spider-jar', 'spider']);

function strArray(v) {
  if (v == null) return [];
  const arr = Array.isArray(v) ? v : [v];
  return arr.filter((x) => typeof x === 'string' || typeof x === 'number').map((x) => String(x).trim()).filter(Boolean);
}

function cleanHeaderObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = String(k).trim();
    if (!key || /[\r\n:]/.test(key)) continue;
    if (v == null) continue;
    const val = String(v).replace(/[\r\n]+/g, ' ').trim();
    if (val) out[key] = val;
  }
  return out;
}

function normalizeHeaderHost(host) {
  let h = String(host || '').trim().toLowerCase();
  h = h.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
  return h;
}

/** TVBox Native 直播 URL 用 `$` 后缀携带源名（如 http://xxx$源A），播放地址只取 `$` 之前 */
function stripSourceName(u) {
  const s = String(u || '').trim();
  const i = s.indexOf('$');
  return i > 0 ? s.slice(0, i).trim() : s;
}

/**
 * 直播源归一化：同时兼容 FongMi 新格式（{name, url, type, ua, epg}）与
 * Native 老格式（数组每项即一个分组：{group, channels:[{name, urls:['http://x$源A', ...]}]}）。
 * 此前只保留 name/url，Native 格式的 channels 全部丢失，导致这类配置的直播页为空。
 */
function normalizeLiveItem(l, i, configUrl = '') {
  const item = {
    name: String(l.name || l.group || `直播 ${i + 1}`),
    url: String(l.url || '').trim(),
    ua: String(l.ua || ''),
    type: l.type !== undefined && l.type !== null && l.type !== '' ? Number(l.type) : null,
  };
  // TVBox 常见的 proxy://do=live&type=txt&ext=<Base64> redirect 包装：
  // 在导入阶段直接还原为真实列表地址，避免直播页变成一条无法点播的伪频道
  if (/^proxy:\/\//i.test(item.url)) {
    const resolved = live.resolveProxyLive(item.url, configUrl);
    if (resolved) item.url = resolved;
  }
  // 直播源级 EPG（XMLTV 地址，可逗号分隔多个）与台标模板
  const epg = String(l.epg || '').trim();
  if (epg) item.epg = epg;
  if (l.logo) item.logo = String(l.logo);
  if (Array.isArray(l.channels)) {
    const channels = [];
    for (const ch of l.channels) {
      if (!ch || typeof ch !== 'object') continue;
      const cname = String(ch.name || '').trim() || '未命名频道';
      const rawUrls = Array.isArray(ch.urls) ? ch.urls : ch.url ? [ch.url] : [];
      const urls = rawUrls
        .map((u) => String(u || '').trim())
        .filter((u) => /^https?:\/\//i.test(u) || /^proxy:\/\//i.test(u))
        .map(stripSourceName);
      if (!urls.length) continue;
      // 单频道 redirect 包装（{"group":"redirect","channels":[{"name":"x","urls":["proxy://do=live&..."]}]}）
      // 实为整份直播列表的指针，提升为直播源地址并在后续展开真实频道
      if (/^proxy:\/\/do=live/i.test(urls[0]) && !item.url) {
        const resolved = live.resolveProxyLive(urls[0], configUrl);
        if (resolved) item.url = resolved;
        continue;
      }
      const out = { name: cname, url: urls[0], urls };
      const tvgId = String(ch.tvgId || ch.tvg_id || '').trim();
      const tvgName = String(ch.tvgName || ch.tvg_name || '').trim();
      const logo = String(ch.logo || '').trim();
      if (tvgId) out.tvgId = tvgId;
      if (tvgName) out.tvgName = tvgName;
      if (logo) out.logo = logo;
      channels.push(out);
    }
    if (channels.length) item.channels = channels;
  }
  return item;
}

function normalizeSite(site, index, configUrl = '') {
  const kind = detectSiteKind(site);
  const header = cleanHeaderObject(site.header || site.headers);
  const ua = String(site.ua || header['User-Agent'] || header['user-agent'] || '');
  const referer = String(site.referer || header.Referer || header.referer || '');
  const timeout = Number(site.timeout);
  return {
    key: String(site.key ?? site.id ?? `site_${index}`),
    name: String(site.name || site.key || `站点 ${index + 1}`),
    api: String(site.api || ''),
    ext: typeof site.ext === 'string' ? site.ext : site.ext ? JSON.stringify(site.ext) : '',
    jar: String(site.jar || '').trim(),
    configUrl: String(configUrl || ''),
    kind,
    supported: SUPPORTED_KINDS.has(kind),
    searchable: site.searchable !== 0,
    hide: site.hide === 1,
    ua,
    referer,
    header,
    playUrl: String(site.playUrl || ''),
    timeout: Number.isFinite(timeout) && timeout > 0 ? Math.min(60, timeout) : 0,
  };
}

function normalizeConfig(json, meta = {}) {
  if (!json || typeof json !== 'object') throw new Error('配置格式错误');
  // 部分公开配置直接给站点数组，没有 sites 外壳
  if (Array.isArray(json)) json = { sites: json };

  // 多仓（Depot）：顶层是 urls 数组，每一项是一个独立配置；
  // 另一种等价写法是 storeHouse 数组（sourceName / sourceUrl），同样按多仓处理
  if (
    (Array.isArray(json.urls) || Array.isArray(json.storeHouse)) &&
    !(Array.isArray(json.sites) && json.sites.length)
  ) {
    const rawList = Array.isArray(json.urls) && json.urls.length ? json.urls : json.storeHouse;
    const depots = rawList
      .filter((x) => x && typeof x === 'object' && (x.url || x.api || x.sourceUrl))
      .map((x, i) => ({
        name: String(x.name || x.sourceName || `配置 ${i + 1}`),
        url: String(x.url || x.api || x.sourceUrl || '').trim(),
      }))
      .filter((x) => x.url);
    if (depots.length) return { kind: 'depot', depots };
  }

  const configUrl = String(meta.configUrl || meta.url || '');
  const sitesRaw = Array.isArray(json.sites) ? json.sites : [];
  const usedKeys = new Set();
  const sites = sitesRaw
    .filter((s) => s && typeof s === 'object' && (s.key || s.api))
    .map((s, i) => normalizeSite(s, i, configUrl))
    .map((site) => {
      // 公开配置里偶有重复 key：后面那个会永远取不到，这里给重复项追加序号（不改首个）
      if (!usedKeys.has(site.key)) {
        usedKeys.add(site.key);
        return site;
      }
      let n = 2;
      let key = `${site.key}_${n}`;
      while (usedKeys.has(key)) { n += 1; key = `${site.key}_${n}`; }
      usedKeys.add(key);
      return { ...site, key };
    });

  const livesRaw = Array.isArray(json.lives) ? json.lives : Array.isArray(json.live) ? json.live : [];
  const lives = livesRaw
    .map((l, i) => (typeof l === 'string' ? { name: `直播 ${i + 1}`, url: l.trim() } : l && typeof l === 'object' ? l : null))
    .filter(Boolean)
    .map((l, i) => normalizeLiveItem(l, i, meta.url));

  // 广告域名：ads 与部分配置里的 parseAds 都参与过滤
  const ads = Array.from(new Set([...strArray(json.ads), ...strArray(json.parseAds)]));

  // 播放列表过滤规则（正则）
  const rules = (Array.isArray(json.rules) ? json.rules : [])
    .filter((r) => r && typeof r === 'object')
    .map((r, i) => ({
      name: String(r.name || `规则 ${i + 1}`),
      hosts: strArray(r.hosts).map((x) => x.toLowerCase()),
      regex: strArray(r.regex),
    }))
    .filter((r) => r.hosts.length && r.regex.length);

  // 请求头注入规则
  const headers = (Array.isArray(json.headers) ? json.headers : [])
    .filter((h) => h && typeof h === 'object' && h.host && h.header)
    .map((h) => ({ host: normalizeHeaderHost(h.host), header: cleanHeaderObject(h.header) }))
    .filter((h) => h.host && Object.keys(h.header).length);

  // hosts：原主机=目标主机或 IP
  const hosts = {};
  for (const item of strArray(json.hosts)) {
    const i = item.indexOf('=');
    if (i <= 0) continue;
    const from = normalizeHeaderHost(item.slice(0, i));
    const to = normalizeHeaderHost(item.slice(i + 1));
    if (from && to) hosts[from] = to;
  }

  // 解析器：桌面端只使用 type 1（JSON API）
  const parses = (Array.isArray(json.parses) ? json.parses : [])
    .filter((p) => p && typeof p === 'object' && p.url)
    .map((p, i) => ({
      name: String(p.name || `解析 ${i + 1}`),
      type: Number(p.type ?? 0),
      url: String(p.url || ''),
      ext: p.ext && typeof p.ext === 'object' ? p.ext : {},
    }));

  return {
    name: meta.name || String(json.name || '未命名配置'),
    configUrl,
    // 保留 ;md5; / ;sha256; 校验声明，由 java-bridge 在下载时解析并校验完整性
    spider: String(json.spider || '').trim(),
    sites,
    lives,
    parses,
    rules,
    ads,
    headers,
    hosts,
    network: {
      ads: ads.length,
      rules: rules.length,
      headers: headers.length,
      hosts: Object.keys(hosts).length,
      parses: parses.length,
    },
    counts: {
      sites: sites.length,
      supported: sites.filter((s) => s.supported).length,
      spider: sites.filter((s) => s.kind === 'csp' || s.kind.startsWith('spider')).length,
    },
  };
}

module.exports = { parseConfigText, normalizeConfig, isLiveListText, isUrlDepotText };

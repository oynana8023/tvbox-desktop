'use strict';

/**
 * TVBox / CatVod spider.jar 桌面端桥接
 * 自动完成：下载 jar → 识别 Android dex → dex2jar 转换 → 通过 Android 兼容 stub 在 JVM 反射调用。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');
const { requestText } = require('../http');

// Electron asar 内 ESM 与外部 java 进程无法读取虚拟路径，统一映射到 asar.unpacked
const RUNTIME_DIR = __dirname.replace(/app\.asar([/\\])/, 'app.asar.unpacked$1');
const JAVA_DIR = path.join(RUNTIME_DIR, 'java');
const CLASSES_DIR = path.join(JAVA_DIR, 'classes');
const LIBS_DIR = path.join(JAVA_DIR, 'libs');
const D2J_DIR = path.join(JAVA_DIR, 'dex2jar');
// 与 store.js 的 DATA_DIR 保持同一规则：测试/便携模式可用 TVBOX_DATA_DIR 完全隔离数据目录
const DATA_ROOT = process.env.TVBOX_DATA_DIR || path.join(os.homedir(), '.tvbox-desktop');
const CACHE_DIR = path.join(DATA_ROOT, 'spider-cache');

let javaBin = null;
let javaChecked = false;

function findJava() {
  if (javaChecked) return javaBin;
  javaChecked = true;
  const candidates = [process.env.TVBOX_JAVA, process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', 'java'), 'java'];
  for (const c of candidates) {
    if (!c) continue;
    try {
      execFileSync(c, ['-version'], { stdio: 'ignore', timeout: 4000 });
      javaBin = c;
      return javaBin;
    } catch (_) {}
  }
  // Windows 常见安装位置兜底
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    for (const sub of ['Eclipse Adoptium', 'Java', 'Microsoft', 'BellSoft']) {
      try {
        const root = path.join(pf, sub);
        for (const d of fs.readdirSync(root)) {
          const exe = path.join(root, d, 'bin', 'java.exe');
          if (fs.existsSync(exe)) { javaBin = exe; return javaBin; }
        }
      } catch (_) {}
    }
  }
  return null;
}

const dexJarCache = new Map();
function isDexJar(file) {
  try {
    const st = fs.statSync(file);
    const sig = `${st.size}|${st.mtimeMs}`;
    const hit = dexJarCache.get(file);
    if (hit && hit.sig === sig) return hit.dex;
    const buf = fs.readFileSync(file);
    const dex = (buf.length >= 4 && buf.toString('ascii', 0, 4) === 'dex\n') || buf.includes(Buffer.from('classes.dex'));
    if (dexJarCache.size >= 40) dexJarCache.delete(dexJarCache.keys().next().value);
    dexJarCache.set(file, { sig, dex });
    return dex;
  } catch (_) {
    return false;
  }
}

function d2jJar() {
  const dir = path.join(D2J_DIR, 'dex-tools-v2.4', 'lib');
  if (!fs.existsSync(dir)) return null;
  return fs.readdirSync(dir).filter((f) => f.endsWith('.jar')).map((f) => path.join(dir, f)).join(path.delimiter);
}

/* ---------------- 加固 / native 库识别 ----------------
 * 桌面端 JVM 无法执行 Android 加固壳（360、乐固、梆梆等）与依赖 .so 的代码路径。
 * 这里不尝试执行，只做「识别 + 讲清楚为什么不能播」：已知壳名直接给出明确原因，
 * 普通含 .so 的 JAR 仍尝试运行，失败时在错误里补充原生库提示。 */

const PACKER_MARKERS = [
  { name: '360 加固', re: /(^|\/)(libjiagu[^/]*|libjgdtc[^/]*)\.so$/i, bytes: ['com/stub/StubApp', 'Lcom/stub/StubApp;', 'com/qihoo/util/StubApp'] },
  { name: '腾讯乐固', re: /(^|\/)(libshell[^/]*|libtosprotection[^/]*)\.so$/i, bytes: ['com/tencent/StubShell', 'com.tencent.StubShell'] },
  { name: '阿里加固', re: /(^|\/)(libmobisec[^/]*|libalisec[^/]*)\.so$/i, bytes: ['com/ali/mobisecenhance', 'com.taobao.wireless.security'] },
  { name: '百度加固', re: /(^|\/)(libbaiduprotect[^/]*|libpgs[^/]+)\.so$/i, bytes: ['com/baidu/protect'] },
  { name: '网易易盾', re: /(^|\/)(libnesec[^/]*)\.so$/i, bytes: ['com/netease/nis/wrapper'] },
  { name: '第三方加固壳', re: /(^|\/)(libDexHelper[^/]*|libSecShell[^/]*|libnqshield[^/]*|libkwscmm[^/]*|libprotectClass[^/]*|libapkprotect[^/]*|libddog[^/]*)\.so$/i, bytes: ['com/secneo/apkwrapper', 's/h/e/l/l/S'] },
];

/** 从 zip 的中央目录读出条目名（不依赖第三方解压库，纯按结构解析） */
function readZipEntryNames(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return [];
  let eocd = -1;
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return [];
  const count = buf.readUInt16LE(eocd + 10);
  const offset = buf.readUInt32LE(eocd + 16);
  if (offset === 0xffffffff || count === 0xffff) return []; // ZIP64 罕见，交给魔数/后续提示
  const names = [];
  let p = offset;
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    if (p + 46 + nameLen > buf.length) break;
    names.push(buf.toString('utf8', p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

/** 纯函数版本：按条目名判断是否含加固壳 / Android 原生库（供单测直接使用） */
function classifyJarEntries(names) {
  const list = Array.isArray(names) ? names.map(String) : [];
  const nativeLibs = [];
  let packer = '';
  for (const n of list) {
    const base = (n.split('/').pop() || '').trim();
    if (!/\.so$/i.test(base)) continue;
    let isPackerLib = false;
    for (const p of PACKER_MARKERS) {
      if (p.re.test(n)) {
        packer = packer || p.name;
        isPackerLib = true;
        break;
      }
    }
    if ((isPackerLib || /^lib\/[^/]+\/[^/]+\.so$/i.test(n)) && !nativeLibs.includes(base)) nativeLibs.push(base);
  }
  return { entries: list.length, nativeLibs: nativeLibs.slice(0, 8), packer };
}

function inspectJarBuffer(buf) {
  const meta = classifyJarEntries(readZipEntryNames(buf));
  if (!meta.packer && Buffer.isBuffer(buf)) {
    // 加固壳的 stub 类名藏在 classes.dex 的字符串表里，按 ascii 字节找标记
    const latin = buf.toString('latin1');
    for (const p of PACKER_MARKERS) {
      if (p.bytes.some((b) => latin.includes(b))) {
        meta.packer = p.name;
        break;
      }
    }
  }
  return meta;
}

const jarInspectCache = new Map();
const jarMetaByPath = new Map();
function inspectJarFile(file) {
  try {
    const st = fs.statSync(file);
    const sig = `${st.size}|${st.mtimeMs}`;
    const hit = jarInspectCache.get(file);
    if (hit && hit.sig === sig) return hit.meta;
    const meta = inspectJarBuffer(fs.readFileSync(file));
    if (jarInspectCache.size >= 30) jarInspectCache.delete(jarInspectCache.keys().next().value);
    jarInspectCache.set(file, { sig, meta });
    return meta;
  } catch (_) {
    return { entries: 0, nativeLibs: [], packer: '' };
  }
}

function jarNativeHint(file) {
  const meta = jarMetaByPath.get(file) || inspectJarFile(file);
  if (!meta || !meta.nativeLibs.length) return '';
  return `（该 JAR 含 Android 原生库：${meta.nativeLibs.slice(0, 2).join('、')}，可能依赖 Android 运行时，桌面 JVM 无法加载）`;
}

function ensureDirs() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}

/** 拆分 spider/jar 地址中的校验声明：`url;md5;xxxx` 或 `url;sha256;xxxx`（TVBox 生态写法） */
function splitJarSpec(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(.*?);(md5|sha256);([0-9a-fA-F]+)\s*$/i);
  if (!m) return { url: s, algo: '', hash: '' };
  return { url: m[1].trim(), algo: m[2].toLowerCase(), hash: m[3].toLowerCase() };
}

function fileDigest(file, algo) {
  const h = crypto.createHash(algo);
  h.update(fs.readFileSync(file));
  return h.digest('hex');
}

/** 按声明校验本地 jar（无声明时直接通过） */
function verifyFile(file, spec) {
  if (!spec || !spec.hash || !spec.algo) return true;
  try {
    return fileDigest(file, spec.algo) === spec.hash;
  } catch (_) {
    return false;
  }
}

/** 取得可运行的 JVM jar 路径（自动下载并转换 dex） */
async function ensureJar(rawUrl) {
  ensureDirs();
  const spec = splitJarSpec(rawUrl);
  const clean = spec.url;
  if (!clean) throw new Error('未配置 spider.jar');
  const hash = crypto.createHash('sha1').update(clean).digest('hex').slice(0, 16);
  const cachePath = path.join(CACHE_DIR, `jar-${hash}.jar`);
  const jvmPath = path.join(CACHE_DIR, `jar-${hash}-jvm.jar`);

  let srcPath = null;
  if (/^https?:\/\//i.test(clean)) {
    let needFetch = !fs.existsSync(cachePath) || fs.statSync(cachePath).size < 100;
    // 配置带校验值时：本地缓存与声明不符也要重下（源站更新或缓存损坏）
    if (!needFetch && spec.hash && !verifyFile(cachePath, spec)) needFetch = true;
    if (needFetch) {
      const r = await requestText(clean, { timeout: 25000 });
      if (r.status >= 400 || !r.body || r.body.length < 100) throw new Error(`下载 spider.jar 失败 (HTTP ${r.status})`);
      const tmpPath = cachePath + '.download';
      fs.writeFileSync(tmpPath, r.body);
      if (spec.hash && !verifyFile(tmpPath, spec)) {
        try { fs.unlinkSync(tmpPath); } catch (_) {}
        throw new Error(
          `spider.jar 校验失败（${spec.algo} 声明值 ${spec.hash.slice(0, 12)}… 与下载内容不符），` +
          '源站文件可能已更新或下载被拦截；请刷新订阅或稍后重试'
        );
      }
      fs.renameSync(tmpPath, cachePath);
      // jar 内容变化后旧的字节码转换结果必须作废
      try { if (fs.existsSync(jvmPath)) fs.unlinkSync(jvmPath); } catch (_) {}
    }
    srcPath = cachePath;
  } else if (clean.startsWith('file://')) {
    srcPath = decodeURIComponent(clean.slice(7));
  } else if (fs.existsSync(clean)) {
    srcPath = clean;
  } else {
    throw new Error('spider.jar 路径无效: ' + clean);
  }

  // 加固包识别：已知加固壳的 JAR 在桌面 JVM 无法运行，提前给出明确原因而不是抛出难懂的反射错误
  const srcMeta = inspectJarFile(srcPath);
  jarMetaByPath.set(srcPath, srcMeta);
  if (srcMeta.packer) {
    throw new Error(
      `该蜘蛛 JAR 为加固包（检测到 ${srcMeta.packer}` +
      `${srcMeta.nativeLibs.length ? '，含 ' + srcMeta.nativeLibs.slice(0, 2).join('、') : ''}），依赖 Android 运行时，桌面 JVM 无法加载；` +
      '请换用未加固的 JAR 或更换信源'
    );
  }

  if (!isDexJar(srcPath)) return srcPath; // 已是标准 JVM jar
  if (fs.existsSync(jvmPath) && fs.statSync(jvmPath).size > 100) {
    jarMetaByPath.set(jvmPath, srcMeta);
    return jvmPath;
  }

  const java = findJava();
  if (!java) throw new Error('该源需要 Java 运行时来加载 spider.jar，请先安装 JRE 8 或更高版本');
  const cp = [JAVA_DIR, LIBS_DIR + '/*', d2jJar()].filter(Boolean).join(path.delimiter);
  if (!d2jJar()) throw new Error('未找到 dex2jar 转换组件');
  const res = spawnSync(java, ['-cp', cp, 'com.googlecode.dex2jar.tools.Dex2jarCmd', '-f', '-o', jvmPath, srcPath], {
    encoding: 'utf8',
    timeout: 60000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (res.status !== 0 || !fs.existsSync(jvmPath)) {
    const hint = srcMeta.nativeLibs.length
      ? `（该 JAR 含 Android 原生库：${srcMeta.nativeLibs.slice(0, 2).join('、')}，转换后也可能无法在桌面 JVM 运行）`
      : '';
    throw new Error('spider.jar 转换失败: ' + (res.stderr || res.stdout || '').slice(0, 300) + hint);
  }
  jarMetaByPath.set(jvmPath, srcMeta);
  return jvmPath;
}

function runtimeStatus() {
  const java = findJava();
  return {
    js: true,
    java: !!java,
    python: !!findPython(),
    dex2jar: !!d2jJar(),
    bridge: fs.existsSync(path.join(CLASSES_DIR, 'TvboxBridge.class')),
  };
}

let pythonBin = null;
function findPython() {
  if (pythonBin !== null) return pythonBin;
  for (const c of [process.env.TVBOX_PYTHON, 'python3', 'python']) {
    if (!c) continue;
    try {
      execFileSync(c, ['-c', 'import requests'], { stdio: 'ignore', timeout: 4000 });
      pythonBin = c;
      return pythonBin;
    } catch (_) {}
  }
  pythonBin = '';
  return pythonBin;
}

/**
 * 调用 JAR 蜘蛛
 * @param {string} jarUrl - jar 地址（可带 ;md5;）
 * @param {string} api - csp_Xxx 或自定义
 * @param {string} ext - 站点扩展配置
 * @param {string} siteKey - 站点 key
 * @param {string} action - home/category/detail/search/play
 * @param {string[]} args - 动作参数
 */
async function callJar(jarUrl, api, ext, siteKey, action, args = []) {
  const java = findJava();
  if (!java) throw new Error('该源需要 Java 运行时（JRE 8+），当前机器未检测到 Java');
  const jvmJar = await ensureJar(jarUrl);
  const cp = [CLASSES_DIR, LIBS_DIR + '/*', jvmJar].join(path.delimiter);
  // dex2jar 产物可能缺 stackmap 帧：关闭字节码校验（JVM 13+ 会提示 deprecated 但仍生效）
  const cmdArgs = ['-Dfile.encoding=UTF-8', '-noverify', '-cp', cp, 'TvboxBridge', jvmJar, api, String(ext || ''), String(siteKey || ''), action, ...args.map(String)];
  const res = spawnSync(java, cmdArgs, {
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  const hint = jarNativeHint(jvmJar);
  if (res.error) throw new Error('JAR 蜘蛛执行失败: ' + (res.error.code === 'ETIMEDOUT' ? '执行超时（30 秒）' : res.error.message) + hint);
  const out = String(res.stdout || '');
  const s = out.indexOf('__TVBOX_BRIDGE_START__');
  const e = out.indexOf('__TVBOX_BRIDGE_END__');
  if (s < 0 || e < 0) {
    throw new Error('JAR 蜘蛛执行失败: ' + (res.stderr || out || '').slice(0, 300) + hint);
  }
  const text = out.slice(s + '__TVBOX_BRIDGE_START__'.length, e).trim();
  let data;
  try { data = JSON.parse(text); } catch (_) { throw new Error('JAR 蜘蛛返回非 JSON: ' + text.slice(0, 300) + hint); }
  if (data && data.error) throw new Error(`JAR 蜘蛛错误：${data.error}${hint}`);
  if (typeof data === 'string') {
    try { return JSON.parse(data); } catch (_) { return {}; }
  }
  return data || {};
}

/** 调用 Python 蜘蛛（dr_py 系） */
async function callPython(pyUrl, ext, siteKey, action, args = []) {
  const py = findPython();
  if (!py) throw new Error('该源需要 Python 3 与 requests 库，当前机器未检测到');
  ensureDirs();
  const clean = String(pyUrl || '').trim();
  const hash = crypto.createHash('sha1').update(clean).digest('hex').slice(0, 16);
  let local = path.join(CACHE_DIR, `py-${hash}.py`);
  if (/^https?:\/\//i.test(clean)) {
    if (!fs.existsSync(local)) {
      const r = await requestText(clean, { timeout: 20000 });
      if (r.status >= 400 || !r.body) throw new Error(`下载 .py 蜘蛛失败 (HTTP ${r.status})`);
      fs.writeFileSync(local, r.body);
    }
  } else if (fs.existsSync(clean)) local = clean;
  else throw new Error('PY 蜘蛛路径无效: ' + clean);

  const runner = path.join(RUNTIME_DIR, 'py-bridge.py');
  const res = spawnSync(py, [runner, local, String(ext || ''), String(siteKey || ''), action, ...args.map(String)], {
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  if (res.error) throw new Error('PY 蜘蛛执行失败: ' + (res.error.code === 'ETIMEDOUT' ? '执行超时（30 秒）' : res.error.message));
  const out = String(res.stdout || '');
  const s = out.indexOf('__TVBOX_BRIDGE_START__');
  const e = out.indexOf('__TVBOX_BRIDGE_END__');
  if (s < 0 || e < 0) throw new Error('PY 蜘蛛执行失败: ' + (res.stderr || out || '').slice(0, 300));
  const text = out.slice(s + '__TVBOX_BRIDGE_START__'.length, e).trim();
  let data;
  try { data = JSON.parse(text); } catch (_) { throw new Error('PY 蜘蛛返回非 JSON: ' + text.slice(0, 300)); }
  if (data && data.error) throw new Error(`PY 蜘蛛错误：${data.error}`);
  return data || {};
}

module.exports = {
  findJava,
  ensureJar,
  callJar,
  callPython,
  runtimeStatus,
  splitJarSpec,
  inspectJarFile,
  inspectJarBuffer,
  classifyJarEntries,
};

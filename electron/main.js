'use strict';

const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, dialog, shell, screen, Notification } = require('electron');
const path = require('path');
const fs = require('fs');

const { startServer } = require('../server/index');
const store = require('../server/store');
const logger = require('../server/logger');
const spider = require('../server/spider');

let win = null;
let tray = null;
let serverPort = 0;
let isQuitting = false;
let boundsTimer = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

/* ---------------- 窗口 ---------------- */

function createWindow() {
  const st = store.getState();
  const remember = st.settings.rememberWindow !== false;
  const w = remember ? st.settings.window || {} : {};
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');

  const winOpts = {
    width: w.width || 1320,
    height: w.height || 860,
    minWidth: 1060,
    minHeight: 680,
    frame: false,
    show: false,
    // 与 web/styles.css 的 --bg 保持一致（暗 #14161a / 亮 #f6f7f8），避免首帧闪白/闪灰
    backgroundColor: st.settings.theme === 'day' ? '#f6f7f8' : '#14161a',
    title: 'TVBox Desktop',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  };

  // 恢复上次位置前，确认它仍落在某块屏幕里（外接显示器拔掉后不能把窗口丢到屏幕外）
  if (remember && Number.isFinite(w.x) && Number.isFinite(w.y)) {
    const displays = screen.getAllDisplays();
    const visible = displays.some((d) => {
      const b = d.workArea;
      return w.x + 120 > b.x && w.x < b.x + b.width - 120 && w.y + 60 > b.y && w.y < b.y + b.height - 60;
    });
    if (visible) {
      winOpts.x = w.x;
      winOpts.y = w.y;
    }
  }

  win = new BrowserWindow(winOpts);

  // 渲染进程崩溃自愈：等待 1 秒（避免连续崩溃风暴），自动重建窗口
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('[tvbox-app] renderer gone:', details && details.reason);
    if (isQuitting || win !== BrowserWindow.fromWebContents(_e.sender)) return;
    setTimeout(() => {
      try { if (win && !win.isDestroyed()) win.destroy(); } catch (_) {}
      if (!isQuitting) createWindow();
    }, 1000);
  });
  win.webContents.on('unresponsive', () => {
    console.warn('[tvbox-app] renderer unresponsive');
  });
  win.webContents.on('responsive', () => {
    console.warn('[tvbox-app] renderer responsive again');
  });

  // 启动失败自动重试（本地服务已就绪但仍偶发 ERR_CONNECTION_REFUSED 时，1 秒后重连，最多 5 次）
  let loadRetries = 0;
  win.webContents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || isQuitting) return;
    if (code === -3) return; // ERR_ABORTED：主动 reload/导航导致，无需重试
    console.error('[tvbox-app] did-fail-load:', code, desc, url);
    logger.error('主进程', `页面加载失败 code=${code} ${desc || ''}`);
    if (loadRetries >= 5 || !serverPort) return;
    loadRetries++;
    setTimeout(() => {
      if (!isQuitting && win && !win.isDestroyed()) win.loadURL(`http://127.0.0.1:${serverPort}/`).catch(() => {});
    }, 1000);
  });
  win.webContents.on('did-finish-load', () => { loadRetries = 0; });

  win.loadURL(`http://127.0.0.1:${serverPort}/`);

  win.once('ready-to-show', () => {
    if (w.maximized) win.maximize();
    win.show();

    // 调试/验收用：设置 TVBOX_SCREENSHOT 后自动截图并退出
    if (process.env.TVBOX_SCREENSHOT) {
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(process.env.TVBOX_SCREENSHOT, img.toPNG());
        } catch (_) {}
        isQuitting = true;
        app.quit();
      }, 3500);
    }
  });

  win.on('maximize', () => win.webContents.send('win:maximized', true));
  win.on('unmaximize', () => win.webContents.send('win:maximized', false));

  win.on('resize', scheduleSaveBounds);
  win.on('move', scheduleSaveBounds);

  win.on('close', (e) => {
    if (isQuitting) return;
    const action = store.getState().settings.closeAction || 'tray';

    if (action === 'quit') {
      saveBounds();
      isQuitting = true;
      return;
    }

    if (action === 'tray') {
      e.preventDefault();
      hideToTray();
      return;
    }

    // 每次询问
    e.preventDefault();
    const r = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['最小化到托盘', '彻底退出', '取消'],
      defaultId: 0,
      cancelId: 2,
      title: '关闭 TVBox Desktop',
      message: '要如何关闭窗口？',
      detail: '选择「最小化到托盘」可以保持后台运行，之后点击托盘图标即可恢复。可在设置里更改这个行为。',
    });
    if (r === 0) {
      hideToTray();
    } else if (r === 1) {
      saveBounds();
      isQuitting = true;
      app.quit();
    }
  });

  win.on('closed', () => {
    win = null;
  });

  // 外部链接走系统浏览器
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // 页面只应停留在本地服务；任何指向外部的跳转都交给系统浏览器，不在应用窗口里打开
  win.webContents.on('will-navigate', (event, url) => {
    if (/^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(url)) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    // F12 打开开发者工具：仅源码运行（npm start）或显式设置 TVBOX_DEVTOOLS=1 时可用，
    // 正式安装版默认关闭，避免普通用户误触后停在调试界面
    if (input.key === 'F12') {
      if (!app.isPackaged || process.env.TVBOX_DEVTOOLS === '1') win.webContents.toggleDevTools();
      event.preventDefault();
    }
    // Ctrl+R 刷新
    if (input.control && input.key.toLowerCase() === 'r') {
      win.webContents.reload();
      event.preventDefault();
    }
  });
}

/** 关闭到托盘：暂停播放、隐藏窗口，首次给一次「还在后台」的提示 */
function hideToTray() {
  saveBounds();
  try {
    if (win && !win.isDestroyed()) {
      win.webContents.send('win:hidden');
      win.hide();
    }
  } catch (_) {}
  const st = store.getState();
  if (!st.settings.trayHintShown) {
    st.settings.trayHintShown = true;
    store.saveState(st);
    try {
      if (Notification.isSupported()) {
        const n = new Notification({
          title: 'TVBox Desktop 仍在后台运行',
          body: '点击托盘图标可以重新打开窗口；右键托盘图标可以彻底退出。',
          silent: true,
        });
        n.on('click', () => showWindow());
        n.show();
      }
    } catch (_) {}
  }
}

function saveBounds() {
  if (!win || win.isDestroyed()) return;
  const st = store.getState();
  if (st.settings.rememberWindow === false) return;
  if (win.isMinimized()) return;
  const b = win.getBounds();
  st.settings.window = {
    width: b.width,
    height: b.height,
    x: b.x,
    y: b.y,
    maximized: win.isMaximized(),
  };
  store.saveState(st);
}

function scheduleSaveBounds() {
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(saveBounds, 400);
}

/* ---------------- 托盘 ---------------- */

function trayImage() {
  const p = path.join(__dirname, '..', 'build', 'tray.png');
  if (!fs.existsSync(p)) return nativeImage.createEmpty();
  return nativeImage.createFromPath(p).resize({ width: 18, height: 18 });
}

function createTray() {
  try {
    tray = new Tray(trayImage());
    tray.setToolTip('TVBox Desktop');
    const menu = Menu.buildFromTemplate([
      {
        label: '显示主界面',
        click: () => showWindow(),
      },
      { type: 'separator' },
      {
        label: '退出 TVBox Desktop',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
    tray.on('click', () => showWindow());
    tray.on('double-click', () => showWindow());
  } catch (e) {
    // 某些 Linux 桌面环境不支持托盘，忽略即可
    tray = null;
  }
}

function showWindow() {
  if (!win) {
    createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/* ---------------- IPC ---------------- */

function registerIpc() {
  ipcMain.on('win:minimize', () => {
    if (win) win.minimize();
  });
  ipcMain.on('win:toggle-maximize', () => {
    if (!win) return;
    win.isMaximized() ? win.unmaximize() : win.maximize();
  });
  ipcMain.on('win:close', () => {
    if (win) win.close();
  });
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    dataDir: store.DATA_DIR,
    serverPort,
  }));
  ipcMain.on('app:open-data-dir', () => {
    try {
      fs.mkdirSync(store.DATA_DIR, { recursive: true });
      shell.openPath(store.DATA_DIR);
    } catch (_) {}
  });
}

/* ---------------- 生命周期 ---------------- */

app.on('second-instance', () => {
  showWindow();
});

app.whenReady().then(async () => {
  // 未拿到单实例锁时 app.quit() 是异步的，必须阻止后续启动服务与窗口，避免双实例闪现
  if (!gotLock) return;
  try {
    const { port } = await startServer(0, '127.0.0.1');
    serverPort = port;
  } catch (e) {
    dialog.showErrorBox('启动失败', '本地服务无法启动：\n' + e.message);
    app.quit();
    return;
  }

  registerIpc();
  createWindow();
  createTray();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showWindow();
  });
});

/* 主进程兜底：未捕获异常/拒绝只记日志，不让整个应用崩溃 */
process.on('uncaughtException', (err) => {
  console.error('[tvbox-app] uncaughtException:', err && (err.stack || err.message || err));
  try { logger.error('主进程', '未捕获异常: ' + ((err && (err.message || err.stack)) || String(err))); } catch (_) {}
});
process.on('unhandledRejection', (reason) => {
  console.error('[tvbox-app] unhandledRejection:', reason && (reason.stack || reason.message || reason));
  try { logger.error('主进程', '未处理的 Promise 拒绝: ' + ((reason && (reason.message || reason.stack)) || String(reason))); } catch (_) {}
});

app.on('before-quit', () => {
  isQuitting = true;
  saveBounds();
  // 回收所有蜘蛛工作进程，避免退出后残留 node 子进程
  try { spider.shutdown(); } catch (_) {}
});

app.on('window-all-closed', () => {
  // 关闭到托盘时窗口不会销毁，不会触发这里；真正退出时才走
  if (isQuitting) app.quit();
});

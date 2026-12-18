// Nexus Launcher - the Electron main process.
// It speaks the same language as the Regaliant port: it validates the game folder, writes
// game.txt where the port reads it, and starts regaliant.exe.
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');

const { resolveRegaliantPaths } = require('./lib/paths');
const { checkGameFolder } = require('./lib/gamecheck');
const { readDisplay, writeDisplay, readLaunch, writeLaunch } = require('./lib/settings');
const { Preparation } = require('./lib/prepare');
const dlss = require('./lib/dlss');
const inspect = require('./lib/inspect');

const KNOWN_INSTALLS = [
  'C:\\Program Files (x86)\\DODI-Repacks\\Demons Souls',
];

let win = null;
let gameChild = null;
let gameStartedAt = 0;
let installDir = null;
let configPath = null;
let prep = null;
let dlssJob = null;

function loadConfig() {
  configPath = path.join(app.getPath('userData'), 'config.json');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch {}
  installDir = null;
  if (cfg.installDir && fs.existsSync(path.join(cfg.installDir, 'regaliant.exe'))) {
    installDir = cfg.installDir;
  } else {
    for (const c of KNOWN_INSTALLS) {
      if (fs.existsSync(path.join(c, 'regaliant.exe'))) { installDir = c; break; }
    }
    if (!installDir) {
      // Try the folder above a recorded game folder.
      try {
        const game = fs.readFileSync(path.join(process.env.APPDATA || '', 'Regaliant', 'game.txt'), 'utf8').trim();
        const up = path.dirname(game);
        if (fs.existsSync(path.join(up, 'regaliant.exe'))) installDir = up;
      } catch {}
    }
  }
}

function saveConfig() {
  try {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({ installDir }, null, 2));
  } catch {}
}

function paths() {
  return resolveRegaliantPaths(installDir || '');
}

function readGameTxt() {
  try {
    const t = fs.readFileSync(paths().gameFile, 'utf8').trim().replace(/^"|"$/g, '');
    return t || null;
  } catch {
    return null;
  }
}

async function fullState() {
  const p = paths();
  const gamePath = readGameTxt();
  const state = {
    installDir,
    exeExists: installDir ? fs.existsSync(path.join(installDir, 'regaliant.exe')) : false,
    portVersion: installDir ? await inspect.portVersion(installDir) : null,
    paths: {
      user: p.user, cache: p.cache, logs: p.logs, shaders: p.shaders, saves: p.saves,
      saveBackups: p.saveBackups, runtime: p.runtime, layout: p.layout,
    },
    gamePath,
    gameCheck: null,
    running: !!gameChild,
    runningFor: gameChild ? Date.now() - gameStartedAt : 0,
    display: readDisplay(p),
    launch: readLaunch(p),
    shader: await inspect.shaderStatus(p),
    prep: prep ? prep.snapshot() : null,
    pc: await inspect.pcInfo(),
    diskFree: inspect.diskFree(installDir || os_home()),
    lastSession: await inspect.lastSession(p.logs),
    saveFolder: (() => { try { return fs.readFileSync(p.saveFolderRecord, 'utf8').trim(); } catch { return null; } })(),
  };
  if (gamePath) state.gameCheck = await checkGameFolder(gamePath);
  return state;
}

function os_home() {
  return process.env.USERPROFILE || 'C:\\';
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: Number(process.env.NEXUS_SHOT_HEIGHT) || 780,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    backgroundColor: '#0b0b0f',
    show: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', async () => {
    win.show();
    if (process.argv.includes('--shot')) {
      const page = process.env.NEXUS_SHOT_PAGE;
      if (page) {
        await new Promise((r) => setTimeout(r, 1500));
        await win.webContents.executeJavaScript(`document.querySelector('[data-page="${page}"]')?.click()`);
      }
      await new Promise((r) => setTimeout(r, 4500));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(__dirname, `shot${page ? '-' + page : ''}.png`), img.toPNG());
      app.quit();
    }
  });
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  loadConfig();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => {
  if (gameChild) return; // keep the launcher's process alive while the game runs
  app.quit();
});

// Closing the launcher ends a running preparation, as the original launcher's job does.
app.on('before-quit', () => {
  if (prep && prep.isBusy()) {
    try { prep.killStep(); } catch {}
  }
});

// ---------- IPC ----------

ipcMain.handle('state:get', () => fullState());

ipcMain.handle('install:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose the folder holding regaliant.exe',
    properties: ['openDirectory'],
  });
  if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
  const dir = r.filePaths[0];
  if (!fs.existsSync(path.join(dir, 'regaliant.exe'))) {
    return { ok: false, error: 'regaliant.exe was not found in that folder. Choose the folder where the port is unpacked.' };
  }
  installDir = dir;
  saveConfig();
  return { ok: true, state: await fullState() };
});

ipcMain.handle('game:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "The Demon's Souls game folder (PPSA01341 or PPSA01342, 01.007.000)",
    properties: ['openDirectory'],
  });
  if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
  return gameChoose(r.filePaths[0]);
});

ipcMain.handle('game:check', async (_e, dir) => {
  const check = await checkGameFolder(dir || readGameTxt() || '');
  return check;
});

async function gameChoose(dir) {
  const check = await checkGameFolder(dir);
  if (check.ok) {
    fs.mkdirSync(path.dirname(paths().gameFile), { recursive: true });
    fs.writeFileSync(paths().gameFile, check.appDir + '\n');
  }
  return { ok: check.ok, check, state: await fullState() };
}

ipcMain.handle('game:launch', async (_e, opts = {}) => {
  if (gameChild) return { ok: false, error: 'The game is already running.' };
  if (prep && prep.isBusy()) return { ok: false, error: 'The shaders are being prepared. Stop the preparation first.' };
  if (!installDir) return { ok: false, error: 'The port folder is not set. Choose the folder with regaliant.exe first.' };
  const exe = path.join(installDir, 'regaliant.exe');
  if (!fs.existsSync(exe)) return { ok: false, error: 'regaliant.exe was not found.' };

  const args = [];
  if (opts.safeMode) {
    args.push('--safe-mode');
    const l = readLaunch(paths());
    writeLaunch(paths(), { ...l, safeMode: false });
  }
  try {
    gameChild = spawn(exe, args, {
      cwd: installDir,
      env: { ...process.env, DSPORT_CACHE: paths().cache },
      stdio: 'ignore',
      windowsHide: false,
    });
  } catch (e) {
    gameChild = null;
    return { ok: false, error: `Could not start the game: ${e.message}` };
  }
  gameStartedAt = Date.now();
  const child = gameChild;
  child.on('exit', (code) => {
    if (gameChild === child) gameChild = null;
    try {
      if (win && !win.isDestroyed()) {
        win.show();
        win.focus();
        win.webContents.send('game:exit', { code: code == null ? -1 : code, ran: Date.now() - gameStartedAt });
      }
    } catch {}
  });
  child.on('error', (err) => {
    if (gameChild === child) gameChild = null;
    try { win.webContents.send('game:error', { message: err.message }); } catch {}
  });
  if (win) win.minimize();
  return { ok: true };
});

ipcMain.handle('game:stop', async () => {
  if (!gameChild) return { ok: true };
  const pid = gameChild.pid;
  return new Promise((resolve) => {
    const k = spawn('taskkill.exe', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    k.on('exit', () => resolve({ ok: true }));
    k.on('error', () => resolve({ ok: false }));
  });
});

ipcMain.handle('game:running', () => ({ running: !!gameChild, forMs: gameChild ? Date.now() - gameStartedAt : 0 }));

// ----- shader preparation -----
function gameRunningElsewhere() {
  return new Promise((resolve) => {
    const t = spawn('tasklist.exe', ['/FI', 'IMAGENAME eq regaliant.exe', '/NH'], { windowsHide: true });
    let out = '';
    t.stdout.on('data', (d) => { out += d; });
    t.on('exit', () => resolve(/regaliant\.exe/i.test(out)));
    t.on('error', () => resolve(false));
  });
}

function prepSend(snap) {
  try { if (win && !win.isDestroyed()) win.webContents.send('prep:state', snap); } catch {}
}

ipcMain.handle('prepare:state', () => (prep ? prep.snapshot() : null));

ipcMain.handle('prepare:start', async () => {
  if (!installDir) return { ok: false, error: 'The port folder is not set.' };
  if (!readGameTxt()) return { ok: false, error: 'Choose the game folder first.' };
  if (gameChild || await gameRunningElsewhere()) return { ok: false, error: 'The game is running. Close it first.' };
  if (prep && prep.isBusy()) return { ok: false, error: 'The preparation is already running.' };
  const p = paths();
  if ((inspect.diskFree(p.shaders) || 0) < 1 << 30) return { ok: false, error: 'There is less than 1 GB free on the drive of the shaders folder.' };
  prep = new Preparation({
    exePath: path.join(installDir, 'regaliant.exe'),
    exeDir: installDir,
    shadersDir: p.shaders,
    cacheDir: p.cache,
    version: await inspect.portVersion(installDir),
  });
  prep.on('state', prepSend);
  prep.on('finished', (snap) => {
    prepSend(snap);
    // the Shaders page re-reads what is prepared now
    inspect.shaderStatus(paths()).then((sh) => {
      try { if (win && !win.isDestroyed()) win.webContents.send('shader:status', sh); } catch {}
    });
  });
  prep.start();
  return { ok: true, state: prep.snapshot() };
});

ipcMain.handle('prepare:stop', () => {
  if (!prep || !prep.isBusy()) return { ok: false, error: 'The preparation is not running.' };
  prep.stop();
  return { ok: true };
});

// ----- DLSS file -----
ipcMain.handle('dlss:install', async () => {
  if (!installDir) return { ok: false, error: 'The port folder is not set.' };
  if (dlssJob) return { ok: false, error: 'The download is already running.' };
  const dir = path.join(installDir, 'upscalers');
  dlssJob = (async () => {
    try {
      const r = await dlss.downloadDlss(dir, (received, total) => {
        try { if (win && !win.isDestroyed()) win.webContents.send('dlss:progress', { received, total }); } catch {}
      });
      return r;
    } catch (e) {
      return { ok: false, error: e.message };
    } finally {
      dlssJob = null;
    }
  })();
  const r = await dlssJob;
  return r;
});

ipcMain.handle('url:open', async (_e, url) => {
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return { ok: false };
  await shell.openExternal(url);
  return { ok: true };
});

ipcMain.handle('path:open', async (_e, which) => {
  const p = paths();
  const map = {
    user: p.user, logs: p.logs, shaders: p.shaders, saves: p.saves, backups: p.saveBackups,
    install: installDir || '', game: readGameTxt() || '', runtime: p.runtime, cache: p.cache,
  };
  const target = map[which] || which;
  if (!target || !fs.existsSync(target)) return { ok: false, error: 'That folder does not exist yet.' };
  const r = await shell.openPath(target);
  return r ? { ok: false, error: r } : { ok: true };
});

ipcMain.handle('display:get', () => readDisplay(paths()));
ipcMain.handle('display:set', async (_e, values) => {
  writeDisplay(paths(), values || {});
  return { ok: true, display: readDisplay(paths()) };
});

ipcMain.handle('launch:get', () => readLaunch(paths()));
ipcMain.handle('launch:set', async (_e, values) => {
  const cur = readLaunch(paths());
  writeLaunch(paths(), { ...cur, ...(values || {}) });
  return { ok: true, launch: readLaunch(paths()) };
});

// ----- saves -----
ipcMain.handle('saves:list', async () => {
  const p = paths();
  return {
    saves: await inspect.listDir(p.saves),
    backups: (await inspect.listDir(p.saveBackups)).sort((a, b) => b.name.localeCompare(a.name)),
    saveFolder: (() => { try { return fs.readFileSync(p.saveFolderRecord, 'utf8').trim(); } catch { return null; } })(),
  };
});

ipcMain.handle('saves:backup', async () => {
  const p = paths();
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const dest = path.join(p.saveBackups, `nexus-${stamp}`);
  try {
    await fsp.mkdir(dest, { recursive: true });
    await fsp.cp(p.saves, dest, { recursive: true });
    return { ok: true, name: path.basename(dest) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('saves:restore', async (_e, name) => {
  const p = paths();
  const src = path.join(p.saveBackups, name);
  if (!name || !fs.existsSync(src)) return { ok: false, error: 'That backup does not exist.' };
  try {
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    await fsp.mkdir(path.join(p.saveBackups, `nexus-before-restore-${stamp}`), { recursive: true });
    await fsp.cp(p.saves, path.join(p.saveBackups, `nexus-before-restore-${stamp}`), { recursive: true });
    await fsp.rm(p.saves, { recursive: true, force: true });
    await fsp.mkdir(p.saves, { recursive: true });
    await fsp.cp(src, p.saves, { recursive: true });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('saves:import', async () => {
  const p = paths();
  const r = await dialog.showOpenDialog(win, { title: 'Choose the folder holding the saves to import', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
  try {
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    await fsp.cp(p.saves, path.join(p.saveBackups, `nexus-before-import-${stamp}`), { recursive: true });
    await fsp.cp(r.filePaths[0], p.saves, { recursive: true });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ----- logs -----
ipcMain.handle('logs:list', async () => {
  const p = paths();
  const sessions = await inspect.listLogs(p.logs);
  let launcherLog = '';
  try { launcherLog = await fsp.readFile(path.join(p.logs, 'launcher.log'), 'utf8'); } catch {}
  return { sessions, launcherLog };
});

ipcMain.handle('logs:read', async (_e, name) => {
  const p = paths();
  const file = path.join(p.logs, name, 'dsport.log');
  try {
    const text = await fsp.readFile(file, 'utf8');
    return { ok: true, text: text.length > 400000 ? text.slice(-400000) : text };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('logs:open', async (_e, name) => {
  const p = paths();
  const target = name ? path.join(p.logs, name) : p.logs;
  if (!fs.existsSync(target)) return { ok: false, error: 'That log folder does not exist.' };
  await shell.openPath(target);
  return { ok: true };
});

// ----- window controls -----
ipcMain.handle('window:minimize', () => { if (win) win.minimize(); });
ipcMain.handle('window:close', () => { if (win) win.close(); });

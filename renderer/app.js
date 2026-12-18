/* Nexus Launcher - renderer logic */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtBytes(n) {
  if (n == null || !Number.isFinite(n)) return '?';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
}
function fmtTime(ms) {
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
function fmtDur(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : m ? `${m}m ${String(ss).padStart(2, '0')}s` : `${ss}s`;
}

function toast(msg, kind = '') {
  const stack = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, kind === 'err' ? 6000 : 3800);
}

/* ---------- mock for browser preview (never used inside Electron) ---------- */
if (!window.nexus) {
  window.nexus = {
    getState: async () => ({
      installDir: 'C:\\Program Files (x86)\\DODI-Repacks\\Demons Souls',
      exeExists: true, portVersion: '0.1.9', running: false, runningFor: 0,
      paths: { user: 'C:\\Users\\Apple\\AppData\\Roaming\\Regaliant', cache: 'C:\\Users\\Apple\\AppData\\Local\\Regaliant', logs: 'C:\\Users\\Apple\\AppData\\Local\\Regaliant\\logs', shaders: 'C:\\Users\\Apple\\AppData\\Local\\Regaliant\\shaders', saves: 'C:\\Users\\Apple\\AppData\\Roaming\\Regaliant\\saves', saveBackups: 'C:\\Users\\Apple\\AppData\\Roaming\\Regaliant\\save-backups', layout: 'installed' },
      gamePath: 'C:\\Program Files (x86)\\DODI-Repacks\\Demons Souls\\game',
      gameCheck: { ok: true, appDir: 'C:\\Program Files (x86)\\DODI-Repacks\\Demons Souls\\game', titleId: 'PPSA01341', version: '01.007.000', region: 'Europe', executable: { file: 'eboot.bin', kind: 'SELF' }, problems: [], warnings: [], dataDirs: { present: ['levels'], missing: [] } },
      display: { monitor: '', resolution: null, refresh: 0, windowMode: 1, renderScale: 6, frameRateLimit: 1 },
      launch: { safeMode: false, prepareShaders: true, checkUpdates: true },
      shader: { dir: '...', size: { bytes: 2.4e9, files: 700 }, prepared: true, preparedText: '', pipelines: 412, translations: 48, upscalers: { dlss: false, xess: true, fsr: true, streamline: true } },
      pc: { gpu: 'NVIDIA GeForce RTX 2060', cpu: 'AMD Ryzen 5 5600 6-Core Processor', cores: 12, memory: 34179821568 },
      diskFree: 215000000000,
    }),
    pickGame: async () => ({ ok: false, canceled: true }),
    pickInstall: async () => ({ ok: false, canceled: true }),
    checkGame: async () => null,
    launch: async () => ({ ok: true }),
    stop: async () => ({ ok: true }),
    openPath: async () => ({ ok: true }),
    setDisplay: async () => ({ ok: true }),
    setLaunch: async () => ({ ok: true }),
    savesList: async () => ({ saves: [{ name: 'USERDATA_1', size: 2100000, mtime: Date.now() - 864e5 }], backups: [{ name: 'nexus-20261217-174500', mtime: Date.now() - 5e6 }], saveFolder: null }),
    savesBackup: async () => ({ ok: true, name: 'nexus-20261217-200000' }),
    savesRestore: async () => ({ ok: true }),
    savesImport: async () => ({ ok: true }),
    logsList: async () => ({ sessions: [{ name: '20261217-234532', mtime: Date.now() - 3e6, logSize: 210792, errors: ['some example error'], hasCrash: false }], launcherLog: 'launcher log sample' }),
    logsRead: async () => ({ ok: true, text: 'sample log' }),
    logsOpen: async () => ({ ok: true }),
    minimize: () => {}, close: () => {},
    onGameExit: () => {}, onGameError: () => {},
  };
}

/* ---------- state ---------- */
let S = null;
let runStartedAt = 0;
let runTimer = null;
let savesLoaded = false;
let logsLoaded = false;
const warned = new Set();

const SCALES = ['Visual Mode (the game\'s own)', '50%', '60%', '67%', '75%', '85%', '100%', '125%', '150%', '200%'];

async function refresh() {
  S = await window.nexus.getState();
  if (S.running && !runStartedAt) runStartedAt = Date.now() - (S.runningFor || 0);
  if (!S.running) runStartedAt = 0;
  renderAll();
  return S;
}

function renderAll() {
  renderSide();
  renderHero();
  renderGame();
  renderDisplay();
  renderShaders();
  renderRunning();
}

/* ---------- sidebar ---------- */
function renderSide() {
  const dot = $('#side-dot');
  const text = $('#side-status-text');
  dot.className = 'dot';
  if (S.running) { dot.classList.add('busy'); text.textContent = 'The game is running'; }
  else if (!S.installDir || !S.exeExists) { dot.classList.add('bad'); text.textContent = 'Port not found'; }
  else if (!S.gamePath) { dot.classList.add('bad'); text.textContent = 'Game folder not set'; }
  else if (S.gameCheck && !S.gameCheck.ok) { dot.classList.add('bad'); text.textContent = 'Game folder has problems'; }
  else { dot.classList.add('ok'); text.textContent = 'Demon\u2019s Souls ready'; }
  $('#side-version').textContent = S.portVersion ? `Regaliant ${S.portVersion}` : 'Regaliant';
}

/* ---------- play ---------- */
function renderHero() {
  const emblem = $('#hero-emblem');
  if (!emblem.getAttribute('src')) emblem.src = '../assets/icon.png';
  const chips = [];
  if (S.gameCheck && S.gameCheck.ok) chips.push(`<span class="chip ok"><span class="chip-dot"></span>Game folder ready</span>`);
  else if (S.gamePath) chips.push(`<span class="chip bad"><span class="chip-dot"></span>Game folder has problems</span>`);
  else chips.push(`<span class="chip bad"><span class="chip-dot"></span>Game folder not set</span>`);
  if (S.gameCheck && S.gameCheck.titleId) chips.push(`<span class="chip info">${esc(S.gameCheck.titleId)} &middot; ${esc(S.gameCheck.region || 'PS5')} &middot; ${esc(S.gameCheck.version)}</span>`);
  $('#hero-eyebrow').innerHTML = `PlayStation&nbsp;5 &middot; ${esc(S.gameCheck?.titleId || 'PPSA01341')} &middot; Regaliant PC port`;
  if (S.shader && S.shader.prepared) chips.push(`<span class="chip warn"><span class="chip-dot"></span>Shaders prepared</span>`);
  else chips.push(`<span class="chip warn"><span class="chip-dot"></span>Shaders compile while playing</span>`);
  $('#hero-chips').innerHTML = chips.join('');
  $('#safe-mode').checked = !!(S.launch && S.launch.safeMode);

  // PC stats
  const mem = S.pc.memory / (1 << 30);
  const stats = [
    ['Graphics card', S.pc.gpu],
    ['Processor', `${S.pc.cpu} (${S.pc.cores} threads)`],
    ['Memory', `${mem.toFixed(1)} GB`],
    ['Free disk space', S.diskFree != null ? fmtBytes(S.diskFree) : '?'],
  ];
  $('#pc-stats').innerHTML = stats.map(([k, v]) => `<li><span class="k">${k}</span><span class="v" title="${esc(v)}">${esc(v)}</span></li>`).join('');
  $('#pc-note').textContent = S.installDir ? '' : 'Port folder not found';

  const ls = S.lastSession;
  $('#last-session').innerHTML = ls
    ? `<div class="divider"></div>
       <div class="small"><span class="muted">Last session</span> <span style="font-family:var(--mono)">${esc(ls.name)}</span>
       ${ls.hasCrash ? '<span class="chip bad" style="margin-left:8px"><span class="chip-dot"></span>crashed</span>'
         : ls.errors.length ? `<span class="chip warn" style="margin-left:8px"><span class="chip-dot"></span>${ls.errors.length} error${ls.errors.length === 1 ? '' : 's'}</span>`
         : '<span class="chip ok" style="margin-left:8px"><span class="chip-dot"></span>clean</span>'}</div>`
    : '';
}

function renderRunning() {
  const running = !!(S && S.running);
  const playBtn = $('#play-btn');
  const label = $('#play-label');
  $('#stop-btn').hidden = !running;
  $('#hero-running').hidden = !running;
  playBtn.classList.toggle('running', running);
  label.textContent = running ? 'Running' : 'Play';
  playBtn.disabled = running;
  if (running) {
    if (!runTimer) runTimer = setInterval(tickRun, 1000);
    tickRun();
  } else if (runTimer) {
    clearInterval(runTimer); runTimer = null;
  }
}
function tickRun() {
  const el = $('#running-for');
  if (el && runStartedAt) el.textContent = fmtDur(Date.now() - runStartedAt);
}

/* ---------- game ---------- */
function renderGame() {
  const ip = $('#install-path');
  ip.textContent = S.installDir || 'Not found - choose the folder with regaliant.exe';
  ip.classList.toggle('empty', !S.installDir);
  $('#install-version').textContent = S.portVersion ? `Regaliant ${S.portVersion}${S.exeExists ? '' : ' - regaliant.exe missing'}` : '';

  const gp = $('#game-path');
  gp.textContent = S.gamePath || 'No game folder chosen yet';
  gp.classList.toggle('empty', !S.gamePath);

  const box = $('#game-check-result');
  if (!S.gameCheck) {
    box.innerHTML = `<p class="empty-note">Choose the folder that holds eboot.bin and sce_sys - the PS5 release PPSA01341 or PPSA01342 at version 01.007.000.</p>`;
  } else {
    const c = S.gameCheck;
    const rows = [];
    if (c.titleId) rows.push(rowChk(true, 'Title', `${c.titleId}${c.region ? ` - ${c.region}` : ''}`));
    if (c.version) rows.push(rowChk(c.version === '01.007.000', 'Version', c.version));
    if (c.executable) rows.push(rowChk(true, 'Executable', `${c.executable.file} (${c.executable.kind})`));
    if (c.dataDirs) rows.push(rowChk(!c.dataDirs.missing.length, 'Data folders', c.dataDirs.missing.length ? `missing: ${c.dataDirs.missing.join(', ')}` : `${c.dataDirs.present.length} present`));
    for (const p of c.problems) rows.push(`<li class="check-row bad"><span class="check-mark">&#10005;</span><span>${esc(p)}</span></li>`);
    for (const w of c.warnings) rows.push(`<li class="check-row warn"><span class="check-mark">!</span><span>${esc(w)}</span></li>`);
    const head = c.ok
      ? `<div class="check-headline ok">Demon&rsquo;s Souls ${esc(c.version)} is ready.</div>`
      : `<div class="check-headline bad">This folder cannot be used yet.</div>`;
    box.innerHTML = `${head}<ul class="check-list">${rows.join('')}</ul>`;
  }

  // folder shortcuts
  const folders = [
    ['Port folder', S.installDir, 'install'],
    ['Game data', S.gamePath, 'game'],
    ['Settings and saves', S.paths.user, 'user'],
    ['Prepared shaders', S.paths.shaders, 'shaders'],
    ['Logs', S.paths.logs, 'logs'],
  ];
  $('#folder-rows').innerHTML = folders.map(([name, p, key]) => `
    <div class="folder-row">
      <div style="min-width:0">
        <div class="folder-name">${name}</div>
        <div class="folder-path" title="${esc(p || '')}">${esc(p || 'not found')}</div>
      </div>
      ${p ? `<button class="ghost-btn small" data-open-path="${esc(p)}">Open</button>` : ''}
    </div>`).join('');
}
function rowChk(ok, k, v) {
  return `<li class="check-row ${ok ? 'ok' : 'bad'}"><span class="check-mark">${ok ? '&#10003;' : '&#10005;'}</span><span><b>${esc(k)}:</b> ${esc(v)}</span></li>`;
}

/* ---------- display ---------- */
function renderDisplay() {
  if (!S) return;
  const d = S.display || {};
  $$('#seg-mode button').forEach((b) => b.classList.toggle('active', Number(b.dataset.v) === (d.windowMode ?? 0)));
  $$('#seg-limit button').forEach((b) => b.classList.toggle('active', Number(b.dataset.v) === (d.frameRateLimit ?? 1)));
  const sel = $('#sel-scale');
  if (!sel.options.length) {
    SCALES.forEach((s, i) => {
      const o = document.createElement('option');
      o.value = String(i);
      o.textContent = s;
      sel.appendChild(o);
    });
  }
  sel.value = String(d.renderScale ?? 0);
  $('#display-target').innerHTML = [
    ['Monitor', d.monitor || 'Primary / automatic'],
    ['Resolution', d.resolution ? `${d.resolution.w} x ${d.resolution.h}` : 'Desktop'],
    ['Refresh rate', d.refresh ? `${d.refresh} Hz` : 'Automatic'],
  ].map(([k, v]) => `<div class="row"><span class="k">${k}</span><span class="v">${esc(v)}</span></div>`).join('');
  $('#mode-note').textContent = Number(d.windowMode ?? 0) === 2
    ? 'Fullscreen sets the monitor to this resolution and refresh rate while the game is in front. Alt+Tab gives the desktop its own mode back.'
    : 'Borderless and the window keep the desktop\u2019s resolution. Alt+Enter switches while you play.';
}

/* ---------- shaders ---------- */
function renderShaders() {
  if (!S) return;
  const sh = S.shader || {};
  const dot = $('#shader-dot');
  dot.className = 'shader-dot ' + (sh.prepared ? 'ok' : 'warn');
  $('#shader-headline').textContent = sh.prepared ? 'Prepared shaders are in place' : 'No prepared shaders yet';
  $('#shader-sub').textContent = sh.prepared
    ? 'The game starts faster and stutters less on first visits.'
    : 'The game compiles each shader the first time it needs it - expect some stutter at first.';
  $('#shader-meter').innerHTML = `<div style="width:${sh.prepared ? 100 : 0}%"></div>`;

  const stats = [
    ['Folder size', fmtBytes(sh.size && sh.size.bytes)],
    ['Compiled pipelines', String(sh.pipelines ?? 0)],
    ['Translation stores', String(sh.translations ?? 0)],
  ];
  $('#shader-stats').innerHTML = stats.map(([k, v]) => `<li><span class="k">${k}</span><span class="v">${esc(v)}</span></li>`).join('');

  const u = sh.upscalers || {};
  const chips = [
    ['DLSS', u.dlss], ['XeSS', u.xess], ['FSR', u.fsr], ['Streamline', u.streamline],
  ].map(([n, ok]) => `<span class="chip ${ok ? 'ok' : ''}">${ok ? '<span class="chip-dot"></span>' : ''}${n}${ok ? '' : ' - not installed'}</span>`);
  $('#upscaler-chips').innerHTML = chips.join('');
}

/* ---------- saves ---------- */
async function loadSaves(force = false) {
  if (savesLoaded && !force) return;
  savesLoaded = true;
  const r = await window.nexus.savesList();
  $('#saves-path').textContent = (r.saveFolder || S.paths.saves);
  $('#saves-path').classList.remove('empty');

  const saveRows = r.saves.length
    ? r.saves.map((e) => `
      <div class="save-row">
        <div class="save-ico">&#9670;</div>
        <div style="min-width:0">
          <div class="save-name">${esc(e.name)}</div>
          <div class="save-meta">${e.dir ? 'folder' : fmtBytes(e.size)}${e.mtime ? ' \u00b7 ' + fmtTime(e.mtime) : ''}</div>
        </div>
      </div>`).join('')
    : `<div class="empty-note">No saves yet. The game creates them on your first session.</div>`;
  $('#save-list').innerHTML = saveRows;

  const backupRows = r.backups.length
    ? r.backups.map((e) => `
      <div class="save-row">
        <div class="save-ico" style="color:var(--blue); border-color:rgba(138,168,201,.25); background:rgba(138,168,201,.08)">&#8634;</div>
        <div style="min-width:0">
          <div class="save-name">${esc(e.name)}</div>
          <div class="save-meta">${e.mtime ? fmtTime(e.mtime) : ''}</div>
        </div>
        <div class="save-spacer"></div>
        <button class="ghost-btn small" data-restore="${esc(e.name)}">Restore</button>
      </div>`).join('')
    : `<div class="empty-note">No backups yet. Backups are made before every change - and by the button above.</div>`;
  $('#backup-list').innerHTML = backupRows;
}

/* ---------- logs ---------- */
async function loadLogs(force = false) {
  if (logsLoaded && !force) return;
  logsLoaded = true;
  const r = await window.nexus.logsList();
  $('#logs-note').textContent = r.sessions.length ? `${r.sessions.length} session${r.sessions.length === 1 ? '' : 's'}` : '';
  $('#session-list').innerHTML = r.sessions.length
    ? r.sessions.map((s) => `
      <div class="log-row" data-log="${esc(s.name)}">
        <button class="log-head">
          <span class="log-name">${esc(s.name)}</span>
          <span class="log-meta">${fmtTime(s.mtime)} \u00b7 ${fmtBytes(s.logSize)}</span>
          ${s.hasCrash ? '<span class="log-badge crash">crash</span>' : ''}
          ${s.errors.length ? `<span class="log-badge err">${s.errors.length} error${s.errors.length === 1 ? '' : 's'}</span>` : ''}
          <span class="log-chev">&#9656;</span>
        </button>
        <div class="log-body"></div>
      </div>`).join('')
    : `<div class="empty-note">No sessions yet.</div>`;
  $('#launcher-log').textContent = r.launcherLog || 'No launcher log yet.';
}

async function toggleLog(row) {
  const name = row.dataset.log;
  const body = $('.log-body', row);
  if (row.classList.contains('open')) { row.classList.remove('open'); return; }
  row.classList.add('open');
  if (!body.dataset.loaded) {
    body.dataset.loaded = '1';
    body.innerHTML = '<div class="empty-note">Reading\u2026</div>';
    const r = await window.nexus.logsRead(name);
    body.innerHTML = r.ok
      ? `<div class="row-actions" style="margin:6px 0 10px"><button class="ghost-btn small" data-logopen="${esc(name)}">Open folder</button></div><pre class="log-pre">${esc(r.text)}</pre>`
      : `<div class="empty-note">${esc(r.error)}</div>`;
  }
}

/* ---------- events ---------- */
function switchPage(name) {
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.page === name));
  $$('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${name}`));
  $('#content').scrollTop = 0;
  if (name === 'saves') loadSaves();
  if (name === 'logs') loadLogs();
}

function wire() {
  $$('.nav-item').forEach((b) => b.addEventListener('click', () => switchPage(b.dataset.page)));
  $('#win-min').addEventListener('click', () => window.nexus.minimize());
  $('#win-close').addEventListener('click', () => window.nexus.close());

  $('#play-btn').addEventListener('click', async () => {
    if (!S) return;
    if (!S.installDir || !S.exeExists) { toast('The port folder was not found. Set it on the Game page.', 'err'); switchPage('game'); return; }
    if (!S.gamePath) { toast('Choose your Demon\u2019s Souls game folder first.', 'err'); switchPage('game'); return; }
    if (S.gameCheck && !S.gameCheck.ok) { toast('The game folder has problems - see the Game page.', 'err'); switchPage('game'); return; }
    const r = await window.nexus.launch({ safeMode: $('#safe-mode').checked });
    if (!r.ok) { toast(r.error, 'err'); return; }
    runStartedAt = Date.now();
    S.running = true;
    renderSide(); renderRunning();
    toast('The game is starting. The launcher waits until it closes.', 'ok');
  });

  $('#stop-btn').addEventListener('click', async () => {
    await window.nexus.stop();
    toast('Stopping the game\u2026');
  });

  $('#safe-mode').addEventListener('change', async (e) => {
    await window.nexus.setLaunch({ safeMode: e.target.checked });
    if (S.launch) S.launch.safeMode = e.target.checked;
  });

  document.addEventListener('click', async (e) => {
    const open = e.target.closest('[data-open]');
    if (open) {
      const r = await window.nexus.openPath(open.dataset.open);
      if (!r.ok) toast(r.error || 'Could not open that folder.', 'err');
      return;
    }
    const openPathBtn = e.target.closest('[data-open-path]');
    if (openPathBtn) {
      const r = await window.nexus.openPath(openPathBtn.dataset.openPath);
      if (!r.ok) toast(r.error || 'Could not open that folder.', 'err');
      return;
    }
    const logOpen = e.target.closest('[data-logopen]');
    if (logOpen) {
      await window.nexus.logsOpen(logOpen.dataset.logopen);
      return;
    }
    const restore = e.target.closest('[data-restore]');
    if (restore) {
      const name = restore.dataset.restore;
      if (!confirm(`Restore the backup "${name}"?\n\nThe current saves are backed up first.`)) return;
      const r = await window.nexus.savesRestore(name);
      if (r.ok) { toast('Backup restored.', 'ok'); loadSaves(true); }
      else toast(r.error, 'err');
      return;
    }
    const logHead = e.target.closest('.log-head');
    if (logHead) toggleLog(logHead.closest('.log-row'));
  });

  $('#install-change').addEventListener('click', async () => {
    const r = await window.nexus.pickInstall();
    if (r.ok) { S = r.state; renderAll(); toast('Port folder updated.', 'ok'); }
    else if (r.error) toast(r.error, 'err');
  });

  $('#game-browse').addEventListener('click', async () => {
    const r = await window.nexus.pickGame();
    if (r.ok) { S = r.state; renderAll(); toast('Game folder accepted - it is saved for the port too.', 'ok'); }
    else if (r.check && !r.ok) { toast(r.check.problems[0] || 'That folder cannot be used.', 'err'); if (r.state) { S = r.state; renderAll(); } }
  });

  $('#game-check').addEventListener('click', async () => {
    if (!S.gamePath) { toast('No game folder chosen yet.', 'err'); return; }
    const check = await window.nexus.checkGame(S.gamePath);
    S.gameCheck = check;
    renderHero(); renderGame();
    toast(check.ok ? 'The game folder is good.' : check.problems[0] || 'Problems found.', check.ok ? 'ok' : 'err');
  });

  $$('#seg-mode button').forEach((b) => b.addEventListener('click', async () => {
    await window.nexus.setDisplay({ windowMode: Number(b.dataset.v) });
    S.display = await window.nexus.getDisplay();
    renderDisplay();
    toast('Window mode saved for the next start.');
  }));
  $$('#seg-limit button').forEach((b) => b.addEventListener('click', async () => {
    await window.nexus.setDisplay({ frameRateLimit: Number(b.dataset.v) });
    S.display = await window.nexus.getDisplay();
    renderDisplay();
    toast('Frame rate limit saved for the next start.');
  }));
  $('#sel-scale').addEventListener('change', async (e) => {
    await window.nexus.setDisplay({ renderScale: Number(e.target.value) });
    S.display = await window.nexus.getDisplay();
    renderDisplay();
    toast('Render scale saved for the next start.');
  });

  $('#saves-backup').addEventListener('click', async () => {
    const r = await window.nexus.savesBackup();
    if (r.ok) { toast(`Backup made: ${r.name}`, 'ok'); loadSaves(true); }
    else toast(r.error, 'err');
  });
  $('#saves-import').addEventListener('click', async () => {
    const r = await window.nexus.savesImport();
    if (r.ok) { toast('Saves imported.', 'ok'); loadSaves(true); }
    else if (!r.canceled) toast(r.error, 'err');
  });

  window.nexus.onGameExit(({ code, ran }) => {
    S.running = false;
    runStartedAt = 0;
    renderRunning(); renderSide();
    refresh();
    logsLoaded = false; savesLoaded = false;
    if (code === 0) toast(`The game closed cleanly after ${fmtDur(ran)}.`, 'ok');
    else toast(`The game stopped with code ${code} after ${fmtDur(ran)}. Check the Logs page.`, 'err');
  });
  window.nexus.onGameError(({ message }) => {
    S.running = false;
    renderRunning();
    toast(`The game could not start: ${message}`, 'err');
  });
}

/* ---------- boot ---------- */
window.addEventListener('DOMContentLoaded', async () => {
  wire();
  await refresh();
});

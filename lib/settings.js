// Reads and writes the port's settings files, mirroring dsconfig's formats:
//   pcsettings.txt : "Setting_PC_<id> = <n>" lines (the game's SETTINGS > PC tab)
//   display.txt    : monitor / resolution / refresh (fullscreen choice)
//   launch.txt     : the launcher's own options (safe_mode, prepare_shaders, check_updates)
const fs = require('fs');
const path = require('path');

function readKV(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trimStart().startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const k = line.slice(0, eq).trim();
    if (k) out.push([k, line.slice(eq + 1).trim()]);
  }
  return out;
}

function setKV(file, entries, header) {
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { /* new file */ }
  if (!lines.length || (lines.length === 1 && lines[0] === '')) {
    lines = header ? header.split('\n') : [];
  }
  for (const [key, value] of entries) {
    const line = `${key} = ${value}`;
    const i = lines.findIndex((l) => {
      const eq = l.indexOf('=');
      return eq >= 0 && l.slice(0, eq).trim() === key;
    });
    if (i >= 0) lines[i] = line;
    else lines.push(line);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n').replace(/\n+$/, '') + '\n');
}

const PC_HEADER = '# PC settings (the game\'S SETTINGS screen, PC tab); written by the port';
const DISPLAY_HEADER = '# Display choices (the PC tab\'s Monitor, Resolution and Refresh Rate); written by the port';
const LAUNCH_HEADER = "# The launcher's options for the next start; written by the launcher";

function readSetting(file, id) {
  const key = `Setting_PC_${id}`;
  const hit = readKV(file).find(([k]) => k === key);
  return hit ? Number(hit[1]) : null;
}

function readDisplay(paths) {
  const kv = readKV(paths.displayFile);
  const get = (k) => (kv.find(([x]) => x === k) || [])[1];
  const res = get('resolution') || '';
  const [w, h] = res.split('x').map((x) => Number(x) || 0);
  return {
    monitor: get('monitor') || '',
    resolution: w && h ? { w, h } : null,
    refresh: Number(get('refresh')) || 0,
    windowMode: readSetting(paths.settingsFile, 'WindowMode'),
    renderScale: readSetting(paths.settingsFile, 'RenderScale'),
    frameRateLimit: readSetting(paths.settingsFile, 'FrameRateLimit'),
  };
}

function writeDisplay(paths, values) {
  const pc = [];
  if (values.windowMode != null) pc.push(['Setting_PC_WindowMode', values.windowMode]);
  if (values.renderScale != null) pc.push(['Setting_PC_RenderScale', values.renderScale]);
  if (values.frameRateLimit != null) pc.push(['Setting_PC_FrameRateLimit', values.frameRateLimit]);
  if (pc.length) setKV(paths.settingsFile, pc, PC_HEADER);

  if (values.monitor != null || values.resolution !== undefined || values.refresh != null) {
    const cur = readDisplay(paths);
    const mon = values.monitor != null ? values.monitor : cur.monitor;
    const res = values.resolution !== undefined ? values.resolution : cur.resolution;
    const hz = values.refresh != null ? values.refresh : cur.refresh;
    const text = `${DISPLAY_HEADER}\nmonitor=${mon}\nresolution=${res ? `${res.w}x${res.h}` : ''}\nrefresh=${hz}\n`;
    fs.mkdirSync(path.dirname(paths.displayFile), { recursive: true });
    fs.writeFileSync(paths.displayFile, text);
  }
}

function readLaunch(paths) {
  const kv = readKV(paths.launchFile);
  const get = (k) => (kv.find(([x]) => x === k) || [])[1];
  return {
    safeMode: get('safe_mode') === '1',
    prepareShaders: get('prepare_shaders') !== '0',
    checkUpdates: get('check_updates') !== '0',
  };
}

function writeLaunch(paths, l) {
  const text = `${LAUNCH_HEADER}\nsafe_mode = ${l.safeMode ? 1 : 0}\nprepare_shaders = ${l.prepareShaders ? 1 : 0}\ncheck_updates = ${l.checkUpdates ? 1 : 0}\n`;
  fs.mkdirSync(path.dirname(paths.launchFile), { recursive: true });
  fs.writeFileSync(paths.launchFile, text);
}

module.exports = { readKV, setKV, readDisplay, writeDisplay, readLaunch, writeLaunch };

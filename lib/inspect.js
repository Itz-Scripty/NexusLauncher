// Read-only inspection helpers: saves, backups, logs, shader status, port version, PC info.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

function fmtBytes(n) {
  if (!Number.isFinite(n)) return '?';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
}

async function dirSize(dir) {
  let total = 0;
  let files = 0;
  async function walk(d) {
    let entries;
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) {
        try { total += (await fsp.stat(p)).size; files++; } catch { /* gone */ }
      }
    }
  }
  await walk(dir);
  return { bytes: total, files };
}

async function listDir(dir) {
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    const out = [];
    for (const e of entries) {
      const p = path.join(dir, e.name);
      let size = 0;
      let mtime = 0;
      try {
        const st = await fsp.stat(p);
        size = e.isFile() ? st.size : 0;
        mtime = st.mtimeMs;
      } catch {}
      out.push({ name: e.name, dir: e.isDirectory(), size, mtime });
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}

// The newest error lines of a session log.
function lastErrors(file, count = 5) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    const errs = text.split(/\r?\n/).filter((l) => l.includes('] E: ')).map((l) => l.slice(l.indexOf('] E: ') + 5).slice(0, 300));
    return errs.slice(-count);
  } catch {
    return [];
  }
}

// Sessions in the logs folder: dated folders, newest first, without the "checks" folder.
async function listLogs(logsDir) {
  const entries = await listDir(logsDir);
  const out = [];
  for (const e of entries) {
    if (!e.dir || !/^\d/.test(e.name)) continue;
    const dir = path.join(logsDir, e.name);
    const logFile = path.join(dir, 'dsport.log');
    let size = 0;
    try { size = (await fsp.stat(logFile)).size; } catch {}
    out.push({
      name: e.name,
      mtime: e.mtime,
      logSize: size,
      errors: size ? lastErrors(logFile) : [],
      hasCrash: fs.existsSync(path.join(dir, 'crash.txt')),
    });
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

// The prepared shaders: prepared.txt exists = done (the launcher's record).
async function shaderStatus(paths) {
  const status = {
    dir: paths.shaders,
    size: { bytes: 0, files: 0 },
    prepared: false,
    preparedText: '',
    pipelines: 0,
    translations: 0,
    upscalers: { dlss: false, xess: false, fsr: false, streamline: false },
  };
  const size = await dirSize(paths.shaders);
  status.size = size;
  try { status.preparedText = await fsp.readFile(path.join(paths.shaders, 'prepared.txt'), 'utf8'); status.prepared = true; } catch {}
  try { status.pipelines = (await fsp.readdir(path.join(paths.shaders, 'pipelines', 'binaries'))).length; } catch {}
  try { status.translations = (await fsp.readdir(path.join(paths.shaders, 'translations'))).length; } catch {}
  const up = path.join(paths.exeDir, 'upscalers');
  status.upscalers.dlssFile = fs.existsSync(path.join(up, 'nvngx_dlss.dll'));
  status.upscalers.dlss = status.upscalers.dlssFile && fs.existsSync(path.join(up, 'sl.dlss.dll'));
  status.upscalers.xess = fs.existsSync(path.join(up, 'libxess.dll'));
  status.upscalers.fsr = fs.existsSync(path.join(up, 'amd_fidelityfx_upscaler_vk.dll'));
  status.upscalers.streamline = fs.existsSync(path.join(up, 'sl.interposer.dll'));
  return status;
}

// The port's version from the README's first line ("Regaliant 0.1.9 - ...").
async function portVersion(exeDir) {
  for (const f of ['README.txt', 'readme.txt']) {
    try {
      const first = (await fsp.readFile(path.join(exeDir, f), 'utf8')).split(/\r?\n/)[0];
      const m = first.match(/Regaliant\s+([\d.]+)/i);
      if (m) return m[1];
    } catch {}
  }
  return null;
}

function ps(script) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 20000 }, (err, stdout) => {
      resolve(err ? '' : String(stdout).trim());
    });
  });
}

let pcCache = null;
async function pcInfo() {
  if (pcCache && Date.now() - pcCache.at < 60000) return pcCache.value;
  const [gpuRaw, cpuRaw] = await Promise.all([
    ps("Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Basic|Remote' } | Select-Object -First 1 -ExpandProperty Name"),
    ps('(Get-CimInstance Win32_Processor | Select-Object -First 1).Name'),
  ]);
  const value = {
    gpu: gpuRaw || 'Unknown graphics card',
    cpu: cpuRaw || os.cpus()[0]?.model || 'Unknown processor',
    cores: os.cpus().length,
    memory: os.totalmem(),
  };
  pcCache = { at: Date.now(), value };
  return value;
}

function diskFree(dir) {
  try {
    const st = fs.statfsSync(dir);
    return st.bavail * st.bsize;
  } catch {
    return null;
  }
}

// The newest session: its name, time, error lines and crash marker (cheap: one folder).
async function lastSession(logsDir) {
  let entries = [];
  try {
    entries = (await fsp.readdir(logsDir)).filter((n) => /^\d/.test(n)).sort();
  } catch { return null; }
  if (!entries.length) return null;
  const name = entries[entries.length - 1];
  const dir = path.join(logsDir, name);
  let mtime = 0;
  try { mtime = (await fsp.stat(dir)).mtimeMs; } catch {}
  const logFile = path.join(dir, 'dsport.log');
  let errors = [];
  try { errors = lastErrors(logFile); } catch {}
  return { name, mtime, errors, hasCrash: fs.existsSync(path.join(dir, 'crash.txt')) };
}

module.exports = { fmtBytes, dirSize, listDir, lastErrors, listLogs, lastSession, shaderStatus, portVersion, pcInfo, diskFree };

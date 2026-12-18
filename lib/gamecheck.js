// Validates a Demon's Souls PS5 game folder, mirroring crates/dsconfig/src/game.rs.
// It is a faithful subset: folder location, param.json, version, executable and module
// magic, and the data folders. Deep SELF-container checks stay with the game itself.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const VERSION = '01.007.000';
const APP_DIRS = ['PPSA01341-app0', 'PPSA01342-app0'];
const MODULES = ['libc.prx', 'libSceNpCppWebApi.prx'];
const DATA_DIRS = ['cp11demonssouls', 'levels', 'sound', 'text', 'textures', 'ui', 'movies', 'characters'];
const TESTED_EBOOT = '4a6ca8a2904d02a9ff11aebcb10379c89974cd9bff1a37e09c21a7e782447674';
const SELF_MAGIC = Buffer.from([0x4f, 0x15, 0x3d, 0x1d]);
const ELF_MAGIC = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);

const REGIONS = { PPSA01341: 'Europe', PPSA01342: 'the Americas' };

async function isFile(p) {
  try { return (await fsp.stat(p)).isFile(); } catch { return false; }
}
async function isDir(p) {
  try { return (await fsp.stat(p)).isDirectory(); } catch { return false; }
}
async function hasParam(d) {
  return isFile(path.join(d, 'sce_sys', 'param.json'));
}

async function locate(dir) {
  if (await hasParam(dir)) return dir;
  for (const a of APP_DIRS) {
    const d = path.join(dir, a);
    if (await hasParam(d)) return d;
  }
  let subs = [];
  try {
    subs = (await fsp.readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => path.join(dir, e.name))
      .sort();
  } catch {
    return null;
  }
  for (const s of subs) {
    if (await hasParam(s)) return s;
    for (const a of APP_DIRS) {
      const d = path.join(s, a);
      if (await hasParam(d)) return d;
    }
  }
  return null;
}

// What an executable file is: 'usable' (ELF or SELF container), 'encrypted', 'missing' or 'unusable'.
async function exeState(file) {
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const buf = Buffer.alloc(4);
    const { bytesRead } = await fh.read(buf, 0, 4, 0);
    if (bytesRead < 4) return { state: 'missing' };
    if (buf.equals(ELF_MAGIC)) return { state: 'usable', kind: 'ELF' };
    if (buf.equals(SELF_MAGIC)) return { state: 'usable', kind: 'SELF' };
    return { state: 'encrypted' };
  } catch {
    return { state: 'missing' };
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

async function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('data', (d) => hash.update(d));
    s.on('end', () => resolve(hash.digest('hex')));
    s.on('error', reject);
  });
}

// Checks the folder at or under `dir` (a dump folder, the application folder, or the folder above).
async function checkGameFolder(dir) {
  const result = {
    ok: false,
    input: dir,
    appDir: null,
    titleId: null,
    version: null,
    region: null,
    executable: null,
    codeDir: '',
    problems: [],
    warnings: [],
    dataDirs: { present: [], missing: [] },
  };
  try {
    const app = await locate(dir);
    if (!app) {
      result.problems.push("No Demon's Souls game files were found here. Choose the folder that holds eboot.bin and sce_sys.");
      return result;
    }
    result.appDir = app;

    let param;
    try {
      param = JSON.parse(await fsp.readFile(path.join(app, 'sce_sys', 'param.json'), 'utf8'));
    } catch (e) {
      result.problems.push(`The game's sce_sys\\param.json could not be read (${e.message}).`);
      return result;
    }
    const titleId = String(param.titleId || '').trim();
    const version = String(param.contentVersion || '').trim();
    result.titleId = titleId;
    result.version = version;
    result.region = REGIONS[titleId] || null;

    if (!(titleId.length === 9 && titleId.startsWith('PPSA0134') && /\d/.test(titleId[8]))) {
      result.problems.push(`This folder holds another game (${titleId || 'no title id'}). This port runs the PS5 game Demon's Souls (PPSA01341 or PPSA01342).`);
      return result;
    }
    if (version !== VERSION) {
      result.problems.push(`This is version ${version || 'unknown'} of the game. This port needs version ${VERSION}.`);
    }

    // The decrypted executable: in decrypted\ first (as dumps keep it), then the app folder's own.
    let codeDir = '';
    const dec = await exeState(path.join(app, 'decrypted', 'eboot.bin'));
    if (dec.state === 'usable') {
      codeDir = 'decrypted';
      result.executable = { file: 'decrypted\\eboot.bin', kind: dec.kind };
    } else {
      const own = await exeState(path.join(app, 'eboot.bin'));
      if (own.state === 'usable') {
        result.executable = { file: 'eboot.bin', kind: own.kind };
      } else if (own.state === 'encrypted' || dec.state === 'encrypted') {
        result.problems.push("The game's eboot.bin is encrypted. The port needs the decrypted eboot.bin (a plain ELF, or a SELF with decrypted segments), in the game folder or in its decrypted folder.");
      } else {
        result.problems.push("The game's eboot.bin is missing.");
      }
    }
    result.codeDir = codeDir;
    const under = (rel) => (codeDir ? path.join(codeDir, rel) : rel);

    for (const m of MODULES) {
      const st = await exeState(path.join(app, under(path.join('sce_module', m))));
      if (st.state === 'encrypted') {
        result.problems.push(`${m} is encrypted. The port needs the game's decrypted libraries in sce_module (plain ELF files, or SELFs with decrypted segments).`);
      } else if (st.state !== 'usable') {
        result.problems.push(`${m} is missing. The port needs the game's decrypted libraries in sce_module.`);
      }
    }

    for (const d of DATA_DIRS) {
      if (await isDir(path.join(app, d))) result.dataDirs.present.push(d);
      else result.dataDirs.missing.push(d);
    }
    if (result.dataDirs.missing.length) {
      result.problems.push(`The game's ${result.dataDirs.missing[0]} folder is missing. The game files are incomplete.`);
    }

    // Soft checks: never block, only inform.
    if (result.executable && result.executable.kind === 'ELF') {
      try {
        const sha = await sha256File(path.join(app, under('eboot.bin')));
        if (sha !== TESTED_EBOOT) result.warnings.push('The executable differs from the one this port was tested with. It may not work.');
      } catch { /* unreadable: the game will say */ }
    } else if (result.executable) {
      result.warnings.push('The executable is a SELF container: whether its segments are really decrypted can only be checked by the game itself.');
    }

    result.ok = result.problems.length === 0;
    return result;
  } catch (e) {
    result.problems.push(`The check failed: ${e.message}`);
    return result;
  }
}

module.exports = { checkGameFolder, VERSION, DATA_DIRS, MODULES, REGIONS };

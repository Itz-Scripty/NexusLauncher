// Smoke test of the plain-Node parts (no Electron needed): node test/smoke.js
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { checkGameFolder } = require('../lib/gamecheck');
const { readDisplay, writeDisplay } = require('../lib/settings');
const inspect = require('../lib/inspect');

(async () => {
  // the real installed game folder
  const g = await checkGameFolder('C:\\Program Files (x86)\\DODI-Repacks\\Demons Souls\\game');
  assert.equal(g.ok, true, JSON.stringify(g.problems));
  console.log('real game ok:', g.titleId, g.version, g.region, JSON.stringify(g.executable));
  console.log('  warnings:', g.warnings);

  // a random folder is refused nicely
  const bad = await checkGameFolder(os.tmpdir());
  assert.equal(bad.ok, false);
  console.log('random folder refused:', bad.problems[0]);

  // a synthetic good game folder
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-test-'));
  const app = path.join(tmp, 'PPSA01341-app0');
  fs.mkdirSync(path.join(app, 'sce_sys'), { recursive: true });
  fs.writeFileSync(path.join(app, 'sce_sys', 'param.json'), JSON.stringify({ titleId: 'PPSA01341', contentVersion: '01.007.000' }));
  for (const d of ['cp11demonssouls', 'levels', 'sound', 'text', 'textures', 'ui', 'movies', 'characters']) fs.mkdirSync(path.join(app, d), { recursive: true });
  fs.mkdirSync(path.join(app, 'sce_module'), { recursive: true });
  const elf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0]);
  fs.writeFileSync(path.join(app, 'eboot.bin'), elf);
  for (const m of ['libc.prx', 'libSceNpCppWebApi.prx']) fs.writeFileSync(path.join(app, 'sce_module', m), elf);
  const ok = await checkGameFolder(tmp);
  assert.equal(ok.ok, true, JSON.stringify(ok.problems));
  console.log('synthetic game ok:', ok.appDir);

  // wrong version + missing data folder
  fs.writeFileSync(path.join(app, 'sce_sys', 'param.json'), JSON.stringify({ titleId: 'PPSA01341', contentVersion: '01.006.000' }));
  fs.rmdirSync(path.join(app, 'ui'));
  const bad2 = await checkGameFolder(tmp);
  assert.equal(bad2.ok, false);
  console.log('broken game:', bad2.problems);

  // settings round-trip
  const p2 = { settingsFile: path.join(tmp, 'pcsettings.txt'), displayFile: path.join(tmp, 'display.txt') };
  writeDisplay(p2, { windowMode: 2, renderScale: 6, frameRateLimit: 0, monitor: '', resolution: { w: 1920, h: 1080 }, refresh: 120 });
  const d = readDisplay(p2);
  assert.equal(d.windowMode, 2); assert.equal(d.renderScale, 6); assert.equal(d.frameRateLimit, 0);
  assert.deepEqual(d.resolution, { w: 1920, h: 1080 }); assert.equal(d.refresh, 120);
  writeDisplay(p2, { frameRateLimit: 1 });
  assert.equal(readDisplay(p2).windowMode, 2, 'other keys kept');
  console.log('settings round-trip ok');
  console.log(fs.readFileSync(p2.settingsFile, 'utf8').trim());
  console.log(fs.readFileSync(p2.displayFile, 'utf8').trim());

  // inspection against the real install
  const paths = require('../lib/paths').resolveRegaliantPaths('C:\\Program Files (x86)\\DODI-Repacks\\Demons Souls');
  const sh = await inspect.shaderStatus(paths);
  console.log('shaders:', sh.prepared ? 'prepared' : 'not prepared', sh.size, 'pipelines:', sh.pipelines, 'upscalers:', sh.upscalers);
  const logs = await inspect.listLogs(paths.logs);
  console.log('sessions:', logs.map((l) => `${l.name} ${new Date(l.mtime).toISOString()} errs=${l.errors.length}`));
  const pc = await inspect.pcInfo();
  console.log('pc:', pc.gpu, '/', pc.cpu, '/', pc.cores, 'threads');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('ALL OK');
})().catch((e) => { console.error(e); process.exit(1); });

// Runs the real preparation for a short while, then stops it: node test/prepare-run.js
const path = require('path');
const { Preparation } = require('../lib/prepare');
const { resolveRegaliantPaths } = require('../lib/paths');
const inspect = require('../lib/inspect');

const install = 'C:\\Program Files (x86)\\DODI-Repacks\\Demons Souls';

(async () => {
  const p = resolveRegaliantPaths(install);
  const version = await inspect.portVersion(install);
  const prep = new Preparation({
    exePath: path.join(install, 'regaliant.exe'),
    exeDir: install,
    shadersDir: p.shaders,
    cacheDir: p.cache,
    version,
  });
  let lastLine = '';
  prep.on('state', (s) => {
    let line = '';
    if (s.state === 'running' || s.state === 'stopping') {
      line = `[step ${s.stepIndex + 1}/${s.stepCount}] ${s.label}${s.progress ? ` · ${s.progress.done}/${s.progress.total} (${(s.progress.frac * 100).toFixed(0)}%)` : ''}`;
    } else {
      line = `[state] ${s.state} ${s.message || ''}`;
    }
    if (line !== lastLine) { lastLine = line; console.log(new Date().toISOString().slice(11, 19), line); }
  });
  prep.on('finished', (s) => {
    console.log('FINISHED:', s.state, '-', s.message);
    process.exit(s.state === 'stopped' ? 0 : 1);
  });
  console.log('version:', version, '· steps:', prep.steps.length);
  prep.start();
  setTimeout(() => { console.log('--- asking to stop after 75 s ---'); prep.stop(); }, 75000);
  setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 300000);
})();

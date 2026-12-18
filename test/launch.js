// Launch test: starts regaliant.exe the way Nexus does, kills it after a few seconds,
// and checks that a new session log appeared. Run: node test/launch.js
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { resolveRegaliantPaths } = require('../lib/paths');

const install = 'C:\\Program Files (x86)\\DODI-Repacks\\Demons Souls';
const exe = path.join(install, 'regaliant.exe');
const p = resolveRegaliantPaths(install);

const before = new Set(fs.existsSync(p.logs) ? fs.readdirSync(p.logs).filter((n) => /^\d/.test(n)) : []);

const child = spawn(exe, [], {
  cwd: install,
  env: { ...process.env, DSPORT_CACHE: p.cache },
  stdio: 'ignore',
  windowsHide: false,
});
console.log('spawned pid', child.pid);

let exited = false;
child.on('exit', (code) => { exited = true; console.log('game exited by itself, code', code); });

setTimeout(() => {
  console.log('killing the tree after 10 s...');
  const k = spawn('taskkill.exe', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  k.on('exit', () => {
    setTimeout(() => {
      const after = fs.existsSync(p.logs) ? fs.readdirSync(p.logs).filter((n) => /^\d/.test(n)) : [];
      const fresh = after.filter((n) => !before.has(n));
      console.log('new session folders:', fresh);
      if (!fresh.length) { console.error('NO NEW SESSION - launch test failed'); process.exit(1); }
      const log = path.join(p.logs, fresh[fresh.length - 1], 'dsport.log');
      const head = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split(/\r?\n/).slice(0, 4).join('\n') : '(no dsport.log)';
      console.log('--- head of the new log ---');
      console.log(head);
      console.log('LAUNCH OK');
      process.exit(0);
    }, 1500);
  });
}, 10000);

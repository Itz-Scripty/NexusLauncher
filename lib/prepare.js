// Drives the port's shader preparation: the same steps the original launcher runs.
//   0.1.x: --pb-check write/read, --prepare-play newgame, --precompile-all, --prepare-play tour x3
//   0.2.x: a single --native-prepare
// Progress comes from prepare-progress.txt ("<done> <total> <wdone> <wtotal> [<c> <all>]").
const { spawn, spawnSync } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const LEVEL_PARTS = 3;
const STALL_MS = 15 * 60 * 1000; // the original launcher's no-progress backstop
const STOP_GRACE_MS = 90 * 1000;

function prepareThreads(memGB, threads) {
  const byMem = Math.max(2, Math.floor((memGB - 6) / 1.5));
  return Math.min(Math.max(2, Math.min(threads - 2, byMem)), 12);
}
function computeThreads(memGB, threads) {
  const byMem = Math.max(2, Math.floor((memGB - 4) / 0.75));
  return Math.min(Math.max(2, Math.min(threads - 1, byMem)), 32);
}

function majorMinor(version) {
  const m = /^(\d+)\.(\d+)/.exec(version || '0.1');
  return m ? [Number(m[1]), Number(m[2])] : [0, 1];
}

function stepsFor(version) {
  const [major, minor] = majorMinor(version);
  if (major > 0 || minor >= 2) {
    return [{ id: 'native', label: 'Compiling the shaders from the game\u2019s files', args: ['--native-prepare'] }];
  }
  const memGB = os.totalmem() / (1 << 30);
  const threads = os.cpus().length;
  const prep = prepareThreads(memGB, threads);
  const comp = computeThreads(memGB, threads);
  const steps = [
    { id: 'check-write', label: 'Checking that this PC keeps prepared shaders between sessions', args: ['--pb-check', 'write'], check: true },
    { id: 'check-read', label: 'Reading the check back', args: ['--pb-check', 'read'], check: true },
    { id: 'newgame', label: 'The game plays a new game in the background', args: ['--prepare-play', 'newgame', '--seconds', String(4 * 3600), '--prepare-threads', String(prep)] },
    { id: 'compute', label: 'Compiling the compute shaders', args: ['--precompile-all', String(comp)] },
  ];
  for (let i = 1; i <= LEVEL_PARTS; i++) {
    steps.push({
      id: `levels-${i}`,
      label: `The game visits its levels in the background, part ${i} of ${LEVEL_PARTS}`,
      args: ['--prepare-play', 'tour', '--seconds', String(8 * 3600), '--prepare-threads', String(prep), '--prepare-chunk', `${i}/${LEVEL_PARTS}`],
    });
  }
  return steps;
}

function exitReason(code) {
  switch (code) {
    case 3: return 'the game could not use its game files';
    case 4: return 'stopped';
    case 5: return 'no graphics card the game can use was found';
    case 6: return 'the graphics card stopped responding';
    case 7: return 'Windows ran out of memory';
    case 8: return 'the game could not set itself up at its start';
    default: return `the step ended with code ${code}`;
  }
}

class Preparation extends EventEmitter {
  constructor({ exePath, exeDir, shadersDir, cacheDir, version }) {
    super();
    this.exePath = exePath;
    this.exeDir = exeDir;
    this.shadersDir = shadersDir;
    this.cacheDir = cacheDir;
    this.steps = stepsFor(version);
    this.progressFile = path.join(shadersDir, 'prepare-progress.txt');
    this.state = 'idle';
    this.stepIndex = 0;
    this.attempts = 0;
    this.child = null;
    this.timer = null;
    this.stepStartedAt = 0;
    this.startedAt = 0;
    this.lastProgress = '';
    this.lastProgressAt = 0;
    this.stopTimer = null;
    this.message = '';
    this.progress = null;
  }

  snapshot() {
    return {
      state: this.state,
      stepIndex: this.stepIndex,
      stepCount: this.steps.length,
      labels: this.steps.map((s) => s.label),
      label: this.steps[this.stepIndex] ? this.steps[this.stepIndex].label : '',
      stepStartedAt: this.stepStartedAt,
      startedAt: this.startedAt,
      progress: this.progress,
      message: this.message,
    };
  }

  emitState() {
    this.emit('state', this.snapshot());
  }

  start() {
    if (this.state === 'running' || this.state === 'stopping') return false;
    this.state = 'running';
    this.startedAt = Date.now();
    this.attempts = 0;
    this.message = '';
    this.beginStep(0);
    return true;
  }

  beginStep(i) {
    this.stepIndex = i;
    const step = this.steps[i];
    this.attempts += 1;
    this.progress = null;
    this.lastProgress = '';
    this.lastProgressAt = Date.now();
    // fresh progress file for this step (the resume record is the game's: kept)
    for (const f of [this.progressFile, this.progressFile + '.stop', this.progressFile + '.health']) {
      try { fs.unlinkSync(f); } catch {}
    }
    const args = [...step.args, '--progress', this.progressFile];
    this.child = spawn(this.exePath, args, {
      cwd: this.exeDir,
      env: { ...process.env, DSPORT_CACHE: this.cacheDir },
      windowsHide: true,
      stdio: 'ignore',
    });
    this.stepStartedAt = Date.now();
    this.emitState();
    this.child.on('exit', (code) => this.onStepExit(code == null ? -1 : code));
    this.child.on('error', (e) => {
      this.message = `The game\u2019s program could not be started: ${e.message}`;
      this.finish('error');
    });
    this.timer = setInterval(() => this.readProgress(), 1000);
  }

  readProgress() {
    if (!this.child) return;
    let text = '';
    try { text = fs.readFileSync(this.progressFile, 'utf8'); } catch { return; }
    if (text !== this.lastProgress) {
      this.lastProgress = text;
      this.lastProgressAt = Date.now();
    } else if (Date.now() - this.lastProgressAt > STALL_MS) {
      this.message = `The step made no progress for ${Math.round(STALL_MS / 60000)} minutes and was ended.`;
      this.killStep();
      return;
    }
    const nums = text.split(/\s+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n));
    if (nums.length < 4) return;
    const [done, total, wdone, wtotal, cMade, cAll] = nums;
    const frac = wtotal > 0 ? Math.min(1, wdone / wtotal) : 0;
    const elapsed = (Date.now() - this.stepStartedAt) / 1000;
    const eta = frac > 0.02 ? Math.max(1, Math.round((elapsed * (1 - frac)) / frac)) : null;
    this.progress = { done, total, frac, compute: cAll > 0 ? [cMade, cAll] : null, eta };
    this.emitState();
  }

  onStepExit(code) {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.child = null;
    if (this.stopTimer) { clearTimeout(this.stopTimer); this.stopTimer = null; }
    try { fs.unlinkSync(this.progressFile + '.stop'); } catch {}
    if (this.state === 'stopping') {
      this.message = 'Preparation stopped. The next one goes on from the step it stopped in.';
      this.finish('stopped');
      return;
    }
    if (code === 0) {
      this.attempts = 0;
      if (this.stepIndex + 1 < this.steps.length) {
        this.beginStep(this.stepIndex + 1);
      } else {
        this.message = 'The shaders are prepared.';
        this.finish('done');
      }
      return;
    }
    const step = this.steps[this.stepIndex];
    if (step.check) {
      this.message = 'This PC\u2019s graphics driver does not keep prepared shaders from one session to the next, so preparing them cannot help here. The game compiles each shader the first time it needs it.';
      this.finish('error');
      return;
    }
    if (this.attempts < 3) {
      this.message = `${step.label}: ${exitReason(code)}. Trying again (${this.attempts + 1} of 3)\u2026`;
      this.emitState();
      setTimeout(() => { if (this.state === 'running') this.beginStep(this.stepIndex); }, 1500);
      return;
    }
    this.message = `Preparation stopped: ${exitReason(code)}. Open logs for the game\u2019s own reason.`;
    this.finish('error');
  }

  stop() {
    if (this.state !== 'running') return;
    this.state = 'stopping';
    this.message = 'Stopping after the shaders being compiled now\u2026';
    try { fs.writeFileSync(this.progressFile + '.stop', 'stop\n'); } catch {}
    this.stopTimer = setTimeout(() => { if (this.child) this.killStep(); }, STOP_GRACE_MS);
    this.emitState();
  }

  killStep() {
    if (!this.child) return;
    const c = this.child;
    this.child = null;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    spawnSync('taskkill.exe', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
    // The stop request is over, and compiles in flight would be taken for driver crashes later.
    try { fs.unlinkSync(this.progressFile + '.stop'); } catch {}
    try {
      const dir = path.join(this.shadersDir, 'pipelines', 'inflight');
      for (const f of fs.readdirSync(dir)) {
        if (/^inflight-.*\.bin$/.test(f)) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
      }
    } catch {}
    this.message = 'The preparation was ended after waiting for the shaders being compiled. It goes on from here next time.';
    this.finish('stopped');
  }

  finish(state) {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.stopTimer) { clearTimeout(this.stopTimer); this.stopTimer = null; }
    this.state = state;
    this.emitState();
    this.emit('finished', this.snapshot());
  }

  isBusy() {
    return this.state === 'running' || this.state === 'stopping';
  }
}

module.exports = { Preparation, stepsFor, prepareThreads, computeThreads };

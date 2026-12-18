// Resolves every path the Regaliant port uses, mirroring crates/dsconfig/src/paths.rs.
// Installed layout: settings in %APPDATA%\Regaliant, logs/shaders in %LOCALAPPDATA%\Regaliant.
// Portable layout (portable.txt beside regaliant.exe): everything in <exe>\user.
const fs = require('fs');
const path = require('path');

const APP_FOLDER = 'Regaliant';

function readCachePointer(userDir) {
  try {
    const text = fs.readFileSync(path.join(userDir, 'cache-folder.txt'), 'utf8').replace(/^\uFEFF/, '');
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      if (line.slice(0, eq).trim().toLowerCase() !== 'folder') continue;
      const value = line.slice(eq + 1).trim().replace(/^"|"$/g, '').trim();
      if (!value) return null;
      return path.join(value, APP_FOLDER);
    }
  } catch { /* no pointer file */ }
  return null;
}

function resolveRegaliantPaths(installDir) {
  const exeDir = installDir;
  const appData = process.env.APPDATA || '';
  const localAppData = process.env.LOCALAPPDATA || '';

  if (exeDir && fs.existsSync(path.join(exeDir, 'portable.txt'))) {
    const user = path.join(exeDir, 'user');
    return {
      layout: 'portable',
      exeDir,
      user,
      cache: user,
      gameFile: path.join(user, 'game.txt'),
      launchFile: path.join(user, 'launch.txt'),
      settingsFile: path.join(user, 'pcsettings.txt'),
      displayFile: path.join(user, 'display.txt'),
      controlsFile: path.join(user, 'controls.txt'),
      saves: path.join(user, 'saves'),
      saveBackups: path.join(user, 'save-backups'),
      saveFolderRecord: path.join(user, 'save-folder.txt'),
      logs: path.join(user, 'logs'),
      checkLogs: path.join(user, 'logs'),
      shaders: path.join(user, 'shaders'),
      runtime: path.join(user, 'runtime'),
      runningMarker: path.join(user, 'running.txt'),
      diagnosticsFile: path.join(user, 'diagnostics.txt'),
    };
  }

  const user = path.join(appData, APP_FOLDER);
  const cache = readCachePointer(user) || path.join(localAppData, APP_FOLDER);
  return {
    layout: 'installed',
    exeDir,
    user,
    cache,
    gameFile: path.join(user, 'game.txt'),
    launchFile: path.join(user, 'launch.txt'),
    settingsFile: path.join(user, 'pcsettings.txt'),
    displayFile: path.join(user, 'display.txt'),
    controlsFile: path.join(user, 'controls.txt'),
    saves: path.join(user, 'saves'),
    saveBackups: path.join(user, 'save-backups'),
    saveFolderRecord: path.join(user, 'save-folder.txt'),
    logs: path.join(cache, 'logs'),
    checkLogs: path.join(cache, 'logs', 'checks'),
    shaders: path.join(cache, 'shaders'),
    runtime: path.join(cache, 'runtime'),
    runningMarker: path.join(cache, 'running.txt'),
    diagnosticsFile: path.join(user, 'diagnostics.txt'),
  };
}

module.exports = { resolveRegaliantPaths, APP_FOLDER };

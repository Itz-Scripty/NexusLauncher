// Downloads NVIDIA's DLSS file from NVIDIA's own DLSS SDK on GitHub, checks it, and puts it in
// the upscalers folder. Same file, size and SHA-256 the original launcher uses.
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const path = require('path');

const FILE = 'nvngx_dlss.dll';
const URL = 'https://raw.githubusercontent.com/NVIDIA/DLSS/v310.9.16/lib/Windows_x86_64/rel/nvngx_dlss.dll';
const LICENSE = 'https://github.com/NVIDIA/DLSS/blob/v310.9.16/LICENSE.txt';
const SIZE = 58956912;
const SHA256 = 'd00b5b0ab29c3ca101b70c3a5ecb3a01b7ef33766a3383a28a18623083e6123e';

function get(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'NexusLauncher' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 5) {
        res.resume();
        resolve(get(res.headers.location, redirects + 1));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`the server answered ${res.statusCode}`));
        return;
      }
      resolve(res);
    }).on('error', reject);
  });
}

// onProgress(received, total)
async function downloadDlss(upscalersDir, onProgress) {
  fs.mkdirSync(upscalersDir, { recursive: true });
  const final = path.join(upscalersDir, FILE);
  if (fs.existsSync(final)) return { ok: true, already: true };
  const part = final + '.part';
  const res = await get(URL);
  const total = Number(res.headers['content-length']) || SIZE;
  const hash = crypto.createHash('sha256');
  let received = 0;
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(part);
    res.on('data', (chunk) => {
      received += chunk.length;
      hash.update(chunk);
      onProgress && onProgress(received, total);
    });
    res.pipe(out);
    out.on('finish', resolve);
    out.on('error', reject);
    res.on('error', reject);
  });
  const sha = hash.digest('hex');
  if (received !== SIZE || sha !== SHA256) {
    try { fs.unlinkSync(part); } catch {}
    return { ok: false, error: `The download is not NVIDIA's file as released (got ${received} bytes, sha ${sha.slice(0, 12)}\u2026).` };
  }
  fs.renameSync(part, final);
  return { ok: true };
}

module.exports = { downloadDlss, FILE, URL, LICENSE, SIZE, SHA256 };

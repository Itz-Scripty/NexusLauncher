// Renders assets/emblem.svg to assets/icon.png at 512x512 with Electron.
// Run: npx electron assets/render-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, 'emblem.svg'), 'utf8');
  const html = `<html><body style="margin:0;background:transparent"><div style="width:512px;height:512px">${svg}</div></body></html>`;
  const win = new BrowserWindow({
    width: 512, height: 512, show: true, frame: false, transparent: true,
    backgroundColor: '#00000000', resizable: false,
  });
  await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
  await new Promise((r) => setTimeout(r, 900));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(__dirname, 'icon.png'), img.toPNG());
  console.log('icon.png written');
  app.quit();
});

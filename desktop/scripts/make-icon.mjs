/**
 * The app's icon: Rei's face, cut from the game's own picture as the page cuts its tab icon
 * (public/js/icon.js), so no copy of it is kept with the source. Run by Electron before the app is packed:
 * it draws the face in a window that is never shown and writes build/icon.png, which electron-builder turns
 * into the .exe's icon.
 */
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(process.env.GOS_SITE_DIR || path.join(HERE, '..', '..', 'dist'));
const FACE = path.join(SITE, 'g', 'face1024', 'rei1b.webp');
const CROP = { x: 120, y: 125, size: 230 };      // as in public/js/icon.js: from the fringe to the chin
const SIZE = 256;
const OUT = path.join(HERE, '..', 'build', 'icon.png');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  try {
    if (!fs.existsSync(path.join(SITE, 'site.json'))) {
      throw new Error(`No static copy at ${SITE}. Run "npm run build:pages" in the folder above first.`);
    }
    const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true, webSecurity: false } });
    await win.loadURL('about:blank');
    const data = await win.webContents.executeJavaScript(`(async () => {
      const img = new Image();
      img.src = ${JSON.stringify(pathToFileURL(FACE).href)};
      await img.decode();
      const c = document.createElement('canvas');
      c.width = ${SIZE};
      c.height = ${SIZE};
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, ${CROP.x}, ${CROP.y}, ${CROP.size}, ${CROP.size}, 0, 0, ${SIZE}, ${SIZE});
      return c.toDataURL('image/png');
    })()`);
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, Buffer.from(data.split(',')[1], 'base64'));
    console.log(`[make-icon] ${OUT}`);
    app.exit(0);
  } catch (err) {
    console.error(`[make-icon] ${err.message}`);
    app.exit(1);
  }
});

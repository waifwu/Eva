/**
 * The app's icon: Rei's face, cut from the game's own picture as the page cuts its tab icon
 * (public/js/icon.js), so no copy of it is kept with the source. Run by Electron before the app is packed:
 * it draws the face in a window that is never shown and writes build/icon.png, which electron-builder turns
 * into the .exe's icon.
 *
 * It writes the Android app's icon as well (android/): the same face with more of the picture around it,
 * since a phone cuts its icons to a shape of its own and shows only the middle two thirds of the picture.
 *
 * And the Mac app's (build/icon-mac.png): the face in the rounded square a Mac's icons are, with the clear
 * edge around it that they have, at the 1024 px a Mac asks for.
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
// Apple's measure for a Mac icon: a rounded square of 824 px in the middle of 1024
const MAC = { size: 1024, inset: 100, radius: 185, out: path.join(HERE, '..', 'build', 'icon-mac.png') };
// The face in the middle two thirds: the same middle, half as wide again. 432 is the picture's size on the
// sharpest screens (108 dp at four pixels a dp).
const ANDROID = {
  crop: { x: CROP.x - CROP.size / 4, y: CROP.y - CROP.size / 4, size: CROP.size * 1.5 },
  size: 432,
  out: path.join(HERE, '..', '..', 'android', 'app', 'src', 'main', 'res', 'drawable-nodpi', 'ic_launcher_foreground.png'),
};

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  try {
    if (!fs.existsSync(path.join(SITE, 'site.json'))) {
      throw new Error(`No static copy at ${SITE}. Run "npm run build:pages" in the folder above first.`);
    }
    const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true, webSecurity: false } });
    await win.loadURL('about:blank');
    // `inset` and `radius`: the picture is drawn that far in from the edge, its corners rounded that much
    const cut = (crop, size, inset = 0, radius = 0) => win.webContents.executeJavaScript(`(async () => {
      const img = new Image();
      img.src = ${JSON.stringify(pathToFileURL(FACE).href)};
      await img.decode();
      const c = document.createElement('canvas');
      c.width = ${size};
      c.height = ${size};
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      if (${radius}) {
        g.beginPath();
        g.roundRect(${inset}, ${inset}, ${size - 2 * inset}, ${size - 2 * inset}, ${radius});
        g.clip();
      }
      g.drawImage(img, ${crop.x}, ${crop.y}, ${crop.size}, ${crop.size}, ${inset}, ${inset}, ${size - 2 * inset}, ${size - 2 * inset});
      return c.toDataURL('image/png');
    })()`);
    const write = async (out, crop, size, inset, radius) => {
      const data = await cut(crop, size, inset, radius);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
      console.log(`[make-icon] ${out}`);
    };
    await write(OUT, CROP, SIZE);
    await write(ANDROID.out, ANDROID.crop, ANDROID.size);
    await write(MAC.out, CROP, MAC.size, MAC.inset, MAC.radius);
    app.exit(0);
  } catch (err) {
    console.error(`[make-icon] ${err.message}`);
    app.exit(1);
  }
});

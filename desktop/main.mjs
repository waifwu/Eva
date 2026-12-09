/**
 * The port as a desktop app, for Windows and for the Mac: a window on the same page the site serves, with the game's files inside the
 * app, so it plays without a connection. The page is the static copy (`npm run build:pages` in the folder
 * above): nothing of it is changed here, the app only answers its requests from the disk.
 *
 * The page is served at gos://app/, an address of the app's own. It must stay that address for good: the
 * saves, the settings and the album are in the page's localStorage, which a browser keeps per address.
 */
import { app, BrowserWindow, Menu, protocol, screen, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Updater } from './updater.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEME = 'gos';
const ORIGIN = `${SCHEME}://app`;
const APP_ID = 'date.ayanami.gos';
const SITE_URL = 'https://ayanami.date';
const REPO_URL = 'https://github.com/waifwu/Eva';
const MAC = process.platform === 'darwin';
// The static copy: beside the app's own files once installed, the folder build:pages writes before that.
const SITE = app.isPackaged
  ? path.join(process.resourcesPath, 'site')
  : path.resolve(process.env.GOS_SITE_DIR || path.join(HERE, '..', 'dist'));
// The game's window is 1024 x 666; the page enlarges it to fill the window it is given.
const GAME = { w: 1024, h: 666 };

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

// Before the app is ready: the address behaves as a web address does (its own origin and storage, fetch,
// module scripts) and its sound and films are sent in parts as they play.
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

const plain = (status, text, headers = {}) => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers } });

/** The part of a file a Range header asks for, as { start, end }; null for a header that asks for none of it. */
function rangeOf(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return null;
  let start;
  let end;
  if (!m[1]) {                                   // the last n bytes
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  return start <= end && start < size ? { start, end } : null;
}

/**
 * A file of the static copy for a request to gos://app/. A file that is not there is a real 404: the page
 * tells a static copy from the port's own server by whether /site.json comes, and must never be handed the
 * start page in a missing file's place.
 */
async function serve(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405, 'Method not allowed', { allow: 'GET, HEAD' });
  let url;
  let rel;
  try {
    url = new URL(request.url);
    rel = decodeURIComponent(url.pathname);
  } catch {
    return plain(400, 'Bad request');
  }
  if (url.host !== 'app' || rel.includes('\0') || rel.includes('\\')) return plain(404, 'Not found');
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(SITE, `.${rel}`);
  if (!file.startsWith(SITE + path.sep)) return plain(404, 'Not found');
  let stat;
  try {
    stat = await fs.promises.stat(file);
  } catch {
    return plain(404, 'Not found');
  }
  if (!stat.isFile()) return plain(404, 'Not found');

  const headers = {
    'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
  };
  const wanted = request.headers.get('range');
  let part = null;
  if (wanted) {
    part = rangeOf(wanted, stat.size);
    if (!part) return plain(416, 'Range not satisfiable', { 'content-range': `bytes */${stat.size}` });
    headers['content-range'] = `bytes ${part.start}-${part.end}/${stat.size}`;
  }
  const length = part ? part.end - part.start + 1 : stat.size;
  headers['content-length'] = String(length);
  const status = part ? 206 : 200;
  if (request.method === 'HEAD' || length === 0) return new Response(null, { status, headers });
  const stream = fs.createReadStream(file, part || undefined);
  return new Response(Readable.toWeb(stream), { status, headers });
}

/** An address outside the app: only a web page, and in the system's browser, never in the game's window. */
function openOutside(address) {
  try {
    const u = new URL(address);
    if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.href);
  } catch { /* not an address */ }
}

let win = null;
let updater = null;

function buildMenu() {
  const full = () => { if (win) win.setFullScreen(!win.isFullScreen()); };
  // On a Mac the first menu is the app's own (About, Hide, Quit), which every Mac app has, and the keys
  // are the Mac's.
  const template = [
    ...(MAC ? [{ role: 'appMenu' }] : []),
    {
      label: MAC ? 'Game' : '&Game',
      submenu: MAC
        ? [{ label: 'Full Screen', accelerator: 'Ctrl+Cmd+F', click: full }]
        : [
          { label: 'Full Screen', accelerator: 'F11', click: full },
          { type: 'separator' },
          { label: 'Exit', accelerator: 'Alt+F4', click: () => app.quit() },
        ],
    },
    ...(MAC ? [{ role: 'windowMenu' }] : []),
    {
      ...(MAC ? { role: 'help' } : { label: '&Help' }),
      submenu: [
        updater.menuItem(),
        { label: `Version ${app.getVersion()}`, enabled: false },
        { type: 'separator' },
        { label: 'Play in a Browser (ayanami.date)', click: () => openOutside(SITE_URL) },
        { label: 'Source on GitHub', click: () => openOutside(REPO_URL) },
      ],
    },
  ];
  if (!app.isPackaged) {
    template.push({ label: MAC ? 'Develop' : '&Develop', submenu: [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }] });
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  // As large as the game's window twice over, or what the screen has room for
  const area = screen.getPrimaryDisplay().workAreaSize;
  const scale = Math.max(1, Math.min(2, Math.floor(Math.min((area.width - 80) / GAME.w, (area.height - 160) / GAME.h) * 4) / 4));
  win = new BrowserWindow({
    width: Math.round(GAME.w * scale),
    height: Math.round(GAME.h * scale),
    minWidth: 512,
    minHeight: 333,
    useContentSize: true,
    show: false,
    backgroundColor: '#000000',
    title: app.getName(),
    icon: app.isPackaged ? undefined : path.join(HERE, 'build', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      // the page's own rule stays: sound starts with the click on Start
    },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });
  // The menu bar is part of the window, not of the game's picture: away while the window fills the screen
  win.on('enter-full-screen', () => win.setMenuBarVisibility(false));
  win.on('leave-full-screen', () => win.setMenuBarVisibility(true));
  win.on('page-title-updated', (ev) => ev.preventDefault());

  const wc = win.webContents;
  // The window shows the game and nothing else: a link out of it opens in the system's browser
  wc.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  wc.on('will-navigate', (ev, url) => {
    if (!url.startsWith(`${ORIGIN}/`)) {
      ev.preventDefault();
      openOutside(url);
    }
  });
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
  win.loadURL(`${ORIGIN}/`);
  return win;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId(APP_ID);
  // How the page knows it is in the app, which has no Download tab (public/js/site.js, inApp)
  app.userAgentFallback = `${app.userAgentFallback} GirlfriendOfSteelApp/${app.getVersion()}`;
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on('window-all-closed', () => app.quit());
  // nothing is ever opened but the game's own window
  app.on('web-contents-created', (ev, contents) => {
    contents.on('will-attach-webview', (e) => e.preventDefault());
  });

  app.whenReady().then(async () => {
    protocol.handle(SCHEME, serve);
    // The page asks for nothing but the full screen; everything else a page can ask for is refused
    const allowed = new Set(['fullscreen']);
    session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(allowed.has(permission)));
    session.defaultSession.setPermissionCheckHandler((wc, permission) => allowed.has(permission));

    updater = new Updater({ window: () => win, rebuildMenu: buildMenu, releases: `${REPO_URL}/releases`, open: openOutside });
    buildMenu();
    createWindow();
    updater.start();

    // Development only: a script that drives the window, for checking the app without a hand on it
    if (!app.isPackaged && process.env.GOS_DRIVE) {
      const { default: drive } = await import(path.resolve(process.env.GOS_DRIVE));
      drive({ app, win, updater, serve });
    }
  });
}

/**
 * The app's own updates. It asks GitHub for the newest release of the app a few seconds after it starts and
 * every few hours after that, downloads a newer one while the game goes on, and installs it when the app
 * is closed. Nothing is put in front of the game for that: the Help menu's item says where things stand,
 * the taskbar shows the download, and a notice says when it is ready.
 *
 * Help > Check for Updates asks at once and answers in a window: up to date, could not ask, or the new
 * version, which can then be installed with a restart there and then.
 *
 * Where the releases are is not written here: electron-builder puts it beside the app as it packs it
 * (app-update.yml, from `publish` in electron-builder.yml).
 *
 * On a Mac the app does not replace itself. macOS lets an app do that only if it is signed with an Apple
 * developer's certificate, which this one is not. So there it only asks which release is the newest and,
 * if that is newer, says so: the Help menu's item then downloads the new disk image in the browser, and
 * the player puts it in place of the old app (checkMac).
 */
import { app, dialog, net, Notification } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import electronUpdater from 'electron-updater';

const { autoUpdater } = electronUpdater;

const FIRST_CHECK_MS = 5000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const LOG_MAX_BYTES = 256 * 1024;
const MAC = process.platform === 'darwin';
/** The Mac app's file, under the same name in every release (electron-builder.yml, dmg). */
const MAC_FILE = 'GirlfriendOfSteel.dmg';

/** True where version `a` (1.2.3) is later than `b`. */
export function newer(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  if ([...x, ...y].some((n) => !Number.isInteger(n))) return false; // not a version this can read
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

/** What the updater did, in a file beside the saves: the first thing to read when an update will not come. */
function fileLog() {
  const file = path.join(app.getPath('userData'), 'updater.log');
  try {
    if (fs.statSync(file).size > LOG_MAX_BYTES) fs.rmSync(file);
  } catch { /* none yet */ }
  const line = (level) => (...parts) => {
    const text = parts.map((p) => (p instanceof Error ? p.stack || p.message : typeof p === 'string' ? p : JSON.stringify(p))).join(' ');
    fs.appendFile(file, `${new Date().toISOString()} ${level} ${text}\n`, () => {});
  };
  return { info: line('info'), warn: line('warn'), error: line('error'), debug: () => {} };
}

export class Updater {
  /**
   * `window()` gives the game's window or null; `rebuildMenu()` draws the menu again with menuItem().
   * `releases` is the address of the project's releases and `open(address)` opens one in the browser: the
   * Mac's way (checkMac).
   */
  constructor({ window, rebuildMenu, releases, open }) {
    this.window = window;
    this.rebuildMenu = rebuildMenu;
    this.releases = releases;
    this.open = open;
    this.told = null;           // the version a notice was shown for (Mac), so it is shown once
    // 'idle' | 'checking' | 'downloading' | 'ready', and on a Mac 'available': there to be downloaded
    this.state = 'idle';
    this.version = null;        // the newer version, once one is found
    this.percent = 0;
    this.asked = false;         // this check was asked for from the menu, so it is answered in a window
    this.step = -1;
    // An app run from its folder has no releases to ask for, unless a feed is named to try the updater on
    this.devFeed = !app.isPackaged ? process.env.GOS_UPDATE_FEED || null : null;
    this.enabled = app.isPackaged || !!this.devFeed;
  }

  start() {
    if (!this.enabled) return;
    if (MAC) {
      this.log = fileLog();
      setTimeout(() => this.check(false), FIRST_CHECK_MS);
      setInterval(() => this.check(false), CHECK_EVERY_MS).unref?.();
      return;
    }
    autoUpdater.logger = fileLog();
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    if (this.devFeed) {
      autoUpdater.forceDevUpdateConfig = true;
      autoUpdater.setFeedURL({ provider: 'generic', url: this.devFeed });
    }
    autoUpdater.on('checking-for-update', () => this.onChecking());
    autoUpdater.on('update-available', (info) => this.onAvailable(info));
    autoUpdater.on('update-not-available', () => this.onNone());
    autoUpdater.on('download-progress', (p) => this.onProgress(p));
    autoUpdater.on('update-downloaded', (info) => this.onDownloaded(info));
    autoUpdater.on('error', (err) => this.onError(err));
    setTimeout(() => this.check(false), FIRST_CHECK_MS);
    setInterval(() => this.check(false), CHECK_EVERY_MS).unref?.();
  }

  /** The Help menu's item: what it says is where the update stands. */
  menuItem() {
    if (this.state === 'checking') return { label: 'Checking for Updates…', enabled: false };
    if (this.state === 'downloading') {
      return { label: `Downloading Version ${this.version} (${Math.round(this.percent)}%)`, enabled: false };
    }
    if (this.state === 'ready') return { label: `Restart to Install Version ${this.version}`, click: () => this.install() };
    if (this.state === 'available') return { label: `Download Version ${this.version}…`, click: () => this.download() };
    return { label: 'Check for Updates…', click: () => this.check(true) };
  }

  check(asked) {
    if (!this.enabled) {
      if (asked) this.say('info', 'Updates come to the installed app.', 'This copy runs from its folder, so it has no releases to ask for.');
      return;
    }
    if (MAC) {
      this.checkMac(asked);
      return;
    }
    if (this.state !== 'idle') return;      // already asking, downloading or waiting for the restart
    this.asked = asked;
    // What goes wrong on the way is told by the 'error' event; the promises only must not be left unanswered
    autoUpdater.checkForUpdates()
      .then((found) => { if (found && found.downloadPromise) found.downloadPromise.catch(() => {}); })
      .catch(() => {});
  }

  /**
   * The Mac's check: the newest release's tag is its version. GitHub answers the address of the newest
   * release with that release, as JSON when asked for it. (In an app run from its folder, the feed named
   * to try the updater on answers the same way.)
   */
  async checkMac(asked) {
    if (this.state === 'checking') return;
    const was = this.state;
    this.set('checking');
    try {
      const res = await net.fetch(this.devFeed || `${this.releases}/latest`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const tag = String((await res.json()).tag_name || '');
      const version = tag.replace(/^v/, '');
      this.log.info(`newest release ${tag}, this app ${app.getVersion()}`);
      if (!newer(version, app.getVersion())) {
        this.set('idle');
        if (asked) this.say('info', 'You have the newest version.', `Version ${app.getVersion()}.`);
        return;
      }
      this.version = version;
      this.set('available');
      if (asked) {
        const choice = await this.ask(`Version ${version} is available.`, 'Download it, open the disk image and drag the app to Applications, over this one. Saves and settings are kept.', ['Download', 'Later']);
        if (choice === 0) this.download();
      } else if (this.told !== version && Notification.isSupported()) {
        this.told = version;
        const note = new Notification({ title: `Version ${version} is out`, body: `Help > Download Version ${version} gets it.`, silent: true });
        note.on('click', () => this.download());
        note.show();
      }
    } catch (err) {
      this.log.error(err);
      this.set(was === 'available' ? 'available' : 'idle'); // what was found before still stands
      if (asked) this.say('warning', 'Could not check for updates.', String((err && err.message) || err).split('\n')[0].slice(0, 300));
    }
  }

  /** The Mac's download: the newest release's disk image, in the browser. */
  download() {
    this.open(`${this.releases}/latest/download/${MAC_FILE}`);
  }

  install() {
    // The installer shows its own progress while it replaces the app's files, then starts the app again
    autoUpdater.quitAndInstall(false, true);
  }

  set(state) {
    this.state = state;
    this.rebuildMenu();
  }

  onChecking() {
    this.set('checking');
  }

  onAvailable(info) {
    this.version = info.version;
    this.percent = 0;
    this.step = -1;
    this.set('downloading');
    if (this.asked) {
      this.say('info', `Version ${info.version} is available.`, 'It is being downloaded while you play. Help > Check for Updates shows how far it is.');
    }
  }

  onNone() {
    this.set('idle');
    if (this.asked) this.say('info', 'You have the newest version.', `Version ${app.getVersion()}.`);
    this.asked = false;
  }

  onProgress(p) {
    this.percent = Math.max(0, Math.min(100, p.percent || 0));
    const win = this.window();
    if (win) win.setProgressBar(this.percent / 100);
    // the menu is drawn again a few times on the way, not for every piece that arrives
    const step = Math.floor(this.percent / 5);
    if (step !== this.step) {
      this.step = step;
      this.rebuildMenu();
    }
  }

  onDownloaded(info) {
    this.version = info.version;
    const win = this.window();
    if (win) win.setProgressBar(-1);
    this.set('ready');
    if (this.asked) {
      this.asked = false;
      this.ask(`Version ${info.version} is ready to install.`, 'The game closes while it is installed and starts again by itself. Saves and settings are kept.', ['Restart Now', 'Later'])
        .then((choice) => { if (choice === 0) this.install(); });
    } else if (Notification.isSupported()) {
      new Notification({
        title: `Version ${info.version} is ready`,
        body: 'It is installed when you close the game. Help > Restart to Install does it now.',
        silent: true,
      }).show();
    }
  }

  onError(err) {
    const was = this.state;
    const win = this.window();
    if (win) win.setProgressBar(-1);
    // a download that failed is asked for again at the next check; one that is ready stays ready
    if (was !== 'ready') this.set('idle');
    if (this.asked) {
      this.asked = false;
      const text = String((err && err.message) || err).split('\n')[0].slice(0, 300);
      this.say('warning', was === 'downloading' ? 'The update could not be downloaded.' : 'Could not check for updates.', text);
    }
  }

  say(type, message, detail) {
    return this.ask(message, detail, ['OK'], type);
  }

  /** A window with a question; gives the number of the button pressed. It does not stop the game. */
  ask(message, detail, buttons, type = 'info') {
    const options = { type, message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1, title: app.getName(), noLink: true };
    const win = this.window();
    const shown = win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options);
    return shown.then((r) => r.response, () => buttons.length - 1);
  }
}

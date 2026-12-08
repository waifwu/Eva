/**
 * The page around the game window. The game itself runs from the original's own scripts, start.txt first
 * (maker logos, opening movie, title screen); the title menu, the System Settings screen, the album and the
 * save screen are the scripts' and are drawn on the game canvas. What is here: the places where a browser
 * stands in for Windows (save files, the album's record, full screen, quitting), and what the pause panel
 * holds. That panel is the one thing on screen the original does not have: everything this port adds to the
 * game is in it. The original's window has a menu bar (Exit, the full-screen toggle, Version information);
 * this page has none, and Exit and full screen are in the pause panel.
 */
import { AudioEngine } from './audio.js';
import { panelWords, chapterTag } from './ui-words.js';
import { StageRenderer } from './stage.js';
import { LINE_BITMAP_H } from './stage-core.js';
import { ScriptVM } from './vm.js';
import { ALBUM_NAMES, SAVE_PLACES } from './panel-data.js';
import { albumIndex } from './panel-album.js';

const STORAGE_SETTINGS = 'gos_se_web_settings_v1';
const STORAGE_SAVES = 'gos_se_web_saves_v1';   // { [slot 1..99]: { savedAt, vmState } }, the save screen's files
const STORAGE_QUICK = 'gos_se_web_quick_v1';   // the port's quick save
const STORAGE_ALBUM_NAMES = 'gos_se_web_album_v1'; // what earlier versions kept: picture names
const STORAGE_ALBUM = 'gos_se_web_album_v2';   // places in the album's list, as the original's ini keeps them
const STORAGE_REACHED = 'gos_se_web_reached_v1'; // how far the story has been played: { furthest, endings }

// The scripts that are not part of a game in progress.
const FRONT_SCRIPTS = new Set(['start', 'starmenu', 'system01', 'testalbum2']);
// A picture that brings another one with it into the album (sub_00406150).
const ALBUM_PAIRS = { c041c1: 'c041c3', cf006: 'cf006w', cf002: 'cf002c3' };
// How many choices each list of the System Settings screen has.
const QUALITY_CHOICES = { event: 3, faceTexture: 3, faceScale: 4 };

const state = {
  lang: 'en', // 'en' | 'ru' | 'ja'
  timingMode: 'sync', // 'sync' | 'click'
  showJpSub: false,
  wide: true,            // the port's wide layout: the picture enlarged, the line on it
  volumes: { voice: 1, bgm: 1, se: 1 }, // the original plays every channel at full level
  quality: { event: 2, faceTexture: 0, faceScale: 2 },
  info: null,
  translations: null,
  seen: new Set(),       // album entries the player has seen
  backlog: [],
  currentDialogue: null,
  pendingChoices: null,
  pendingChoiceOpts: null,
  script: '',            // the script that is running
  started: false,
  ended: false,
};

// ---- DOM References ----
const $ = (id) => document.getElementById(id);
const canvas = $('stage-canvas');
const stageFrame = $('stage-container');
const frame = document.querySelector('.viewport-frame');
const movieOverlay = $('movie-overlay');
const openingVideo = $('opening-video');
const launchOverlay = $('launch-overlay');
const stageToast = $('stage-toast');

const audio = new AudioEngine();
const stage = new StageRenderer(canvas, $('scene-canvas'));

const inGame = () => state.started && !state.ended && !FRONT_SCRIPTS.has(state.script);

// A line's picture. They are cached for a day, so the number goes up when the server starts making them
// differently (2: the grey-strip Russian pictures decode, Russian lines are 44 px high like the game's own;
// 3: the lines the Russian patch left in Japanese come in English).
const SUB_PICTURES = 3;
const subtitleUrl = (id) => `/api/sub/${state.lang}/${encodeURIComponent(id)}?v=${SUB_PICTURES}`;

/** The wide layout or the original's: the stage draws by it, and the page places the movie by it. */
function applyLayout() {
  stage.wide = state.wide;
  stageFrame.classList.toggle('wide', state.wide);
}

// ---- Persistence Helpers ----
function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (['en', 'ru', 'ja'].includes(s.lang)) state.lang = s.lang;
    if (['sync', 'click'].includes(s.timingMode)) state.timingMode = s.timingMode;
    if (typeof s.showJpSub === 'boolean') state.showJpSub = s.showJpSub;
    if (typeof s.wide === 'boolean') state.wide = s.wide;
    if (s.volumes) state.volumes = { ...state.volumes, ...s.volumes };
    if (s.quality) {
      for (const k of Object.keys(state.quality)) {
        const v = Number(s.quality[k]);
        if (Number.isInteger(v) && v >= 0 && v < QUALITY_CHOICES[k]) state.quality[k] = v;
      }
    }
  } catch { /* ignore */ }
}

function saveSettings() {
  localStorage.setItem(STORAGE_SETTINGS, JSON.stringify({
    lang: state.lang,
    timingMode: state.timingMode,
    showJpSub: state.showJpSub,
    wide: state.wide,
    volumes: state.volumes,
    quality: state.quality,
  }));
}

function loadSaves() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_SAVES) || '{}') || {};
  } catch {
    return {};
  }
}

function writeSaves(saves) {
  localStorage.setItem(STORAGE_SAVES, JSON.stringify(saves));
}

function loadQuick() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_QUICK) || 'null');
  } catch {
    return null;
  }
}

/**
 * What the save screen shows for each used slot: the place and the time of the save. A save made by an
 * earlier version of this port, which kept the whole scene, shows the place its scene was in.
 */
function saveHeaders() {
  const out = {};
  for (const [slot, rec] of Object.entries(loadSaves())) {
    const n = Number(slot);
    const st = rec && rec.vmState;
    if (!(n >= 1 && n <= 99) || !st) continue;
    const d = new Date(rec.savedAt || Date.now());
    let place = Number.isInteger(st.place) ? st.place : -1;
    if (place < 0) place = SAVE_PLACES.findIndex((r) => r[0] === String(st.location || '').trim());
    out[n] = { place, year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes() };
  }
  return out;
}

// ---- How far the story has been played (the chapter list shows only what has been reached) ----
// The story scripts follow one another up to the climax, which branches to the endings (the server's
// storyOrder). A chapter before the branch counts as reached once the story has been at or past it; an
// ending only once it has been played.
function storyPlace(stem) {
  const order = state.info?.storyOrder || {};
  const key = String(stem || '').trim().replace(/\.[^.]+$/, '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(order, key) ? { key, n: order[key] } : null;
}

function branchPlace() {
  return storyPlace('ava039b')?.n ?? Infinity;
}

function loadReached() {
  state.reached = { furthest: -1, endings: new Set() };
  try {
    const r = JSON.parse(localStorage.getItem(STORAGE_REACHED) || 'null');
    if (r && Number.isFinite(r.furthest)) state.reached.furthest = r.furthest;
    if (r && Array.isArray(r.endings)) for (const e of r.endings) state.reached.endings.add(String(e));
  } catch { /* ignore */ }
}

function persistReached() {
  localStorage.setItem(STORAGE_REACHED, JSON.stringify({ furthest: state.reached.furthest, endings: [...state.reached.endings].sort() }));
}

/** The story has reached script `stem`. Returns true when that is further than before. */
function noteReached(stem, persist = true) {
  const at = storyPlace(stem);
  if (!at || !state.reached) return false;
  const branch = branchPlace();
  let changed = false;
  if (at.n > branch && !state.reached.endings.has(at.key)) {
    state.reached.endings.add(at.key);
    changed = true;
  }
  const n = Math.min(at.n, branch);
  if (n > state.reached.furthest) {
    state.reached.furthest = n;
    changed = true;
  }
  if (changed && persist) persistReached();
  return changed;
}

/** Saves made before the chapter list kept track count too: the story has been where they were made. */
function noteReachedFromSaves() {
  let changed = false;
  const recs = [...Object.values(loadSaves()), loadQuick()];
  for (const rec of recs) {
    const v = rec?.vmState;
    if (!v) continue;
    changed = noteReached(v.scriptStem, false) || changed;
    if (v.savePoint?.stem) changed = noteReached(v.savePoint.stem, false) || changed;
  }
  if (changed) persistReached();
}

function chapterReached(ch) {
  const at = storyPlace(ch.id);
  if (!at) return true;
  if (at.n > branchPlace()) return state.reached.endings.has(at.key);
  return at.n <= state.reached.furthest;
}

// ---- The album's record ----
function persistAlbum() {
  localStorage.setItem(STORAGE_ALBUM, JSON.stringify([...state.seen].sort((a, b) => a - b)));
}

function loadAlbum() {
  state.seen = new Set();
  try {
    for (const i of JSON.parse(localStorage.getItem(STORAGE_ALBUM) || '[]')) {
      if (Number.isInteger(i) && i >= 0 && i < ALBUM_NAMES.length) state.seen.add(i);
    }
  } catch { /* ignore */ }
  // the names an earlier version kept are looked up the way the original looks a picture up
  try {
    const old = JSON.parse(localStorage.getItem(STORAGE_ALBUM_NAMES) || 'null');
    if (Array.isArray(old)) {
      let added = false;
      for (const name of old) added = unlockCg(name, false) || added;
      if (added) persistAlbum();
      localStorage.removeItem(STORAGE_ALBUM_NAMES);
    }
  } catch { /* ignore */ }
}

/** A picture was shown: its album entry, and the one paired with it, count as seen (sub_00406150). */
function unlockCg(name, persist = true) {
  const clean = String(name || '').trim();
  const idx = albumIndex(clean);
  if (idx < 0) return false;
  let added = false;
  const add = (i) => { if (i >= 0 && !state.seen.has(i)) { state.seen.add(i); added = true; } };
  add(idx);
  const pair = ALBUM_PAIRS[clean.replace(/\.[^.]+$/, '').toLowerCase()];
  if (pair) add(albumIndex(pair));
  if (added && persist) persistAlbum();
  return added;
}

// ---- Localization Helpers ----
const EXTRA_UI_LABELS = {
  en: {
    returnTitle: 'Return to Title', exitGame: 'Exit Game', resume: 'Resume Game', pause: 'Pause',
    saveData: 'Save Data', fullScreen: 'Full Screen', layout: 'Layout', layoutWide: 'Wide', layoutOriginal: 'Original', jpLine: 'Japanese Line', paceSync: 'Voice Sync', paceClick: 'Click',
    on: 'On', off: 'Off', exportFile: 'Export Save File', importFile: 'Import Save File',
    exported: 'Save file written', imported: 'Save file read', badFile: 'Not a save file',
    quickSaved: 'Quick save made', albumUnlocked: 'All CGs unlocked', pauseHint: 'Right click / Esc: back',
    startNew: 'New Game', startContinue: 'Continue', notRead: 'Not yet read',
    launch: 'Click to start', ended: 'The game has been closed. Reload the page to start it again.',
  },
  ru: {
    returnTitle: 'В главное меню', exitGame: 'Выйти из игры', resume: 'Продолжить игру', pause: 'Пауза',
    saveData: 'Сохранения', fullScreen: 'Полный экран', layout: 'Вид', layoutWide: 'Широкий', layoutOriginal: 'Оригинал', jpLine: 'Японская строка', paceSync: 'По озвучке', paceClick: 'По клику',
    on: 'Вкл', off: 'Выкл', exportFile: 'Экспорт сохранений', importFile: 'Импорт сохранений',
    exported: 'Файл сохранений записан', imported: 'Файл сохранений прочитан', badFile: 'Это не файл сохранений',
    quickSaved: 'Сохранено', albumUnlocked: 'Все CG открыты', pauseHint: 'ПКМ / Esc: назад',
    startNew: 'Новая игра', startContinue: 'Продолжить', notRead: 'Ещё не прочитано',
    launch: 'Нажмите, чтобы начать', ended: 'Игра закрыта. Обновите страницу, чтобы запустить её снова.',
  },
  ja: {
    returnTitle: 'タイトルへ戻る', exitGame: 'ゲーム終了', resume: 'ゲーム再開', pause: 'ポーズ',
    saveData: 'セーブデータ', fullScreen: 'フルスクリーン', layout: 'レイアウト', layoutWide: 'ワイド', layoutOriginal: 'オリジナル', jpLine: '日本語字幕', paceSync: 'ボイス同期', paceClick: 'クリック送り',
    on: 'ON', off: 'OFF', exportFile: 'セーブデータ書き出し', importFile: 'セーブデータ読み込み',
    exported: '書き出しました', imported: '読み込みました', badFile: 'セーブデータではありません',
    quickSaved: 'セーブしました', albumUnlocked: 'CGをすべて開放しました', pauseHint: '右クリック / Esc：戻る',
    startNew: 'はじめから', startContinue: 'つづきから', notRead: '未読',
    launch: 'クリックで開始', ended: 'ゲームを終了しました。再開するにはページを再読み込みしてください。',
  },
};
const LANG_ORDER = ['en', 'ru', 'ja'];
const LANG_NAMES = { en: 'English', ru: 'Русский', ja: '日本語' };

function t(key) {
  const dict = state.translations?.ui?.[state.lang] || state.translations?.ui?.en || {};
  return dict[key] || EXTRA_UI_LABELS[state.lang]?.[key] || EXTRA_UI_LABELS.en[key] || key;
}

function localizeSpeaker(rawJp) {
  const clean = String(rawJp || '').trim();
  if (!clean) return '';
  if (state.lang === 'ja') return clean;
  const entry = state.translations?.speakers?.[clean];
  if (!entry) return clean;
  return entry[state.lang] || entry.en || clean;
}

function localizeCmndLabel(labelEn, labelJp) {
  if (state.lang === 'ja') return labelJp || labelEn;
  if (state.lang === 'ru') return state.translations?.cmnd?.[labelEn] || labelEn;
  return labelEn;
}

function localizeChoiceLabel(labelEn, labelJp) {
  if (state.lang === 'ja') return labelJp || labelEn;
  if (state.lang === 'ru') return state.translations?.select?.[labelEn] || labelEn;
  return labelEn;
}

function showToast(msg, ms = 2000) {
  stageToast.textContent = msg;
  stageToast.hidden = false;
  clearTimeout(showToast._t);
  if (ms > 0) showToast._t = setTimeout(() => { stageToast.hidden = true; }, ms);
}

// ---- Dialogue line ----
// The line is drawn by the stage on the game canvas, in the band under the picture, as the original does:
// no speaker name, no location label, no click marker.
function renderCurrentDialogue() {
  const dlg = state.currentDialogue;
  if (!dlg) {
    stage.clearSubtitle();
    return;
  }
  if (state.lang === 'ja') {
    stage.showSubtitleText(dlg.jp || '');
    return;
  }
  // In Russian mode the server falls back to the 2006 English bitmap for scenes the 1997 patch lacks.
  const secondary = state.showJpSub && dlg.jp ? dlg.jp : '';
  stage.showSubtitleBitmap(subtitleUrl(dlg.id), secondary);
}

// ---- Choice window & Adventure Command UI ----
let choiceTicket = 0;

function choiceLabels(items, opts = state.pendingChoiceOpts) {
  // the targets of a command-menu button have their own translation table
  const localize = opts && opts.cmnd ? localizeCmndLabel : localizeChoiceLabel;
  return items.map((item) => localize(item.labelEn, item.labelJp));
}

function renderChoices(items, opts = {}) {
  state.pendingChoices = items;
  state.pendingChoiceOpts = opts;
  const ticket = ++choiceTicket;
  stage.openMenu(choiceLabels(items), { cancel: Boolean(opts.cancel) }).then((idx) => {
    if (ticket !== choiceTicket) return;
    state.pendingChoices = null;
    vm.selectChoice(idx);
  });
}

function dismissChoices() {
  choiceTicket++;
  state.pendingChoices = null;
  stage.closeMenu();
}

// The command menu of the exploration scenes is drawn by the stage on the game canvas; the script VM decides
// what a button does.
let cmndTicket = 0;

function openCmndMenu(opts = {}) {
  const ticket = ++cmndTicket;
  stage.openCmnd({ think: Boolean(opts.think) }).then((verb) => {
    if (ticket !== cmndTicket) return;
    vm.selectCmnd(verb);
  });
}

function closeCmndMenu() {
  cmndTicket++;
  stage.closeCmnd();
}

// ---- Opening Movie ----
// start.txt plays it after the maker logos. A click or Space / Enter / Esc ends it early, which is this
// port's doing: whether the original lets the movie be cut short was not traced.
let endMovie = null;

function playOpeningMovie() {
  if (endMovie) endMovie();
  return new Promise((resolve) => {
    movieOverlay.hidden = false;
    openingVideo.src = '/movie/opening.mp4';
    openingVideo.currentTime = 0;
    openingVideo.muted = false;
    openingVideo.volume = state.volumes.bgm;

    const cleanup = () => {
      if (endMovie !== cleanup) return;
      endMovie = null;
      openingVideo.pause();
      openingVideo.removeEventListener('ended', cleanup);
      openingVideo.removeEventListener('error', cleanup);
      movieOverlay.removeEventListener('mousedown', cleanup);
      window.removeEventListener('keydown', onKey);
      movieOverlay.hidden = true;
      resolve();
    };
    const onKey = (e) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        cleanup();
      }
    };
    endMovie = cleanup;
    openingVideo.addEventListener('ended', cleanup);
    openingVideo.addEventListener('error', cleanup);
    movieOverlay.addEventListener('mousedown', cleanup);
    window.addEventListener('keydown', onKey);
    openingVideo.play().catch(() => {
      // a browser that will not start sound yet plays the movie silently
      openingVideo.muted = true;
      openingVideo.play().catch(cleanup);
    });
  });
}

// ---- Script VM ----
const vm = new ScriptVM({
  stage,
  audio,
  callbacks: {
    onDialogue(dlg) {
      state.currentDialogue = dlg;
      state.backlog.push({ ...dlg, ts: Date.now() });
      if (state.backlog.length > 200) state.backlog.shift();
      renderCurrentDialogue();
    },
    onClearDialogue() {
      state.currentDialogue = null;
      renderCurrentDialogue();
    },
    onLocation() {},
    onChoices(items, opts) {
      renderChoices(items, opts);
    },
    onCmndOpen(opts) {
      openCmndMenu(opts);
    },
    onCmndClose() {
      closeCmndMenu();
    },
    onHideOverlays() {
      dismissChoices();
      closeCmndMenu();
    },
    onUnlockCg(name) {
      unlockCg(name);
    },
    onWaiting() {},
    onScript(stem) {
      state.script = stem;
      noteReached(stem);
      stage.pause.refresh();
    },
    // Start on the title menu (the port's own): New Game or Continue, which loads the quick save. With no
    // quick save there is nothing to ask and the game starts. Resolves to 0, 1, or -1 for a right click.
    onStartChoice() {
      if (!loadQuick()?.vmState) return null;
      const ticket = ++choiceTicket;
      return stage.openMenu([t('startNew'), t('startContinue')], { cancel: true }).then((idx) => (ticket === choiceTicket ? idx : -1));
    },
    onContinue() {
      quickLoad();
    },
    // "Exit Game" of the title menu and of RESET: the program ends
    onExit() {
      quitGame();
    },
    onMovieCheck(what) {
      // 'skip': the original's setting to leave the movie out, off as installed; 'file': is the movie there
      return what === 'file' ? Boolean(state.info?.hasOpeningMovie) : false;
    },
    onMovie() {
      return playOpeningMovie();
    },
    onQuality(q) {
      state.quality = { ...state.quality, ...q };
      saveSettings();
    },
    // the save screen's files
    onSaveHeaders() {
      return saveHeaders();
    },
    onSaveSlot(slot, data) {
      if (!(slot >= 1 && slot <= 99)) return;
      const saves = loadSaves();
      saves[slot] = { savedAt: Date.now(), vmState: data };
      writeSaves(saves);
    },
    onDeleteSlot(slot) {
      const saves = loadSaves();
      delete saves[slot];
      writeSaves(saves);
    },
    onLoadSlot(slot) {
      const rec = loadSaves()[slot];
      return rec ? rec.vmState : null;
    },
  },
});

// ---- Starting, ending, and the port's jumps ----
/** The program's start: start.txt, from the maker logos on. */
async function bootGame() {
  state.started = true;
  state.ended = false;
  state.script = 'start';
  stageToast.hidden = true;
  await vm.startScript('start', '', true, { boot: true });
}

/** Everything that is waiting or playing is dropped, so that the game can be put somewhere else. */
function teardown() {
  if (endMovie) endMovie();
  vm.stop();
  dismissChoices();
  closeCmndMenu();
  state.currentDialogue = null;
  renderCurrentDialogue();
  state.ended = false;
  stageToast.hidden = true;
}

/** Exit: the original ends at once, without asking. A page can only close itself if a script opened it. */
function quitGame() {
  if (endMovie) endMovie();
  stage.pause.abort();
  pauseHeld = false;
  vm.stop();
  audio.stopAll();
  stage.resetAll();
  state.currentDialogue = null;
  state.ended = true;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  window.close();
  showToast(t('ended'), 0);
}

/** The port's way back to the title screen from anywhere (the original's own is RESET in the command menu). */
async function returnToTitle() {
  teardown();
  audio.stopAll();
  state.started = true;
  state.script = 'starmenu';
  await vm.startScript('starmenu', '', false, { boot: true });
}

function quickSave() {
  if (!inGame() || !vm.script) return;
  localStorage.setItem(STORAGE_QUICK, JSON.stringify({ savedAt: Date.now(), vmState: vm.exportState() }));
  stage.pause.note(t('quickSaved'));
}

async function quickLoad() {
  const rec = loadQuick();
  if (!rec || !rec.vmState) return;
  teardown();
  state.started = true;
  await vm.importState(rec.vmState);
}

// ---- Full screen ----
function toggleFullScreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else frame.requestFullscreen?.().catch(() => {});
}

// ---- The pause panel ----
// The game and its sound stand still while the panel is up, and while the opening movie is watched again
// from it. Only these two flags say so.
let pauseHeld = false;
let movieHeld = false;
let kickOnResume = false;   // Skip was switched on: the line on screen moves on when the game does

function syncPauseState() {
  vm.setPaused((pauseHeld || movieHeld) && vm.running);
}

// Only in the game: the title, its settings and album have no pause panel (nor its tab); Esc goes back there.
const canPause = () => inGame() && movieOverlay.hidden;

function openPause() {
  if (!canPause() || stage.pause.visible) return;
  pauseHeld = true;
  kickOnResume = false;
  syncPauseState();
  stage.pause.show();
}

/** The panel slides away and the game goes on when it is gone. */
function resumeGame() {
  stage.pause.hide();
}

/** The panel goes and the game is let go at once: what follows puts the game somewhere else. */
function dropPause() {
  stage.pause.hide();
  pauseHeld = false;
  kickOnResume = false;
  syncPauseState();
}

async function replayMovie() {
  movieHeld = true;
  syncPauseState();
  await playOpeningMovie();
  movieHeld = false;
  syncPauseState();
}

async function jumpToChapter(ch) {
  dropPause();
  teardown();
  audio.stopAll();
  state.started = true;
  // a chapter opened from the list starts as it would in the middle of a game, lines already shown
  if (!stage.subtitleSeenH) stage.subtitleSeenH = LINE_BITMAP_H;
  await vm.startScript(ch.id, ch.label === '0,0' ? '' : ch.label, true);
}

function setVolume(key, v) {
  state.volumes[key] = v;
  audio.setVolumes({ [key]: v });
  saveSettings();
}

// Save files out and in, as one JSON file
function exportSaves() {
  const blob = new Blob([JSON.stringify({ saves: loadSaves(), quick: loadQuick(), album: [...state.seen], reached: { furthest: state.reached.furthest, endings: [...state.reached.endings] } }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'gos-se-web-saves.json';
  a.click();
  URL.revokeObjectURL(a.href);
  stage.pause.note(t('exported'));
}

async function importSaves(file) {
  try {
    const parsed = JSON.parse(await file.text());
    // a file of an earlier version is the save slots alone
    const saves = parsed && parsed.saves && typeof parsed.saves === 'object' ? parsed.saves : parsed;
    if (!saves || typeof saves !== 'object') throw new Error('not saves');
    writeSaves(saves);
    if (parsed.quick && parsed.quick.vmState) localStorage.setItem(STORAGE_QUICK, JSON.stringify(parsed.quick));
    if (Array.isArray(parsed.album)) {
      for (const i of parsed.album) if (Number.isInteger(i) && i >= 0 && i < ALBUM_NAMES.length) state.seen.add(i);
      persistAlbum();
    }
    if (parsed.reached && typeof parsed.reached === 'object') {
      if (Number.isFinite(parsed.reached.furthest)) state.reached.furthest = Math.max(state.reached.furthest, parsed.reached.furthest);
      if (Array.isArray(parsed.reached.endings)) for (const e of parsed.reached.endings) if (storyPlace(e)) state.reached.endings.add(storyPlace(e).key);
    }
    noteReachedFromSaves();
    persistReached();
    stage.savePanelHeaders(saveHeaders());
    stage.pause.note(t('imported'));
  } catch {
    stage.pause.note(t('badFile'));
  }
  stage.pause.refresh();
}

const upper = (s) => (state.lang === 'ja' ? String(s) : String(s).toLocaleUpperCase(state.lang));
const onOff = (flag) => upper(t(flag ? 'on' : 'off'));

/** What the pause panel shows and what its keys and rows do. The panel asks again after every click. */
const pauseModel = {
  canOpen: canPause,
  resume: resumeGame,
  closed() {
    if (!pauseHeld) return;
    pauseHeld = false;
    syncPauseState();
    if (kickOnResume) vm.userAdvance();
    kickOnResume = false;
  },
  hint: () => t('pauseHint'),
  title(page) {
    const key = { main: 'pause', log: 'backlog', chapters: 'chapters', settings: 'settings', data: 'saveData' }[page];
    return upper(t(key));
  },
  empty: (page) => (page === 'log' ? t('noLog') : ''),

  // The three lamp keys. Their lettering is the panel's, in English like SAVE, LOAD and RETURN on the save panel.
  keys() {
    const game = inGame();
    const words = panelWords(state.lang).keys;
    return [
      { text: words[0], lit: vm.skipMode, disabled: !game, act: () => { vm.skipMode = !vm.skipMode; if (vm.skipMode) kickOnResume = true; } },
      { text: words[1], lit: false, disabled: !game || !vm.script, act: quickSave },
      { text: words[2], lit: false, disabled: !loadQuick(), act: () => { dropPause(); quickLoad(); } },
    ];
  },

  rows(page) {
    if (page === 'log') {
      return state.backlog.slice().reverse().map((item) => ({
        label: upper(localizeSpeaker(item.speaker) || '—'),
        url: state.lang === 'ja' ? null : subtitleUrl(item.id),
        text: state.lang === 'ja' ? item.jp : '',
        small: state.lang !== 'ja' && state.showJpSub ? item.jp : '',
      }));
    }
    if (page === 'chapters') {
      // in Russian the 2006 scenes are not played (they have no Russian lines), so they are not listed
      const chapters = (state.info?.chapters || []).filter((ch) => state.lang !== 'ru' || ch.tag !== 'se');
      return chapters.map((ch) => {
        if (!chapterReached(ch)) return { label: t('notRead'), disabled: true };
        // "(EN)": the chapter has no Russian lines, which only matters to a Russian reader
        let label = ch[state.lang] || ch.en;
        if (state.lang !== 'ru') label = label.replace(/\s*\(EN\)\s*$/, '');
        return {
          label,
          tag: chapterTag(ch.tag, state.lang),
          act: () => jumpToChapter(ch),
        };
      });
    }
    if (page === 'settings') {
      const gauge = (key, label) => ({ label: upper(t(label)), gauge: state.volumes[key], set: (v) => setVolume(key, v) });
      return [
        { label: upper(t('language')), value: upper(LANG_NAMES[state.lang]), act: () => applyLanguage(LANG_ORDER[(LANG_ORDER.indexOf(state.lang) + 1) % LANG_ORDER.length]) },
        {
          label: upper(t('timingMode')),
          value: upper(t(state.timingMode === 'sync' ? 'paceSync' : 'paceClick')),
          act: () => { state.timingMode = state.timingMode === 'sync' ? 'click' : 'sync'; vm.timingMode = state.timingMode; saveSettings(); },
        },
        {
          label: upper(t('jpLine')),
          value: onOff(state.showJpSub && state.lang !== 'ja'),
          disabled: state.lang === 'ja',
          act: () => { state.showJpSub = !state.showJpSub; saveSettings(); renderCurrentDialogue(); },
        },
        gauge('voice', 'voiceVolume'),
        gauge('bgm', 'bgmVolume'),
        gauge('se', 'seVolume'),
        { label: upper(t('fullScreen')), value: onOff(Boolean(document.fullscreenElement)), act: toggleFullScreen },
        {
          label: upper(t('layout')),
          value: upper(t(state.wide ? 'layoutWide' : 'layoutOriginal')),
          act: () => { state.wide = !state.wide; applyLayout(); saveSettings(); },
        },
      ];
    }
    if (page === 'data') {
      return [
        { label: upper(t('exportFile')), act: exportSaves },
        { label: upper(t('importFile')), act: () => $('input-import-saves').click() },
        {
          label: upper(t('unlockAllAlbum')),
          disabled: state.seen.size >= ALBUM_NAMES.length,
          act: () => {
            for (let i = 0; i < ALBUM_NAMES.length; i++) state.seen.add(i);
            persistAlbum();
            stage.pause.note(t('albumUnlocked'));
          },
        },
      ];
    }
    return [
      { label: upper(t('resume')), act: resumeGame },
      { label: upper(t('backlog')), page: 'log', disabled: state.backlog.length === 0 },
      { label: upper(t('chapters')), page: 'chapters' },
      { label: upper(t('settings')), page: 'settings' },
      { label: upper(t('openingMovie')), disabled: !state.info?.hasOpeningMovie, act: replayMovie },
      { label: upper(t('saveData')), page: 'data' },
      { label: upper(t('returnTitle')), disabled: state.script === 'starmenu', act: () => { dropPause(); returnToTitle(); } },
      { label: upper(t('exitGame')), act: quitGame },
    ];
  },
};

// ---- UI Language Refresh ----
function applyLanguage(newLang) {
  state.lang = newLang;
  stage.setLanguage(newLang);
  vm.lang = newLang;
  saveSettings();
  document.documentElement.lang = newLang;
  document.title = t('gameTitle');

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  stage.pause.refresh();
  renderCurrentDialogue();
  if (state.pendingChoices && stage.menuActive) stage.setMenuLabels(choiceLabels(state.pendingChoices));
}

// ---- Event Bindings ----
function bindEvents() {
  // The game window. Left and right mouse buttons both end the hold after a line; while a menu or a panel
  // of the game is waiting, the click is its own.
  // They are heard on the whole frame, since the enlarged picture of the wide layout is wider than the
  // window's canvas; what is aimed at the movie or at the launch button is theirs. In the original's
  // layout the black around the game's window is not part of it.
  const onStage = (e) => (e.target === stageFrame ? state.wide : e.target instanceof HTMLCanvasElement);
  stageFrame.addEventListener('mousedown', (e) => {
    if (!onStage(e) || !state.started || state.ended || e.button > 2) return;
    if (e.button === 1) e.preventDefault();
    if (!stage.pointerDown(e) && e.button !== 1) vm.userAdvance();
  });
  window.addEventListener('mouseup', (e) => stage.pointerUp(e));
  stageFrame.addEventListener('wheel', (e) => {
    if (onStage(e) && stage.wheel(e)) e.preventDefault();
  }, { passive: false });
  stageFrame.addEventListener('contextmenu', (e) => { if (onStage(e)) e.preventDefault(); });
  stageFrame.addEventListener('auxclick', (e) => { if (onStage(e)) e.preventDefault(); });

  // Full screen. The original draws a strip at the top of the picture there, with quit and back to a
  // window; the port leaves it out: both are in the pause panel.
  document.addEventListener('fullscreenchange', () => stage.pause.refresh());

  // The pause panel: Esc, or the tab that comes down when the pointer is at the top of the window
  stage.pause.model = pauseModel;
  stage.onPauseTab = () => openPause();
  $('input-import-saves').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (file) await importSaves(file);
    e.target.value = '';
  });

  // Ctrl held skips, as long as it is held: Skip goes on, and off again when Ctrl is let go or the window loses
  // the keyboard. Skip switched on at the panel is left as it is.
  let ctrlSkip = false;
  const endCtrlSkip = () => {
    if (!ctrlSkip) return;
    ctrlSkip = false;
    vm.skipMode = false;
    if (stage.pause.visible) stage.pause.refresh();
  };
  window.addEventListener('keyup', (e) => { if (e.key === 'Control') endCtrlSkip(); });
  window.addEventListener('blur', endCtrlSkip);

  // Keys. The original, as installed, takes nothing from the keyboard but Esc (out of full screen), Alt+Enter
  // and Alt+F4. Esc for the pause panel, Space / Enter for a click, Ctrl to skip and L for the language are
  // this port's.
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key === 'Enter') {
      e.preventDefault();
      toggleFullScreen();
      return;
    }
    if (!movieOverlay.hidden || !state.started || state.ended) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (stage.pause.visible) stage.pause.back();
      else if (!stage.escapeKey(!inGame())) openPause();
      return;
    }
    if (e.key === 'Control') {
      if (e.repeat || vm.skipMode || !inGame() || stage.pause.visible) return;
      ctrlSkip = true;
      vm.skipMode = true;
      if (!stage.uiActive) vm.userAdvance(); // the line on screen moves on at once
    } else if (e.code === 'Space' || e.code === 'Enter') {
      if (!stage.uiActive) {
        e.preventDefault();
        vm.userAdvance();
      }
    } else if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const next = LANG_ORDER[(LANG_ORDER.indexOf(state.lang) + 1) % LANG_ORDER.length];
      applyLanguage(next);
      if (!stage.pause.visible) showToast(LANG_NAMES[next]);
    }
  });
}

// ---- Bootstrap ----
async function init() {
  loadSettings();
  applyLayout();
  loadAlbum();
  audio.setVolumes(state.volumes);
  vm.timingMode = state.timingMode;
  vm.setQuality(state.quality);
  stage.albumSeen = (name) => state.seen.has(albumIndex(name));
  stage.albumSeenIndex = (index) => state.seen.has(index);

  const [infoRes, trRes] = await Promise.all([fetch('/api/info'), fetch('/api/translations')]);
  state.info = await infoRes.json();
  state.translations = await trRes.json();
  loadReached();
  noteReachedFromSaves();

  bindEvents();
  applyLanguage(state.lang);

  // The original starts with sound the moment it is launched. A browser lets a page make sound only after
  // the visitor has clicked or pressed a key in it, so that click is what launches the game here.
  const launch = () => {
    launchOverlay.removeEventListener('mousedown', launch);
    window.removeEventListener('keydown', launchKey);
    launchOverlay.hidden = true;
    bootGame().catch((err) => {
      console.error('[gos-se-web] Start failed:', err);
      showToast(`Startup error: ${err.message}`, 0);
    });
  };
  const launchKey = (e) => {
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); launch(); }
  };
  if (navigator.userActivation && navigator.userActivation.hasBeenActive) {
    launch();
  } else {
    launchOverlay.hidden = false;
    launchOverlay.addEventListener('mousedown', launch);
    window.addEventListener('keydown', launchKey);
  }
}

init().catch((err) => {
  console.error('[gos-se-web] Init failed:', err);
  showToast(`Startup error: ${err.message}`, 0);
});

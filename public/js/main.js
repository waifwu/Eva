/**
 * The page around the game window. The game itself runs from the original's own scripts, start.txt first
 * (maker logos, opening movie, title screen); the title menu, the System Settings screen, the album and the
 * save screen are the scripts' and are drawn on the game canvas. What is here: the window's menu bar as the
 * original has it (Exit, the full-screen toggle, Version information), the places where a browser stands in
 * for Windows (save files, the album's record, quitting), and the one extra menu that holds what only this
 * port has.
 */
import { AudioEngine } from './audio.js';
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

// The scripts that are not part of a game in progress.
const FRONT_SCRIPTS = new Set(['start', 'starmenu', 'system01', 'testalbum2']);
// A picture that brings another one with it into the album (sub_00406150).
const ALBUM_PAIRS = { c041c1: 'c041c3', cf006: 'cf006w', cf002: 'cf002c3' };
// The lists of the System Settings screen, for the Version information box.
const QUALITY_NAMES = {
  event: ['740x400pixel', '1024x554pixel', '1894x1024pixel'],
  faceTexture: ['160x180pixel', '228x256pixel', '455x512pixel'],
  faceScale: ['大', '中', '小', '極小'],
};

const state = {
  lang: 'en', // 'en' | 'ru' | 'ja'
  timingMode: 'sync', // 'sync' | 'click'
  showJpSub: false,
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
const frame = document.querySelector('.viewport-frame');
const movieOverlay = $('movie-overlay');
const openingVideo = $('opening-video');
const launchOverlay = $('launch-overlay');
const stageToast = $('stage-toast');
const portMenu = $('port-menu');
const portButton = $('menu-port');

const dlgVersion = $('dlg-version');
const dlgSettings = $('dlg-settings');
const dlgBacklog = $('dlg-backlog');
const dlgChapters = $('dlg-chapters');

const audio = new AudioEngine();
const stage = new StageRenderer(canvas);

const inGame = () => state.started && !state.ended && !FRONT_SCRIPTS.has(state.script);

// A line's picture. They are cached for a day, so the number goes up when the server starts making them
// differently (2: the grey-strip Russian pictures decode, Russian lines are 44 px high like the game's own;
// 3: the lines the Russian patch left in Japanese come in English).
const SUB_PICTURES = 3;
const subtitleUrl = (id) => `/api/sub/${state.lang}/${encodeURIComponent(id)}?v=${SUB_PICTURES}`;

// ---- Persistence Helpers ----
function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (['en', 'ru', 'ja'].includes(s.lang)) state.lang = s.lang;
    if (['sync', 'click'].includes(s.timingMode)) state.timingMode = s.timingMode;
    if (typeof s.showJpSub === 'boolean') state.showJpSub = s.showJpSub;
    if (s.volumes) state.volumes = { ...state.volumes, ...s.volumes };
    if (s.quality) {
      for (const k of Object.keys(state.quality)) {
        const v = Number(s.quality[k]);
        if (Number.isInteger(v) && v >= 0 && v < QUALITY_NAMES[k].length) state.quality[k] = v;
      }
    }
  } catch { /* ignore */ }
}

function saveSettings() {
  localStorage.setItem(STORAGE_SETTINGS, JSON.stringify({
    lang: state.lang,
    timingMode: state.timingMode,
    showJpSub: state.showJpSub,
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
  en: { returnTitle: 'Return to Title', volume: 'Volume', quickSave: 'Quick Save', quickLoad: 'Quick Load', quickSaved: 'Quick save made', albumUnlocked: 'All CGs unlocked', launch: 'Click to start', ended: 'The game has been closed. Reload the page to start it again.' },
  ru: { returnTitle: 'В главное меню', volume: 'Громкость', quickSave: 'Быстрое сохранение', quickLoad: 'Быстрая загрузка', quickSaved: 'Сохранено', albumUnlocked: 'Все CG открыты', launch: 'Нажмите, чтобы начать', ended: 'Игра закрыта. Обновите страницу, чтобы запустить её снова.' },
  ja: { returnTitle: 'タイトルへ戻る', volume: '音量', quickSave: 'クイックセーブ', quickLoad: 'クイックロード', quickSaved: 'セーブしました', albumUnlocked: 'CGをすべて開放しました', launch: 'クリックで開始', ended: 'ゲームを終了しました。再開するにはページを再読み込みしてください。' },
};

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
      refreshPortMenu();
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
  refreshPortMenu();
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
  vm.stop();
  audio.stopAll();
  stage.resetAll();
  state.currentDialogue = null;
  state.ended = true;
  refreshPortMenu();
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
  refreshPortMenu();
  await vm.startScript('starmenu', '', false, { boot: true });
}

function quickSave() {
  if (!inGame() || !vm.script) return;
  localStorage.setItem(STORAGE_QUICK, JSON.stringify({ savedAt: Date.now(), vmState: vm.exportState() }));
  showToast(t('quickSaved'));
  refreshPortMenu();
}

async function quickLoad() {
  const rec = loadQuick();
  if (!rec || !rec.vmState) return;
  teardown();
  state.started = true;
  await vm.importState(rec.vmState);
}

// ---- The window's menu bar ----
function toggleFullScreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else frame.requestFullscreen?.().catch(() => {});
}

function graphicsCardName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return (ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || (gl && gl.getParameter(gl.RENDERER)) || '';
  } catch {
    return '';
  }
}

/** The "Version information" box: the original's texts, with what a browser can say about the display. */
function openVersionDialog() {
  $('dlg-version-title').textContent = 'About Girlfriend of Steel Special Edition';
  const q = state.quality;
  $('dlg-version-text').textContent = [
    '   Neon Genesis Evangelion: Girlfriend of Steel Special Edition',
    'ver 1.0',
    '',
    `グラフィックカード：${graphicsCardName()}`,
    '解像度：1024 x 666',
    `フォーマット：${window.screen.colorDepth}bit`,
    'リフレッシュレート：',
    `イベント テクスチャ サイズ：${QUALITY_NAMES.event[q.event]}`,
    `フェイス テクスチャ サイズ：${QUALITY_NAMES.faceTexture[q.faceTexture]}`,
    `フェイスの大きさ：${QUALITY_NAMES.faceScale[q.faceScale]}`,
  ].join('\n');
  if (!dlgVersion.open) dlgVersion.showModal();
}

// ---- The port's menu ----
function setChecked(el, on) { el.setAttribute('aria-checked', on ? 'true' : 'false'); }

function refreshPortMenu() {
  const game = inGame();
  document.querySelectorAll('[data-lang]').forEach((el) => setChecked(el, el.dataset.lang === state.lang));
  document.querySelectorAll('[data-timing]').forEach((el) => setChecked(el, el.dataset.timing === state.timingMode));
  setChecked($('pm-show-jp'), state.showJpSub);
  setChecked($('pm-auto'), vm.autoMode);
  setChecked($('pm-skip'), vm.skipMode);
  $('pm-auto').disabled = !game;
  $('pm-skip').disabled = !game;
  $('pm-quicksave').disabled = !game;
  $('pm-quickload').disabled = !loadQuick() || !state.started;
  $('pm-backlog').disabled = state.backlog.length === 0;
  $('pm-chapters').disabled = !state.started;
  $('pm-movie').disabled = !state.started || !state.info?.hasOpeningMovie;
  $('pm-to-title').disabled = !state.started;
}

function openPortMenu() {
  refreshPortMenu();
  portMenu.hidden = false;
  portButton.setAttribute('aria-expanded', 'true');
}

function closePortMenu() {
  portMenu.hidden = true;
  portButton.setAttribute('aria-expanded', 'false');
}

// A dialog of the port pauses the game behind it; the original's own Version box does not.
function syncPauseState() {
  const open = Boolean(document.querySelector('dialog.game-dialog[open]'));
  vm.setPaused(open && vm.running);
}

function openDialog(dlg) {
  if (!dlg.open) {
    dlg.showModal();
    syncPauseState();
  }
}

function setupDialogFallbacks() {
  document.querySelectorAll('dialog.game-dialog').forEach((dialog) => {
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
      syncPauseState();
    });
  });

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dialog); });
      dialog.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e, dialog)) dialog.close(); });
    });
  }

  if (!CSS.supports('accent-color', 'auto')) {
    document.querySelectorAll('input[type="range"]').forEach((slider) => {
      const sync = () => slider.style.setProperty('--progress', `${slider.value}%`);
      sync();
      slider.addEventListener('input', sync);
    });
  }
}

function openVolumeDialog() {
  for (const [key, id] of [['voice', 'voice'], ['bgm', 'bgm'], ['se', 'se']]) {
    const pct = Math.round(state.volumes[key] * 100);
    $(`set-vol-${id}`).value = String(pct);
    $(`out-vol-${id}`).textContent = `${pct}%`;
  }
  openDialog(dlgSettings);
}

function openBacklogDialog() {
  const list = $('backlog-list');
  list.innerHTML = '';
  if (state.backlog.length === 0) {
    const p = document.createElement('p');
    p.className = 'dialog-note';
    p.textContent = t('noLog');
    list.appendChild(p);
  } else {
    for (let i = state.backlog.length - 1; i >= 0; i--) {
      const item = state.backlog[i];
      const row = document.createElement('div');
      row.className = 'backlog-item';

      const head = document.createElement('div');
      head.className = 'backlog-item-head';
      head.textContent = localizeSpeaker(item.speaker) || '—';
      row.appendChild(head);

      if (state.lang === 'ja') {
        const txt = document.createElement('div');
        txt.textContent = item.jp;
        row.appendChild(txt);
      } else {
        const im = document.createElement('img');
        im.loading = 'lazy';
        im.src = subtitleUrl(item.id);
        im.alt = item.jp || item.id;
        row.appendChild(im);
        if (state.showJpSub && item.jp) {
          const jp = document.createElement('div');
          jp.className = 'jp-line';
          jp.textContent = item.jp;
          row.appendChild(jp);
        }
      }
      list.appendChild(row);
    }
  }
  openDialog(dlgBacklog);
}

function openChaptersDialog() {
  const list = $('chapters-list');
  list.innerHTML = '';
  for (const ch of state.info?.chapters || []) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chapter-btn';

    const name = document.createElement('span');
    name.textContent = ch[state.lang] || ch.en;

    const tag = document.createElement('span');
    tag.className = `chapter-tag ${ch.tag}`;
    tag.textContent = ch.tag === 'se' ? '2006 SE' : ch.tag;

    btn.append(name, tag);
    btn.onclick = async () => {
      dlgChapters.close();
      teardown();
      audio.stopAll();
      state.started = true;
      // a chapter opened from this list starts as it would in the middle of a game, lines already shown
      if (!stage.subtitleSeenH) stage.subtitleSeenH = LINE_BITMAP_H;
      await vm.startScript(ch.id, ch.label === '0,0' ? '' : ch.label, true);
    };
    list.appendChild(btn);
  }
  openDialog(dlgChapters);
}

// ---- UI Language Refresh ----
function applyLanguage(newLang) {
  state.lang = newLang;
  saveSettings();
  document.documentElement.lang = newLang;
  document.title = t('gameTitle');

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  refreshPortMenu();
  renderCurrentDialogue();
  if (state.pendingChoices && stage.menuActive) stage.setMenuLabels(choiceLabels(state.pendingChoices));
}

// ---- Event Bindings ----
function bindEvents() {
  // The game window. Left and right mouse buttons both end the hold after a line; while a menu or a panel
  // of the game is waiting, the click is its own.
  canvas.addEventListener('mousedown', (e) => {
    if (!state.started || state.ended || e.button > 2) return;
    if (e.button === 1) e.preventDefault();
    if (!stage.pointerDown(e) && e.button !== 1) vm.userAdvance();
  });
  window.addEventListener('mouseup', (e) => stage.pointerUp(e));
  canvas.addEventListener('wheel', (e) => {
    if (stage.wheel(e)) e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('auxclick', (e) => e.preventDefault());

  // The window menu: three commands, as the original's menu bar has them. Exit asks nothing.
  $('menu-exit').addEventListener('click', () => quitGame());
  $('menu-fullscreen').addEventListener('click', () => toggleFullScreen());
  $('menu-version').addEventListener('click', () => openVersionDialog());
  document.addEventListener('fullscreenchange', () => { stage.fullScreen = Boolean(document.fullscreenElement); });
  // in full screen the original's strip at the top of the picture has the two commands instead
  stage.onBarQuit = () => quitGame();
  stage.onBarToggle = () => toggleFullScreen();

  // The port's own menu
  portButton.addEventListener('click', (e) => {
    e.stopPropagation();
    if (portMenu.hidden) openPortMenu(); else closePortMenu();
  });
  portMenu.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => closePortMenu());

  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => applyLanguage(btn.dataset.lang));
  });
  document.querySelectorAll('[data-timing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.timingMode = btn.dataset.timing;
      vm.timingMode = state.timingMode;
      saveSettings();
      refreshPortMenu();
    });
  });
  $('pm-show-jp').addEventListener('click', () => {
    state.showJpSub = !state.showJpSub;
    saveSettings();
    refreshPortMenu();
    renderCurrentDialogue();
  });
  $('pm-auto').addEventListener('click', () => {
    vm.autoMode = !vm.autoMode;
    closePortMenu();
    if (vm.autoMode) vm.userAdvance();
  });
  $('pm-skip').addEventListener('click', () => {
    vm.skipMode = !vm.skipMode;
    closePortMenu();
    if (vm.skipMode) vm.userAdvance();
  });
  $('pm-quicksave').addEventListener('click', () => { closePortMenu(); quickSave(); });
  $('pm-quickload').addEventListener('click', () => { closePortMenu(); quickLoad(); });
  $('pm-volume').addEventListener('click', () => { closePortMenu(); openVolumeDialog(); });
  $('pm-backlog').addEventListener('click', () => { closePortMenu(); openBacklogDialog(); });
  $('pm-chapters').addEventListener('click', () => { closePortMenu(); openChaptersDialog(); });
  $('pm-movie').addEventListener('click', async () => {
    closePortMenu();
    // the game and its sound stand still while the movie is watched again
    vm.setPaused(true);
    await playOpeningMovie();
    syncPauseState();
  });
  $('pm-to-title').addEventListener('click', () => { closePortMenu(); returnToTitle(); });

  for (const key of ['voice', 'bgm', 'se']) {
    $(`set-vol-${key}`).addEventListener('input', (e) => {
      const v = Number(e.target.value) / 100;
      state.volumes[key] = v;
      $(`out-vol-${key}`).textContent = `${e.target.value}%`;
      audio.setVolumes({ [key]: v });
      saveSettings();
    });
  }

  // Save files in and out, as one JSON file
  $('pm-export').addEventListener('click', () => {
    closePortMenu();
    const blob = new Blob([JSON.stringify({ saves: loadSaves(), quick: loadQuick(), album: [...state.seen] }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'gos-se-web-saves.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('pm-import').addEventListener('click', () => { closePortMenu(); $('input-import-saves').click(); });
  $('input-import-saves').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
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
      stage.savePanelHeaders(saveHeaders());
      refreshPortMenu();
      showToast('Saves imported');
    } catch {
      showToast('Invalid JSON');
    }
    e.target.value = '';
  });
  $('pm-unlock').addEventListener('click', () => {
    closePortMenu();
    for (let i = 0; i < ALBUM_NAMES.length; i++) state.seen.add(i);
    persistAlbum();
    showToast(t('albumUnlocked'));
  });

  // Keys. The original, as installed, takes nothing from the keyboard but Esc (out of full screen), Alt+Enter
  // and Alt+F4; its menu cannot be reached with Alt. Space / Enter for a click and L for the language are
  // conveniences of this port.
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key === 'Enter') {
      e.preventDefault();
      toggleFullScreen();
      return;
    }
    if (e.key === 'Escape' && !portMenu.hidden) {
      closePortMenu();
      return;
    }
    if (!movieOverlay.hidden || !state.started || state.ended) return;
    if (document.querySelector('dialog[open]')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.code === 'Space' || e.code === 'Enter') {
      if (tag === 'BUTTON') return;
      if (!stage.uiActive) {
        e.preventDefault();
        vm.userAdvance();
      }
    } else if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const order = ['en', 'ru', 'ja'];
      const next = order[(order.indexOf(state.lang) + 1) % order.length];
      applyLanguage(next);
      showToast(`Language: ${next.toUpperCase()}`);
    }
  });
}

// ---- Bootstrap ----
async function init() {
  loadSettings();
  loadAlbum();
  setupDialogFallbacks();
  audio.setVolumes(state.volumes);
  vm.timingMode = state.timingMode;
  vm.setQuality(state.quality);
  stage.albumSeen = (name) => state.seen.has(albumIndex(name));
  stage.albumSeenIndex = (index) => state.seen.has(index);

  const [infoRes, trRes] = await Promise.all([fetch('/api/info'), fetch('/api/translations')]);
  state.info = await infoRes.json();
  state.translations = await trRes.json();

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

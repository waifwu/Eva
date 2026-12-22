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
import { panelWords, chapterTag, SAVE_PLACES_IN } from './ui-words.js';
import { StageRenderer } from './stage.js';
import { LINE_BITMAP_H } from './stage-core.js';
import { ScriptVM } from './vm.js';
import { Prefetcher } from './prefetch.js';
import { ALBUM_NAMES, SAVE_PLACES, SAVE_PLACES_EN } from './panel-data.js';
import { albumIndex } from './panel-album.js';
import { buildChoices, routeOf, planOf, givenPlan, PLAN_GIVEN } from './flow.js';
import { wayOn } from './hint.js';
import { FrontPage } from './front.js';
import { FONT_KEYS, fontFamily, fontWeight } from './fonts.js';
import { at, inApp } from './site.js';
import { isPatchLang, skips2006, is2006Line, stemOf } from './asset-paths.js';
import { holdLandscape, keepWholeScreen, justFilled } from './orientation.js';
import { setIcon } from './icon.js';

const STORAGE_SETTINGS = 'gos_se_web_settings_v1';
const STORAGE_SAVES = 'gos_se_web_saves_v1';   // { [slot 1..99]: { savedAt, vmState } }, the save screen's files
const STORAGE_QUICK = 'gos_se_web_quick_v1';   // the port's quick save
const STORAGE_ALBUM_NAMES = 'gos_se_web_album_v1'; // what earlier versions kept: picture names
const STORAGE_ALBUM = 'gos_se_web_album_v2';   // places in the album's list, as the original's ini keeps them
const STORAGE_REACHED = 'gos_se_web_reached_v1'; // how far the story has been played: { furthest, endings }
// the flowchart's record: { picked: { [choice window]: [items picked in any game] }, snaps: { [choice]: save } }
const STORAGE_FLOW = 'gos_se_web_flow_v1';

// The scripts that are not part of a game in progress.
const FRONT_SCRIPTS = new Set(['start', 'starmenu', 'system01', 'testalbum2']);
// A picture that brings another one with it into the album (sub_00406150).
const ALBUM_PAIRS = { c041c1: 'c041c3', cf006: 'cf006w', cf002: 'cf002c3' };
// How many choices each list of the System Settings screen has.
const QUALITY_CHOICES = { faceScale: 4 };

const state = {
  lang: 'en', // 'en' | 'ru' | 'es' | 'pt' | 'ja' (LANG_ORDER)
  langChosen: false,     // the player picked the language; until then it is the device's (deviceLanguage)
  timingMode: 'click', // 'sync' | 'click': Click unless the player chose Voice Sync
  showJpSub: false,
  wide: true,            // the port's wide layout: the picture enlarged, the line on it
  font: 'sans',          // the Font setting (fonts.js): a face to letter the story in, or the game's own lettering
  fontChosen: false,     // the player picked the font; until then it is the sans-serif face
  volumes: { voice: 1, bgm: 1, se: 1 }, // the original plays every channel at full level
  quality: { faceScale: 2 }, // the Face Size setting; the picture and face sets are fixed (stage-core.js)
  info: null,
  translations: null,
  seen: new Set(),       // album entries the player has seen
  backlog: [],
  currentDialogue: null,
  pendingChoices: null,
  pendingChoiceOpts: null,
  script: '',            // the script that is running
  flow: { blocks: null, picked: {}, snaps: {} }, // the story's choices (read from the scripts) and the record
  frontTab: '',          // the start page's tab to open on: Play once the game has been started from it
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
const logoOverlay = $('logo-overlay');
const frontRoot = $('front');
let front = null;            // the page the port opens on (front.js)
const stageToast = $('stage-toast');

const audio = new AudioEngine();
const stage = new StageRenderer(canvas, $('scene-canvas'));

// The player points with a finger or with a mouse: the last pointer to go down says which, and a mouse that
// moves says so again (the mouse events a tap makes are not a mouse's pointer events). For a finger the stage
// makes its smallest buttons answer a little round their edges, and the hints speak of touches.
window.addEventListener('pointerdown', (e) => { stage.finger = e.pointerType === 'touch'; }, true);
window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') stage.finger = false; }, true);

const inGame = () => state.started && !state.ended && !FRONT_SCRIPTS.has(state.script);

// A line's picture. They are cached for a day, so the number goes up when the server starts making them
// differently (2: the grey-strip Russian pictures decode, Russian lines are 44 px high like the game's own;
// 3: the lines the Russian patch left in Japanese come in English; 4: the English lines are
// the PSP translation's). Spanish came after 2 and 3.
const SUB_PICTURES = 4;
const subtitleUrl = (id) => `/api/sub/${state.lang}/${encodeURIComponent(id)}?v=${SUB_PICTURES}`;

/** The wide layout or the original's: the stage draws by it, and the page places the movie by it. */
function applyLayout() {
  stage.wide = state.wide;
  stageFrame.classList.toggle('wide', state.wide);
}

/** The language the device is set to, where the port has it: Russian, Spanish, Portuguese or Japanese, and English for any other. */
function deviceLanguage() {
  const first = (typeof navigator !== 'undefined' && ((navigator.languages && navigator.languages[0]) || navigator.language)) || '';
  const tag = String(first).toLowerCase().split('-')[0];
  return LANG_ORDER.includes(tag) ? tag : 'en';
}

// ---- Persistence Helpers ----
// The languages, in the order the L key and the Language setting go through them.
const LANG_ORDER = ['en', 'ru', 'es', 'pt', 'ja'];
const LANG_NAMES = { en: 'English', ru: 'Русский', es: 'Español', pt: 'Português (BR)', ja: '日本語' };

function loadSettings() {
  // The page opens in the device's language until the player picks one; a pick is kept and stays.
  state.lang = deviceLanguage();
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS);
    if (!raw) return;
    const s = JSON.parse(raw);
    // Settings kept before the page followed the device always named a language, English unless another
    // was picked: there only Russian and Japanese are known to be picks.
    if (LANG_ORDER.includes(s.lang) && (s.langChosen === true || s.lang !== 'en')) {
      state.lang = s.lang;
      state.langChosen = true;
    }
    if (['sync', 'click'].includes(s.timingMode)) state.timingMode = s.timingMode;
    if (typeof s.showJpSub === 'boolean') state.showJpSub = s.showJpSub;
    if (typeof s.wide === 'boolean') state.wide = s.wide;
    // Settings kept while the original's lettering was what the port opened with always named a font, the
    // original unless another was picked: there only the other faces are known to be picks.
    if (FONT_KEYS.includes(s.font) && (s.fontChosen === true || s.font !== 'original')) {
      state.font = s.font;
      state.fontChosen = true;
    }
    if (typeof s.frontTab === 'string') state.frontTab = s.frontTab;
    if (s.volumes) state.volumes = { ...state.volumes, ...s.volumes };
    if (s.quality) {
      for (const k of Object.keys(state.quality)) {
        const v = Number(s.quality[k]);
        if (Number.isInteger(v) && v >= 0 && v < QUALITY_CHOICES[k]) state.quality[k] = v;
      }
    }
  } catch { /* ignore */ }
}

/**
 * Writes to the browser's store. False when the store would not take it: it is full, or the browser keeps
 * pages out of it (site data blocked), where every write throws.
 */
function store(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    console.warn(`[gos-se-web] Could not store ${key}:`, err);
    return false;
  }
}

function saveSettings() {
  store(STORAGE_SETTINGS, JSON.stringify({
    lang: state.langChosen ? state.lang : undefined,
    langChosen: state.langChosen,
    timingMode: state.timingMode,
    showJpSub: state.showJpSub,
    wide: state.wide,
    font: state.font,
    fontChosen: state.fontChosen,
    volumes: state.volumes,
    quality: state.quality,
    frontTab: state.frontTab,
  }));
}

function loadSaves() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_SAVES) || '{}') || {};
  } catch {
    return {};
  }
}

/** False when the store would not take them, and what was there before is still there. */
function writeSaves(saves) {
  return store(STORAGE_SAVES, JSON.stringify(saves));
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
  store(STORAGE_REACHED, JSON.stringify({ furthest: state.reached.furthest, endings: [...state.reached.endings].sort() }));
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

// ---- The flowchart's record ----
// Every item picked in a choice window, in any game, and for each choice a save made as its window opened,
// which the flowchart goes back to. What the game being played has picked is in its variables (flow.js).
function loadFlow() {
  try {
    const r = JSON.parse(localStorage.getItem(STORAGE_FLOW) || 'null');
    if (r && r.picked && typeof r.picked === 'object') state.flow.picked = r.picked;
    if (r && r.snaps && typeof r.snaps === 'object') state.flow.snaps = r.snaps;
  } catch { /* ignore */ }
}

function persistFlow() {
  try {
    localStorage.setItem(STORAGE_FLOW, JSON.stringify({ picked: state.flow.picked, snaps: state.flow.snaps }));
  } catch {
    // the browser's store is full: the saves at the choices go, what was picked stays
    state.flow.snaps = {};
    try { localStorage.setItem(STORAGE_FLOW, JSON.stringify({ picked: state.flow.picked, snaps: {} })); } catch { /* ignore */ }
  }
}

/** The choice and the window of it that `key` names. */
function flowWait(key) {
  for (const block of state.flow.blocks || []) {
    const wait = block.waits.find((w) => w.key === key);
    if (wait) return { block, wait };
  }
  return null;
}

function notePick(key, item) {
  const list = state.flow.picked[key] || (state.flow.picked[key] = []);
  if (list.includes(item)) return false;
  list.push(item);
  list.sort((a, b) => a - b);
  return true;
}

/** The picks a game's variables hold, from the port's record of them or from the story's own variables. */
function notePicksFrom(vars) {
  const blocks = state.flow.blocks;
  if (!blocks || !vars) return false;
  let changed = false;
  const route = routeOf(vars, blocks);
  for (const [key, item] of Object.entries(route)) if (flowWait(key) && Number.isInteger(item)) changed = notePick(key, item) || changed;
  for (const block of blocks) {
    // a plan the game was given (a chapter opened from the list) is not one the player picked
    if (!block.places || vars[PLAN_GIVEN]) continue;
    planOf(block, route, vars).forEach((place, stop) => {
      if (place < 0) return;
      for (const w of block.waits) {
        const i = w.stop === stop ? w.items.findIndex((it) => it.place === place) : -1;
        if (i >= 0) { changed = notePick(w.key, i) || changed; break; }
      }
    });
  }
  return changed;
}

/** The story's choices are read from the scripts once the game has its list of chapters. */
async function loadChoices() {
  try {
    const stems = [...new Set(['ava023', 'ava025b', 'game11c', 'ava039b'])];
    const scripts = new Map(await Promise.all(stems.map(async (s) => [s, await vm.fetchScript(s)])));
    state.flow.blocks = buildChoices(scripts, (sc, target) => vm.resolveLabel(sc, target));
  } catch (err) {
    console.warn('[gos-se-web] The flowchart could not read the choices:', err);
    state.flow.blocks = [];
  }
  // games saved before the flowchart kept its record have made choices too
  let changed = false;
  for (const rec of [...Object.values(loadSaves()), loadQuick()]) changed = notePicksFrom(rec?.vmState?.vars) || changed;
  if (changed) persistFlow();
  stage.pause.refresh();
}

// ---- The album's record ----
function persistAlbum() {
  store(STORAGE_ALBUM, JSON.stringify([...state.seen].sort((a, b) => a - b)));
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
    saveData: 'Save Data', fullScreen: 'Full Screen', layout: 'Layout', layoutWide: 'Wide', layoutOriginal: 'Original', jpLine: 'Japanese Line',
    font: 'Font', fontOriginal: 'Original', fontSans: 'Sans-serif', fontSerif: 'Serif', fontRounded: 'Rounded', paceSync: 'Voice Sync', paceClick: 'Click',
    on: 'On', off: 'Off', exportFile: 'Export Save File', importFile: 'Import Save File',
    exported: 'Save file written', imported: 'Save file read', badFile: 'Not a save file',
    quickSaved: 'Quick save made', notSaved: 'Could not save: the browser\'s storage is full or blocked', albumUnlocked: 'All CGs unlocked', pauseHint: 'Right click / Esc: back',
    pauseHintTouch: 'Touch and hold: back', flowHintTouch: 'Tap: go there / Touch and hold: back',
    startNew: 'New Game', startContinue: 'Continue', notRead: 'Not yet read',
    flowchart: 'Flowchart', flowHint: 'Click: go there / Right click, Esc: back', stop1: 'FIRST', stop2: 'THEN', stop3: 'LAST',
    hint: 'Hint', hintNow: 'NOW', hintOn: 'the story goes on', hintStory: 'Nothing to pick here: the story goes on by itself.',
    hintChoice: 'Any answer goes on with the story. The flowchart shows what each one changes.',
    hintChoiceAhead: 'The story goes on by itself to a choice window, where any answer goes on.',
    hintNone: 'No way on was found from here.',
    verbLook: 'LOOK', verbTalk: 'TALK', verbThink: 'THINK', verbMove: 'MOVE', verbSelect: 'PICK',
    ended: 'The game has been closed. Reload the page to start it again.',
    scriptWait: 'The next scene could not be loaded. Trying again…',
    swipeHint: 'Swipe down to open the Pause Panel',
  },
  ru: {
    returnTitle: 'В главное меню', exitGame: 'Выйти из игры', resume: 'Продолжить игру', pause: 'Пауза',
    saveData: 'Сохранения', fullScreen: 'Полный экран', layout: 'Вид', layoutWide: 'Широкий', layoutOriginal: 'Оригинал', jpLine: 'Японская строка',
    font: 'Шрифт', fontOriginal: 'Оригинал', fontSans: 'Без засечек', fontSerif: 'С засечками', fontRounded: 'Округлый', paceSync: 'По озвучке', paceClick: 'По клику',
    on: 'Вкл', off: 'Выкл', exportFile: 'Экспорт сохранений', importFile: 'Импорт сохранений',
    exported: 'Файл сохранений записан', imported: 'Файл сохранений прочитан', badFile: 'Это не файл сохранений',
    quickSaved: 'Сохранено', notSaved: 'Не удалось сохранить: хранилище браузера заполнено или закрыто', albumUnlocked: 'Все CG открыты', pauseHint: 'ПКМ / Esc: назад',
    pauseHintTouch: 'Удерживайте палец: назад', flowHintTouch: 'Касание: перейти / Удерживайте палец: назад',
    startNew: 'Новая игра', startContinue: 'Продолжить', notRead: 'Ещё не прочитано',
    flowchart: 'Схема сюжета', flowHint: 'Клик: перейти / ПКМ, Esc: назад', stop1: 'СНАЧАЛА', stop2: 'ПОТОМ', stop3: 'В КОНЦЕ',
    hint: 'Подсказка', hintNow: 'СЕЙЧАС', hintOn: 'сюжет идёт дальше', hintStory: 'Здесь выбирать нечего: сюжет идёт дальше сам.',
    hintChoice: 'С любым ответом сюжет идёт дальше. Что меняет каждый, видно на схеме сюжета.',
    hintChoiceAhead: 'Сюжет сам дойдёт до выбора, а там любой ответ ведёт дальше.',
    hintNone: 'Отсюда пути дальше не найдено.',
    verbLook: 'СМОТРЕТЬ', verbTalk: 'ГОВОРИТЬ', verbThink: 'ДУМАТЬ', verbMove: 'ИДТИ', verbSelect: 'ВЫБРАТЬ',
    ended: 'Игра закрыта. Обновите страницу, чтобы запустить её снова.',
    scriptWait: 'Не удалось загрузить следующую сцену. Повторная попытка…',
    swipeHint: 'Проведите пальцем вниз, чтобы открыть панель паузы',
  },
  es: {
    returnTitle: 'Volver al título', exitGame: 'Salir del juego', resume: 'Reanudar partida', pause: 'Pausa',
    saveData: 'Partidas guardadas', fullScreen: 'Pantalla completa', layout: 'Vista', layoutWide: 'Ancha', layoutOriginal: 'Original', jpLine: 'Línea en japonés',
    font: 'Fuente', fontOriginal: 'Original', fontSans: 'Sin serifas', fontSerif: 'Con serifas', fontRounded: 'Redondeada', paceSync: 'Con las voces', paceClick: 'Con clic',
    on: 'Sí', off: 'No', exportFile: 'Exportar partidas', importFile: 'Importar partidas',
    exported: 'Archivo de partidas guardado', imported: 'Archivo de partidas leído', badFile: 'No es un archivo de partidas',
    quickSaved: 'Guardado rápido hecho', notSaved: 'No se pudo guardar: el almacenamiento del navegador está lleno o bloqueado', albumUnlocked: 'Todos los CG desbloqueados', pauseHint: 'Clic derecho / Esc: volver',
    pauseHintTouch: 'Mantén pulsado: volver', flowHintTouch: 'Toca: ir allí / Mantén pulsado: volver',
    startNew: 'Nueva partida', startContinue: 'Continuar', notRead: 'Aún sin leer',
    flowchart: 'Diagrama', flowHint: 'Clic: ir allí / Clic derecho, Esc: volver', stop1: 'PRIMERO', stop2: 'LUEGO', stop3: 'AL FINAL',
    hint: 'Pista', hintNow: 'AHORA', hintOn: 'la historia continúa', hintStory: 'Aquí no hay nada que elegir: la historia continúa sola.',
    hintChoice: 'Cualquier respuesta hace avanzar la historia. El diagrama muestra qué cambia cada una.',
    hintChoiceAhead: 'La historia continúa sola hasta una elección, donde cualquier respuesta sigue adelante.',
    hintNone: 'No se ha encontrado ningún camino desde aquí.',
    verbLook: 'MIRAR', verbTalk: 'HABLAR', verbThink: 'PENSAR', verbMove: 'IR', verbSelect: 'ELEGIR',
    ended: 'El juego se ha cerrado. Recarga la página para iniciarlo de nuevo.',
    scriptWait: 'No se pudo cargar la siguiente escena. Reintentando…',
    swipeHint: 'Desliza hacia abajo para abrir el panel de pausa',
  },
  pt: {
    returnTitle: 'Voltar ao título', exitGame: 'Sair do jogo', resume: 'Continuar o jogo', pause: 'Pausa',
    saveData: 'Jogos salvos', fullScreen: 'Tela cheia', layout: 'Layout', layoutWide: 'Amplo', layoutOriginal: 'Original', jpLine: 'Linha em japonês',
    font: 'Fonte', fontOriginal: 'Original', fontSans: 'Sem serifa', fontSerif: 'Com serifa', fontRounded: 'Arredondada', paceSync: 'Com as vozes', paceClick: 'Com clique',
    on: 'Ligado', off: 'Desligado', exportFile: 'Exportar jogos salvos', importFile: 'Importar jogos salvos',
    exported: 'Arquivo de jogos salvos gravado', imported: 'Arquivo de jogos salvos lido', badFile: 'Não é um arquivo de jogos salvos',
    quickSaved: 'Salvamento rápido feito', notSaved: 'Não foi possível salvar: o armazenamento do navegador está cheio ou bloqueado', albumUnlocked: 'Todos os CGs liberados', pauseHint: 'Clique direito / Esc: voltar',
    pauseHintTouch: 'Toque e segure: voltar', flowHintTouch: 'Toque: ir até lá / Toque e segure: voltar',
    startNew: 'Novo jogo', startContinue: 'Continuar', notRead: 'Ainda não lido',
    flowchart: 'Fluxograma', flowHint: 'Clique: ir até lá / Clique direito, Esc: voltar', stop1: 'PRIMEIRO', stop2: 'DEPOIS', stop3: 'POR FIM',
    hint: 'Dica', hintNow: 'AGORA', hintOn: 'a história continua', hintStory: 'Aqui não há nada para escolher: a história segue sozinha.',
    hintChoice: 'Qualquer resposta faz a história seguir. O fluxograma mostra o que cada uma muda.',
    hintChoiceAhead: 'A história segue sozinha até uma escolha, e ali qualquer resposta continua.',
    hintNone: 'Não foi encontrado um caminho daqui.',
    verbLook: 'OLHAR', verbTalk: 'FALAR', verbThink: 'PENSAR', verbMove: 'IR', verbSelect: 'ESCOLHER',
    ended: 'O jogo foi fechado. Recarregue a página para começar de novo.',
    scriptWait: 'Não foi possível carregar a próxima cena. Tentando de novo…',
    swipeHint: 'Deslize para baixo para abrir o painel de pausa',
  },
  ja: {
    returnTitle: 'タイトルへ戻る', exitGame: 'ゲーム終了', resume: 'ゲーム再開', pause: 'ポーズ',
    saveData: 'セーブデータ', fullScreen: 'フルスクリーン', layout: 'レイアウト', layoutWide: 'ワイド', layoutOriginal: 'オリジナル', jpLine: '日本語字幕',
    font: 'フォント', fontOriginal: 'オリジナル', fontSans: 'ゴシック', fontSerif: '明朝', fontRounded: '丸ゴシック', paceSync: 'ボイス同期', paceClick: 'クリック送り',
    on: 'ON', off: 'OFF', exportFile: 'セーブデータ書き出し', importFile: 'セーブデータ読み込み',
    exported: '書き出しました', imported: '読み込みました', badFile: 'セーブデータではありません',
    quickSaved: 'セーブしました', notSaved: 'セーブできませんでした：ブラウザの保存領域がいっぱいか、使用できません', albumUnlocked: 'CGをすべて開放しました', pauseHint: '右クリック / Esc：戻る',
    pauseHintTouch: '長押し：戻る', flowHintTouch: 'タップ：移動 / 長押し：戻る',
    startNew: 'はじめから', startContinue: 'つづきから', notRead: '未読',
    flowchart: 'フローチャート', flowHint: 'クリック：移動 / 右クリック・Esc：戻る', stop1: '最初', stop2: '途中', stop3: '最後',
    hint: 'ヒント', hintNow: '現在地', hintOn: '物語が進む', hintStory: 'ここで選ぶものはありません。物語はそのまま進みます。',
    hintChoice: 'どの答えを選んでも物語は進みます。それぞれの違いはフローチャートで分かります。',
    hintChoiceAhead: 'この先の選択肢まで物語はそのまま進みます。どの答えでも先へ進めます。',
    hintNone: 'ここから先へ進む道が見つかりませんでした。',
    verbLook: '見る', verbTalk: '話す', verbThink: '考える', verbMove: '移動', verbSelect: '選択',
    ended: 'ゲームを終了しました。再開するにはページを再読み込みしてください。',
    scriptWait: '次のシーンを読み込めませんでした。再試行しています…',
    swipeHint: '下にスワイプするとポーズパネルが開きます',
  },
};
// the words of the Font setting's choices (fonts.js)
const FONT_WORDS = { original: 'fontOriginal', sans: 'fontSans', serif: 'fontSerif', rounded: 'fontRounded' };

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

/**
 * A command's or a choice's label in the language played, by the game's English one: Russian has its tables at
 * the top of the translations (`cmnd`, `select`), Spanish, Portuguese and English under `es`, `pt` and `en`.
 */
function localizeLabel(kind, labelEn, labelJp) {
  if (state.lang === 'ja') return labelJp || labelEn;
  const table = state.lang === 'ru' ? state.translations?.[kind] : state.translations?.[state.lang]?.[kind];
  return table?.[labelEn] || labelEn;
}

const localizeCmndLabel = (labelEn, labelJp) => localizeLabel('cmnd', labelEn, labelJp);
const localizeChoiceLabel = (labelEn, labelJp) => localizeLabel('select', labelEn, labelJp);

function showToast(msg, ms = 2000) {
  stageToast.textContent = msg;
  stageToast.hidden = false;
  clearTimeout(showToast._t);
  if (ms > 0) showToast._t = setTimeout(() => { stageToast.hidden = true; }, ms);
}

// ---- The lines' text ----
// The English, Russian, Spanish and Portuguese lines are shown as pictures, as in the game. Their text is asked for
// once a font other than the original's is picked, and the lines are then lettered in that font. Russian
// asks for it with the original's too: its lines of the 2006 scenes have no picture (letteredLine).
let linesText = null;        // { en, ru, es, pt } once it has come, false if the server has none
let linesAsked = null;

function needLinesText() {
  if (!linesAsked && (state.font !== 'original' || state.lang === 'ru')) {
    linesAsked = fetch(at('/api/lines'))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { linesText = j && j.en ? j : false; })
      .catch(() => { linesText = false; });
  }
  return linesAsked || Promise.resolve();
}

/** A line's text in the language being played, as its picture would show it: '' when there is none. */
function lineText(dlg) {
  if (!linesText || !dlg) return '';
  const key = stemOf(dlg.id);
  // Spanish has no lines for the scenes new in 2006, and neither patch for the few lines it left in
  // Japanese; the game shows the English there too. Portuguese uses its own line when one is present.
  if (state.lang === 'pt') return linesText.pt?.[key] || linesText.en[key] || '';
  return (isPatchLang(state.lang) && linesText[state.lang]?.[key]) || linesText.en[key] || '';
}

/**
 * The line lettered from its text, { text, font } with font a key of fonts.js, or null for its picture: with a
 * font other than the original's, any line that has text; with the original's, a Russian line of the 2006
 * scenes, which has no picture to show (the English one would come in its place), in the sans-serif face.
 */
function letteredLine(dlg) {
  const text = lineText(dlg);
  if (!text) return null;
  if (state.font !== 'original') return { text, font: state.font };
  if (state.lang === 'ru' && is2006Line(dlg.id) && linesText.ru?.[stemOf(dlg.id)]) return { text, font: 'sans' };
  return null;
}

function applyFont() {
  stage.setFont(state.font);
  renderCurrentDialogue();
  if (state.started) prefetch.ahead();
  needLinesText().then(() => { renderCurrentDialogue(); stage.pause.refresh(); });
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
  // In Russian and Spanish the server falls back to the English picture for a line the 1997 patch lacks.
  const secondary = state.showJpSub && dlg.jp ? dlg.jp : '';
  // a font other than the original's: the line's text in it, the picture only if there is no text
  const lettered = letteredLine(dlg);
  if (lettered) stage.showSubtitleText(lettered.text, secondary, lettered.font);
  else stage.showSubtitleBitmap(subtitleUrl(dlg.id), secondary);
}

/** The picture a line is shown as, as renderCurrentDialogue picks it; null when the line is shown as text. */
function linePictureUrl(dlg) {
  if (state.lang === 'ja') return null;
  if (letteredLine(dlg)) return null;
  return subtitleUrl(dlg.id);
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
      // ended before it had begun (its end stops the start that was asked for): nothing is started in its place
      if (endMovie !== cleanup) return;
      // a browser that will not start sound yet plays the movie silently
      openingVideo.muted = true;
      openingVideo.play().catch(cleanup);
    });
  });
}

// ---- The translators' cards before the game, in Russian ----
// The port's own: started in Russian, the game shows its translators first, on black, before the maker logos of
// start.txt: the two groups' logos, then who did what. Each card fades in, stands and fades out; a click or
// Space / Enter / Esc goes on to the next, and from the last to the game.
const RU_CARDS = [
  { src: '/img/ru-logos.webp', alt: 'Living FLCL, EvaNotEnd.com', standMs: 2600 },
  {
    src: '/img/ru-team.webp',
    alt: 'Команда проекта: EclipseZeta, roxfan, Rock Head, mux_meg, serkl, X-Reiless, Rosetau. '
      + 'Перевод особого издания: Misato, Игорь Морозов, waifwu.',
    standMs: 5000,
  },
];
const CARD_FADE_MS = 600; // as .logo-overlay img in styles.css
const CARD_WAIT_MS = 4000;

async function showRussianCards() {
  // all are asked for at once, so that the next is there when the one before it goes
  const pictures = RU_CARDS.map(({ src, alt }) => Object.assign(new Image(), { src, alt }));
  logoOverlay.replaceChildren(...pictures);
  logoOverlay.hidden = false;
  for (const [i, picture] of pictures.entries()) await showCard(picture, RU_CARDS[i].standMs);
  logoOverlay.hidden = true;
  logoOverlay.replaceChildren();
}

function showCard(picture, standMs) {
  return new Promise((resolve) => {
    let over = false;
    const timers = [];
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));
    const end = () => {
      if (over) return;
      over = true;
      timers.forEach(clearTimeout);
      logoOverlay.removeEventListener('mousedown', end);
      window.removeEventListener('keydown', onKey, true);
      picture.remove();
      resolve();
    };
    const onKey = (e) => {
      if (e.code !== 'Space' && e.code !== 'Enter' && e.code !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) end(); // a key held down goes on by one card, not through them all
    };
    const fadeOut = () => {
      picture.classList.remove('shown');
      later(end, CARD_FADE_MS);
    };
    const fadeIn = () => {
      if (over) return;
      void picture.offsetWidth; // it is laid out unseen first, so that it fades in
      picture.classList.add('shown');
      later(fadeOut, CARD_FADE_MS + standMs);
    };
    logoOverlay.addEventListener('mousedown', end);
    window.addEventListener('keydown', onKey, true);
    // a picture that does not come is not waited for: the game goes on without it
    later(() => { if (!picture.classList.contains('shown')) end(); }, CARD_WAIT_MS);
    picture.decode().then(fadeIn, end);
  });
}

// ---- Script VM ----
const vm = new ScriptVM({
  stage,
  audio,
  callbacks: {
    // the System Settings screen's row, the port's in place of the original's
    systemSettings: { groups: systemGroups },
    onDialogue(dlg) {
      state.currentDialogue = dlg;
      state.backlog.push({ ...dlg, ts: Date.now() });
      if (state.backlog.length > 200) state.backlog.shift();
      renderCurrentDialogue();
      prefetch.ahead();
    },
    onClearDialogue() {
      state.currentDialogue = null;
      renderCurrentDialogue();
    },
    onLocation() {},
    onChoices(items, opts) {
      renderChoices(items, opts);
      // the first window of a choice of the story: a save is made, for the flowchart to go back to
      const at = opts && opts.key ? flowWait(opts.key) : null;
      if (at && at.wait === at.block.waits[0] && inGame()) {
        state.flow.snaps[at.block.id] = { savedAt: Date.now(), vmState: vm.exportState() };
        persistFlow();
      }
    },
    onChosen(key, item) {
      if (flowWait(key) && notePick(key, item)) persistFlow();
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
      // a game loaded from a save brings the picks it was saved with
      if (notePicksFrom(vm.vars)) persistFlow();
      stage.pause.refresh();
      prefetch.ahead();
      showSwipeHint();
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
    // the next script did not come and is being asked for again (`on`), or has come at last
    onScriptWait(on) {
      if (on) showToast(t('scriptWait'), 0);
      else stageToast.hidden = true;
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
      if (!writeSaves(saves)) showToast(t('notSaved'), 5000);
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

// What the coming lines show and play is fetched while the player reads (prefetch.js)
const prefetch = new Prefetcher({ vm, stage, lineUrl: linePictureUrl });
stage.onLoad = (kind, name, extra) => prefetch.took(kind, name, extra);

// ---- Starting, ending, and the port's jumps ----
/** The program's start: start.txt, from the maker logos on; in Russian, the cards of showRussianCards first. */
async function bootGame() {
  if (state.lang === 'ru') await showRussianCards();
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
  prefetch.clear();
  dismissChoices();
  closeCmndMenu();
  state.currentDialogue = null;
  renderCurrentDialogue();
  state.ended = false;
  stageToast.hidden = true;
}

/**
 * Exit: the original ends at once, without asking. A page can only close itself if a script opened it; the
 * Android app closes itself when asked (android/), its page having no way to be loaded again.
 */
function quitGame() {
  if (endMovie) endMovie();
  stage.pause.abort();
  pauseHeld = false;
  vm.stop();
  prefetch.clear();
  audio.stopAll();
  stage.resetAll();
  state.currentDialogue = null;
  state.ended = true;
  keepWholeScreen(false); // a phone's next touch would else take the ended game back into the whole screen
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  const app = window.GirlfriendOfSteelApp;
  if (app && app.exit) app.exit();
  else window.close();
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
  const kept = store(STORAGE_QUICK, JSON.stringify({ savedAt: Date.now(), vmState: vm.exportState() }));
  stage.pause.note(t(kept ? 'quickSaved' : 'notSaved'));
}

async function quickLoad() {
  const rec = loadQuick();
  if (!rec || !rec.vmState) return;
  teardown();
  state.started = true;
  await vm.importState(rec.vmState);
}

// ---- Full screen ----
// Only in a click: a browser lets a page go full screen nowhere else.
function setFullScreen(on) {
  keepWholeScreen(on); // a phone's game keeps to the player's choice (orientation.js)
  if (on === Boolean(document.fullscreenElement)) return;
  if (on) frame.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen().catch(() => {});
}

function toggleFullScreen() {
  // on a phone, the tap's own touch has just taken the game back into the whole screen (orientation.js)
  if (justFilled()) return;
  setFullScreen(!document.fullscreenElement);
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

// A finger on a touch screen (bindEvents). It is a stroke once it has moved this many CSS pixels; short of
// that it is a tap.
const TOUCH_SLOP = 10;
// A stroke down that opens the pause panel: this many of the game window's 666 rows, or more
const SWIPE_ROWS = 100;

// In a browser, the first scene played after the page is loaded says at the top of the picture how a finger
// opens the pause panel. It goes after SWIPE_HINT_MS, or as soon as the panel opens. With a mouse it is not
// shown: there the swipe does nothing.
const SWIPE_HINT_MS = 6000;
let swipeHintDue = !inApp;
let swipeHintText = '';     // as it was shown: the notice may say something else by the time the panel opens

function showSwipeHint() {
  if (!swipeHintDue || !stage.finger || !canPause()) return;
  swipeHintDue = false;
  swipeHintText = t('swipeHint');
  showToast(swipeHintText, SWIPE_HINT_MS);
}

function hideSwipeHint() {
  if (swipeHintText && stageToast.textContent === swipeHintText) stageToast.hidden = true;
}

function openPause() {
  if (!canPause() || stage.pause.visible) return;
  hideSwipeHint();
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
  audio.holdMusic(true); // the pause panel leaves the music playing; the movie has its own
  await playOpeningMovie();
  audio.holdMusic(false);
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
  // past the date's planning, the game has a plan: the date and what looks back on it go by it
  const planned = (storyPlace(ch.id)?.n ?? -1) > (storyPlace('ava025b')?.n ?? Infinity);
  await vm.startScript(ch.id, ch.label === '0,0' ? '' : ch.label, true, { vars: planned ? givenPlan() : null });
}

/** From the flowchart: the game as it was when the choice's window last opened, the window open again. */
async function jumpToChoice(block) {
  const rec = state.flow.snaps[block.id];
  if (!rec || !rec.vmState) return;
  dropPause();
  teardown();
  audio.stopAll();
  state.started = true;
  if (!stage.subtitleSeenH) stage.subtitleSeenH = LINE_BITMAP_H;
  await vm.importState(rec.vmState);
}

function setVolume(key, v) {
  state.volumes[key] = v;
  audio.setVolumes({ [key]: v });
  saveSettings();
}

// The settings the pause panel and the System Settings screen share
function setFont(key) {
  state.font = key;
  state.fontChosen = true;
  saveSettings();
  applyFont();
}

function setPacing(mode) {
  state.timingMode = mode;
  vm.timingMode = mode;
  saveSettings();
}

function setWide(wide) {
  state.wide = wide;
  applyLayout();
  saveSettings();
}

// Save files out and in, as one JSON file
function exportSaves() {
  const flow = { picked: state.flow.picked, snaps: state.flow.snaps };
  const text = JSON.stringify({ saves: loadSaves(), quick: loadQuick(), album: [...state.seen], reached: { furthest: state.reached.furthest, endings: [...state.reached.endings] }, flow }, null, 2);
  const name = 'gos-se-web-saves.json';
  // The Android app's page cannot download what the page itself made: the app asks where to put the file
  // and writes it (android/).
  const app = window.GirlfriendOfSteelApp;
  if (app && app.saveFile) {
    app.saveFile(name, 'application/json', text); // the app says when the file is written (appsaved, below)
    return;
  }
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  // in the page for the click, and the address kept until the browser has taken the file: some browsers
  // start a download a moment after the click
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  const url = a.href;
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  stage.pause.note(t('exported'));
}

async function importSaves(file) {
  try {
    const parsed = JSON.parse(await file.text());
    const isRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    if (!isRecord(parsed)) throw new Error('not saves');
    // a file of an earlier version is the save slots alone
    const whole = ['saves', 'quick', 'album', 'reached', 'flow'].some((k) => k in parsed);
    const from = whole ? parsed.saves : parsed;
    if (from != null && !isRecord(from)) throw new Error('not saves');
    // only what is a save in a slot of the save screen is taken
    const slots = {};
    for (const [slot, rec] of Object.entries(from || {})) {
      const n = Number(slot);
      if (Number.isInteger(n) && n >= 1 && n <= 99 && isRecord(rec) && isRecord(rec.vmState)) slots[n] = rec;
    }
    const quick = whole && isRecord(parsed.quick) && isRecord(parsed.quick.vmState) ? parsed.quick : null;
    const more = whole && (Array.isArray(parsed.album) || isRecord(parsed.reached) || isRecord(parsed.flow));
    if (!Object.keys(slots).length && !quick && !more) throw new Error('not saves');
    // the file's slots are added to the ones here: a slot the file has too takes the file's save
    let kept = true;
    if (Object.keys(slots).length) kept = writeSaves({ ...loadSaves(), ...slots });
    if (quick) kept = store(STORAGE_QUICK, JSON.stringify(quick)) && kept;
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
    if (parsed.flow && typeof parsed.flow === 'object') {
      for (const [key, items] of Object.entries(parsed.flow.picked || {})) {
        if (Array.isArray(items)) for (const i of items) if (Number.isInteger(i)) notePick(key, i);
      }
      for (const [id, rec] of Object.entries(parsed.flow.snaps || {})) {
        if (rec && rec.vmState && !state.flow.snaps[id]) state.flow.snaps[id] = rec;
      }
    }
    for (const rec of [...Object.values(loadSaves()), loadQuick()]) notePicksFrom(rec?.vmState?.vars);
    persistFlow();
    stage.savePanelHeaders(saveHeaders());
    stage.pause.note(t(kept ? 'imported' : 'notSaved'));
  } catch {
    stage.pause.note(t('badFile'));
  }
  stage.pause.refresh();
}

// ---- The System Settings screen (system01) ----
// The port's row in place of the original's Resolution and Face Size: Volume, Language, Visual Settings and
// Game Settings, each a list of the screen's own kind (vm.js, _systemSettings); Volume's boxes hold the pause
// panel's gauges. The boxes are named in English, as the original letters its boxes in every language
// (ui-words.js has them in Russian); the values are in the reader's language, as the original's Face Size
// list is in Japanese. Face Size stays the script's own list, with a face to judge it by. A list's items go
// up from Return in the order given.
function systemGroups() {
  const volume = (key, label) => ({ label, value: () => state.volumes[key], set: (v) => setVolume(key, v) });
  // a setting of a few values, each with its word
  const choice = (label, values, current, set) => ({
    label,
    values: () => values.map(([v, word]) => ({ label: t(word), on: current() === v })),
    pick: (i) => { if (values[i][0] !== current()) set(values[i][0]); },
  });
  return [
    // the pause panel's order, read down: Voice at the top
    { label: 'Volume', gauges: [volume('se', 'Sound Effects'), volume('bgm', 'Music'), volume('voice', 'Voice')] },
    {
      label: 'Language',
      values: () => LANG_ORDER.map((l) => ({ label: LANG_NAMES[l], on: state.lang === l })),
      pick: (i) => { if (LANG_ORDER[i] !== state.lang) applyLanguage(LANG_ORDER[i]); },
    },
    {
      label: 'Visual Settings',
      items: [
        choice('Font', FONT_KEYS.map((k) => [k, FONT_WORDS[k]]), () => state.font, setFont),
        {
          ...choice('Full Screen', [[true, 'on'], [false, 'off']], () => Boolean(document.fullscreenElement), setFullScreen),
          pick: null,
          now: (i) => setFullScreen(i === 0),
        },
        { label: 'Face Size', script: 'Face Size' },
      ],
    },
    {
      label: 'Game Settings',
      items: [
        choice('Dialogue Pacing', [['sync', 'paceSync'], ['click', 'paceClick']], () => state.timingMode, setPacing),
        choice('Layout', [[true, 'layoutWide'], [false, 'layoutOriginal']], () => state.wide, setWide),
      ],
    },
  ];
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
  hint: (page) => t((page === 'flow' ? 'flowHint' : 'pauseHint') + (stage.finger ? 'Touch' : '')),
  title(page) {
    const key = { main: 'pause', log: 'backlog', chapters: 'chapters', flow: 'flowchart', hint: 'hint', settings: 'settings', data: 'saveData' }[page];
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
      { text: words[3], lit: false, disabled: !game || !vm.script, page: 'hint' },
    ];
  },

  // The flowchart's steps, from the prologue down: the chapters and the choices between them, and under the
  // climax's choice the endings. See panel-flow.js.
  flow() {
    const blocks = state.flow.blocks || [];
    const lang = state.lang;
    // the 2006 scenes are not played in Spanish, so neither they nor the way into them are shown
    const skip = skips2006(lang);
    const SE = new Set(['ja001', 'ja002', 'ja003']);
    const chapters = (state.info?.chapters || []).filter((ch) => !skip || ch.tag !== 'se');
    const branch = branchPlace();
    const vars = vm.vars || {};
    const route = routeOf(vars, blocks);
    const picked = state.flow.picked;
    const at = inGame() ? storyPlace(state.script) : null;
    const open = state.pendingChoices && state.pendingChoiceOpts ? state.pendingChoiceOpts.key : null;
    const name = (ch) => ch[lang] || ch.en;
    // where in its script the game is, for the choices of that script
    const pc = at && vm.script && storyPlace(vm.script.stem)?.key === at.key ? vm.pc - 1 : -1;
    const steps = [];
    for (const ch of chapters) {
      const p = storyPlace(ch.id);
      if (!p || p.n > branch) continue;
      const reached = chapterReached(ch);
      steps.push({
        kind: 'chapter', n: p.n, sub: -1,
        label: reached ? name(ch) : t('notRead'), tag: chapterTag(ch.tag, lang), reached,
        act: reached ? () => jumpToChapter(ch) : null,
      });
    }
    for (const b of blocks) {
      const p = storyPlace(b.script);
      if (!p) continue;
      const keys = b.waits.map((w) => w.key);
      const plan = b.places ? planOf(b, route, vars) : null;
      // the game being played: not come to the choice yet, at its window, or gone on past it. A game played
      // before the flowchart was there can be past a choice without the pick being known.
      const idx = keys.map((k) => k.split('.').pop() | 0);
      let where = 'before';
      if (keys.includes(open)) where = 'at';
      else if (at && at.n > p.n) where = 'after';
      // where it is in the script tells only in the story's scripts, which run straight down; an exploration
      // jumps about between its places, its choice among them
      else if (at && at.n === p.n && /^ava/.test(b.script) && pc >= Math.min(...idx)) {
        // between two of the plan's windows it is still at the plan
        where = !plan || pc > Math.max(...idx) || plan.every((x) => x >= 0) ? 'after' : 'at';
      }
      const playing = where !== 'before' || keys.some((k) => k in route);
      const reachedEnd = b.waits[0].items.some((it) => it.ending && state.reached.endings.has(it.ending));
      const reached = playing || reachedEnd || !!state.flow.snaps[b.id] || keys.some((k) => picked[k]?.length) || state.reached.furthest > p.n;
      const step = {
        kind: b.places ? 'plan' : b.waits[0].items.some((it) => it.ending) ? 'final' : 'choice',
        n: p.n, sub: b.waits[0].key.split('.').pop() | 0, where: playing && where === 'before' ? 'after' : where,
        title: reached ? (b.title[lang] || b.title.en) : t('notRead'), tag: chapterTag('choice', lang), reached,
        act: state.flow.snaps[b.id] ? () => jumpToChoice(b) : null,
      };
      if (b.places) {
        step.stops = [t('stop1'), t('stop2'), t('stop3')];
        step.places = b.places.map((pl) => localizeChoiceLabel(pl.en, pl.jp));
        step.path = plan;
        step.cells = [0, 1, 2].map((stop) => [0, 1, 2].map((place) => ({
          now: plan[stop] === place,
          ever: b.waits.some((w) => w.stop === stop && (picked[w.key] || []).some((i) => w.items[i]?.place === place)),
        })));
      } else {
        const w = b.waits[0];
        const items = w.items.map((it, i) => ({ it, i })).filter(({ it }) => !(skip && it.ending && SE.has(it.ending)));
        step.items = items.map(({ it, i }) => ({
          label: localizeChoiceLabel(it.en, it.jp),
          now: route[w.key] === i,
          // an ending played tells which answer was picked, in a game played before the flowchart too
          ever: (picked[w.key] || []).includes(i) || (!!it.ending && state.reached.endings.has(it.ending)),
        }));
        if (step.kind === 'final') {
          step.endings = items.map(({ it }) => {
            const ch = (state.info?.chapters || []).find((c) => c.id === it.ending);
            const reachedE = !!ch && state.reached.endings.has(it.ending);
            const full = ch ? name(ch) : String(it.ending);
            const cut = full.split(/\s+—\s+|・/);
            // "Ending D (2006 SE New Ending)" is too wide for a quarter of the row: the note in brackets
            // gives way to the chapter boxes' short tag
            const note = cut[0].match(/^(.*?)\s*\(.+\)$/);
            return {
              head: note ? `${note[1]} · ${chapterTag(ch?.tag, lang)}` : cut[0], label: reachedE ? cut.slice(1).join(' — ') || full : t('notRead'), reached: reachedE,
              here: !!at && at.key === it.ending,
              act: reachedE ? () => jumpToChapter(ch) : null,
            };
          });
        }
      }
      steps.push(step);
    }
    steps.sort((a, b) => a.n - b.n || a.sub - b.sub);
    // the mark goes by the last step the game has come to: a chapter it is in or past, a choice whose window
    // is open, or, on the line after it, a choice it has gone on past
    if (at && at.n <= branch) {
      let here = null;
      for (const st of steps) {
        if (st.kind === 'chapter' ? st.n <= at.n : st.where !== 'before') here = st;
      }
      if (here) here.here = here.kind === 'chapter' || here.where === 'at' ? true : 'after';
    }
    return steps;
  },

  rows(page) {
    if (page === 'flow') return [];
    if (page === 'hint') return hintRows();
    if (page === 'log') {
      const ja = state.lang === 'ja';
      return state.backlog.slice().reverse().map((item) => {
        const lettered = ja ? null : letteredLine(item);
        const text = ja ? item.jp : lettered?.text || '';
        const font = lettered ? fontFamily(lettered.font) : fontFamily(state.font);
        return {
          label: upper(localizeSpeaker(item.speaker) || '—'),
          url: ja || text ? null : subtitleUrl(item.id),
          text,
          font,
          weight: font ? fontWeight(lettered?.font || state.font, text) : 400,
          small: !ja && state.showJpSub ? item.jp : '',
        };
      });
    }
    if (page === 'chapters') {
      // in Spanish the 2006 scenes are not played (they have no lines there), so they are not listed
      const chapters = (state.info?.chapters || []).filter((ch) => !skips2006(state.lang) || ch.tag !== 'se');
      return chapters.map((ch) => {
        if (!chapterReached(ch)) return { label: t('notRead'), disabled: true };
        return {
          label: ch[state.lang] || ch.en,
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
          act: () => setPacing(state.timingMode === 'sync' ? 'click' : 'sync'),
        },
        {
          label: upper(t('jpLine')),
          value: onOff(state.showJpSub && state.lang !== 'ja'),
          disabled: state.lang === 'ja',
          act: () => { state.showJpSub = !state.showJpSub; saveSettings(); renderCurrentDialogue(); },
        },
        {
          // the value is shown in the face it names
          label: upper(t('font')),
          value: upper(t(FONT_WORDS[state.font])),
          valueFont: fontFamily(state.font),
          act: () => setFont(FONT_KEYS[(FONT_KEYS.indexOf(state.font) + 1) % FONT_KEYS.length]),
        },
        gauge('voice', 'voiceVolume'),
        gauge('bgm', 'bgmVolume'),
        gauge('se', 'seVolume'),
        { label: upper(t('fullScreen')), value: onOff(Boolean(document.fullscreenElement)), act: toggleFullScreen },
        {
          label: upper(t('layout')),
          value: upper(t(state.wide ? 'layoutWide' : 'layoutOriginal')),
          act: () => setWide(!state.wide),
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
      { label: upper(t('flowchart')), page: 'flow', disabled: !state.flow.blocks?.length },
      { label: upper(t('settings')), page: 'settings' },
      { label: upper(t('openingMovie')), disabled: !state.info?.hasOpeningMovie, act: replayMovie },
      { label: upper(t('saveData')), page: 'data' },
      { label: upper(t('returnTitle')), disabled: state.script === 'starmenu', act: () => { dropPause(); returnToTitle(); } },
      { label: upper(t('exitGame')), act: quitGame },
    ];
  },
};

// ---- The hint: the way on from where the game is (see hint.js) ----
let hintMemo = null;

/** A place of the save panel's table by its name in the scripts: with its area, or the place alone. */
function placeName(loc, whole) {
  const i = SAVE_PLACES.findIndex((r) => r[0] === String(loc || '').trim());
  if (i < 0) return String(loc || '');
  if (state.lang === 'ja') return SAVE_PLACES[i][0];
  const name = (SAVE_PLACES_IN[state.lang] || SAVE_PLACES_EN)[i] || SAVE_PLACES_EN[i];
  return whole ? name : name.split(/\s{2,}/).pop();
}

/**
 * The fewest picks from where the game is, worked out once for each place in the script it is paused at.
 * At an open menu or choice window the search starts at its wait, with the lists the window shows.
 */
function hintRoute() {
  const sc = vm.script;
  if (!inGame() || !sc) return null;
  const prev = sc.instructions[vm.pc - 1];
  const waiting = Boolean(vm._cmndResolve || vm._choiceResolve) && prev?.op === 'cmd' && /^%(cmnd|select)\.wait$/.test(String(prev.cmd).trim());
  const key = `${sc.stem}:${vm.pc}:${waiting}:${JSON.stringify(vm.vars)}`;
  if (hintMemo?.key === key) return hintMemo.route;
  const route = wayOn(sc, {
    pc: waiting ? vm.pc - 1 : vm.pc,
    vars: vm.vars,
    arrays: vm.arrays,
    callStack: vm.callStack,
    cmnd: vm.pendingCmnd,
    selects: vm.pendingSelects,
    cmndMode: vm.cmndMode,
    location: vm.location,
  }, { story: (s) => !/^game/.test(String(s.stem || '')) });   // a story script's choice window is the story's
  hintMemo = { key, route: route ? { ...route, waiting } : { none: true } };
  return hintMemo.route;
}

/** The hint's page: where the game is and each pick from there, or a few words when there is none to make. */
function hintRows() {
  const r = hintRoute();
  if (!r) return [];
  const note = (k) => [{ kind: 'note', label: t(k), still: true }];
  if (r.none) return note('hintNone');
  if (!r.steps.length) return note(r.end === 'choice' ? (r.waiting ? 'hintChoice' : 'hintChoiceAhead') : 'hintStory');
  const verbs = { look: 'verbLook', talk: 'verbTalk', think: 'verbThink', move: 'verbMove', select: 'verbSelect' };
  const rows = [];
  const here = placeName(vm.location, true);
  if (here) rows.push({ kind: 'place', label: here, tag: t('hintNow'), still: true });
  r.steps.forEach((s, i) => {
    const last = i === r.steps.length - 1;
    // a button with one thing behind it is only clicked; the item is named when it opens a list
    const item = s.list ? (s.verb === 'select' ? localizeChoiceLabel : localizeCmndLabel)(s.labelEn, s.labelJp) : '';
    // where it leads, unless the item says so already (in Japanese the move list names the places)
    let to = last ? t('hintOn') : (s.to && s.to !== s.at ? placeName(s.to) : '');
    if (to === item) to = '';
    rows.push({ kind: 'step', still: true, n: i + 1, verb: t(verbs[s.verb]), item, to, end: last, more: !last });
  });
  return rows;
}

// ---- UI Language Refresh ----
function applyLanguage(newLang, chosen = true) {
  state.lang = newLang;
  if (chosen) state.langChosen = true;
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
  needLinesText().then(() => { renderCurrentDialogue(); stage.pause.refresh(); });
  if (state.started) prefetch.ahead(); // the lines ahead are other pictures now
  if (state.pendingChoices && stage.menuActive) stage.setMenuLabels(choiceLabels(state.pendingChoices));
  if (front) front.setLanguage(newLang);
}

// ---- Event Bindings ----
function bindEvents() {
  // The game window. Left and right mouse buttons both end the hold after a line; while a menu or a panel
  // of the game is waiting, the click is its own.
  // They are heard on the whole frame, since the enlarged picture of the wide layout is wider than the
  // window's canvas; what is aimed at the movie is its own. In the original's
  // layout the black around the game's window is not part of it.
  const onStage = (e) => (e.target === stageFrame ? state.wide : e.target instanceof HTMLCanvasElement);
  stageFrame.addEventListener('mousedown', (e) => {
    if (!onStage(e) || !state.started || state.ended || e.button > 2) return;
    if (performance.now() - strokeEnd < 600) return; // a tap a browser made of a finger's stroke (below)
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
  document.addEventListener('fullscreenchange', () => {
    stage.pause.refresh();
    vm.settingsChanged();
  });
  // The Android app has written the save file where the player said (exportSaves); nothing is said when the
  // player picked no place, and the app itself says when the file could not be written (android/).
  document.addEventListener('appsaved', () => stage.pause.note(t('exported')));

  // The pause panel: Esc, or the tab that comes down when the pointer is at the top of the window
  stage.pause.model = pauseModel;
  stage.onPauseTab = () => openPause();

  // Ctrl held skips, as long as it is held: Skip goes on, and off again when Ctrl is let go or the window loses
  // the keyboard. Skip switched on at the panel is left as it is. Two fingers held on a touch screen (below)
  // skip in the same way.
  let ctrlSkip = false;
  const startHeldSkip = () => {
    if (vm.skipMode || !inGame() || stage.pause.visible) return;
    ctrlSkip = true;
    vm.skipMode = true;
    if (!stage.uiActive) vm.userAdvance(); // the line on screen moves on at once
  };
  const endCtrlSkip = () => {
    if (!ctrlSkip) return;
    ctrlSkip = false;
    vm.skipMode = false;
    if (stage.pause.visible) stage.pause.refresh();
  };
  window.addEventListener('keyup', (e) => { if (e.key === 'Control') endCtrlSkip(); });
  window.addEventListener('blur', endCtrlSkip);

  // Out of sight (another tab, the window minimised, the phone locked): in a scene the pause panel comes up as
  // Esc brings it, and the game waits there; no sound at all until the page is back, and the opening movie
  // stops where it is.
  let movieStopped = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (!stage.savePanel.visible) openPause(); // the save panel waits for the player anyway, as with Esc
      audio.setHidden(true);
      if (!movieOverlay.hidden && !openingVideo.paused) {
        openingVideo.pause();
        movieStopped = true;
      }
    } else {
      audio.setHidden(false);
      if (movieStopped && !movieOverlay.hidden) openingVideo.play().catch(() => {});
      movieStopped = false;
    }
  });

  // A finger on a touch screen. A tap makes the mouse events the game takes as a click, when the finger lifts;
  // nothing else does, so the rest is taken here, in the game's own terms (it may be drawn turned on an
  // upright phone). One finger held still for LONG_PRESS ms is the right button, the game's "back", where
  // something on screen answers it (a menu, a panel, the album, the save panel); on a gauge, a scroll bar's
  // thumb, arrow or track it presses that and holds it instead, as the left button held down would. With
  // nothing up it does nothing (a right click there moves the line on, which a tap does). Once a finger has
  // moved, its stroke is one of:
  //   'hold'   it set off on something a drag moves (a gauge, a scroll bar's thumb): pressed there and held,
  //            and the pointer follows the finger, as a mouse with its button down;
  //   'pan'    the album's picture is up: it goes with the finger (a mouse moves it by pointing at an edge);
  //   'swipe'  in a scene with no panel up: down at least SWIPE_ROWS rows, more down than across, opens the
  //            pause panel;
  //   'scroll' anywhere else: a list the wheel scrolls goes up and down with the finger.
  // Two fingers ('pair'): on the album's picture they pinch it nearer and further, a turn of the wheel for
  // every PINCH_STEP they move apart or together, the picture going with them; a tap of both is the middle
  // button there (the whole picture again). In a scene, held for SKIP_HOLD ms, they skip for as long as they
  // stay, as Ctrl held does.
  const LONG_PRESS = 500;
  const SKIP_HOLD = 250;
  const PINCH_STEP = 1.25;
  const PAIR_TAP = 400;   // ms: two fingers lifted sooner, unmoved, are a tap of both
  let touch = null;    // the first finger: { id, x, y (where it set off), cx, cy (where it is), from, last (the game's points), kind, t0, timer, target }
  let pair = null;     // two fingers: { pts: id -> { x, y, x0, y0 }, t0, d (their spread at the last turn), moved, pinched, skipping, timer }
  let strokeEnd = -1e9; // when the last stroke or hold ended: a browser may still make a tap of it
  const sceneTouch = () => state.started && !state.ended && movieOverlay.hidden && inGame() && !stage.pause.visible;
  const middle = () => {
    const [a, b] = [...pair.pts.values()];
    return { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 };
  };
  const spread = () => {
    const [a, b] = [...pair.pts.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const longPress = () => {
    if (!touch || touch.kind !== null) return;
    touch.kind = 'long'; // the tap the browser may still make of it is not one
    if (!state.started || state.ended || !onStage({ target: touch.target })) return;
    const at = { clientX: touch.x, clientY: touch.y };
    if (stage.holdAt(at, true)) {
      touch.kind = 'hold';
    } else if (stage.takesBack) {
      stage.pointerDown({ ...at, button: 2 });
      navigator.vibrate?.(15);
    }
  };
  const pairSkip = () => {
    if (!pair || pair.skipping || !sceneTouch()) return;
    pair.skipping = true;
    startHeldSkip();
  };
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !frame.contains(e.target)) return;
    // the mouse events a browser makes of a finger come as it lifts, before any other finger is down: from
    // here on they are this finger's, a tap soon after a stroke included
    if (!touch) strokeEnd = -1e9;
    if (!touch) {
      const from = stage.gamePoint(e);
      touch = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, from, last: from, kind: null, t0: performance.now(), target: e.target };
      touch.timer = setTimeout(longPress, LONG_PRESS);
      return;
    }
    // a second finger joins the first, unless that one has begun a stroke of its own (one moving the album's
    // picture becomes a pinch)
    if (pair || e.pointerId === touch.id || (touch.kind !== null && touch.kind !== 'pan')) return;
    clearTimeout(touch.timer);
    touch.kind = 'pair';
    const at = (x, y) => ({ x, y, x0: x, y0: y });
    pair = { pts: new Map([[touch.id, at(touch.cx, touch.cy)], [e.pointerId, at(e.clientX, e.clientY)]]), t0: performance.now(), moved: false, pinched: false, skipping: false };
    pair.d = spread();
    if (!stage.pans) pair.timer = setTimeout(pairSkip, SKIP_HOLD);
  });
  window.addEventListener('pointermove', (e) => {
    if (pair && pair.pts.has(e.pointerId)) {
      const p = pair.pts.get(e.pointerId);
      const before = middle();
      p.x = e.clientX;
      p.y = e.clientY;
      if (Math.hypot(p.x - p.x0, p.y - p.y0) >= TOUCH_SLOP) pair.moved = true;
      if (stage.pans) {
        const d = spread();
        const dir = d >= pair.d * PINCH_STEP ? 1 : d <= pair.d / PINCH_STEP ? -1 : 0;
        if (dir) {
          pair.d = d;
          pair.pinched = true;
          stage.pinch(dir, middle());
        }
        const a = stage.gamePoint(before);
        const b = stage.gamePoint(middle());
        stage.touchPan(b.x - a.x, b.y - a.y);
      } else if (performance.now() - pair.t0 >= SKIP_HOLD) {
        pairSkip(); // the timer may come late (a page in the background)
      }
      return;
    }
    if (!touch || e.pointerId !== touch.id) return;
    touch.cx = e.clientX;
    touch.cy = e.clientY;
    if (!touch.kind) {
      if (Math.hypot(e.clientX - touch.x, e.clientY - touch.y) < TOUCH_SLOP) {
        if (performance.now() - touch.t0 >= LONG_PRESS) longPress();
        return;
      }
      clearTimeout(touch.timer);
      if (stage.holdAt({ clientX: touch.x, clientY: touch.y })) {
        touch.kind = 'hold';
      } else if (stage.pans) {
        touch.kind = 'pan';
      } else {
        touch.kind = canPause() && !stage.pause.visible && !stage.savePanel.visible ? 'swipe' : 'scroll';
      }
    }
    const p = stage.gamePoint(e);
    if (touch.kind === 'hold') {
      stage.pointTo(e);
    } else if (touch.kind === 'pan') {
      stage.touchPan(p.x - touch.last.x, p.y - touch.last.y);
    } else if (touch.kind === 'swipe') {
      const down = p.y - touch.from.y;
      if (down >= SWIPE_ROWS && down > 2 * Math.abs(p.x - touch.from.x)) {
        touch.kind = 'done';
        openPause();
      }
    } else if (touch.kind === 'scroll') {
      // the finger going up brings the list's later rows up
      stage.touchScroll(touch.last.y - p.y, touch.last === touch.from);
    }
    touch.last = p;
  });
  const endTouch = (e) => {
    if (pair && pair.pts.has(e.pointerId)) {
      // the pair ends when either finger lifts; the other is let be until it lifts too
      clearTimeout(pair.timer);
      if (pair.skipping) endCtrlSkip();
      if (e.type === 'pointerup' && !pair.moved && !pair.pinched && stage.pans && performance.now() - pair.t0 < PAIR_TAP) {
        stage.pointerDown({ ...middle(), button: 1 }); // a tap of both on the album's picture: the middle button
      }
      pair = null;
      if (touch) touch.kind = 'done';
      strokeEnd = performance.now();
    }
    if (!touch || e.pointerId !== touch.id) return;
    clearTimeout(touch.timer);
    // held long enough, though the timer has not come (a page in the background): a hold all the same
    if (!touch.kind && e.type === 'pointerup' && performance.now() - touch.t0 >= LONG_PRESS) longPress();
    if (touch.kind === 'hold') stage.pointerUp({ button: 0 });
    if (touch.kind) strokeEnd = performance.now();
    touch = null;
  };
  window.addEventListener('pointerup', endTouch);
  window.addEventListener('pointercancel', endTouch);
  $('input-import-saves').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (file) await importSaves(file);
    e.target.value = '';
  });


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
      if (!e.repeat) startHeldSkip();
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
  setIcon().catch(() => {}); // Pen Pen as the page's icon (icon.js)
  loadSettings();
  document.documentElement.lang = state.lang;
  applyLayout();
  applyFont();
  loadAlbum();
  audio.setVolumes(state.volumes);
  vm.timingMode = state.timingMode;
  vm.setQuality(state.quality);
  stage.albumSeen = (name) => state.seen.has(albumIndex(name));
  stage.albumSeenIndex = (index) => state.seen.has(index);

  // The game's lists come in once. A load that failed is not kept: the next Start asks again.
  let ready = null;
  let bound = false;
  const load = () => {
    if (ready) return ready;
    const p = (async () => {
      const [infoRes, trRes] = await Promise.all([fetch(at('/api/info')), fetch(at('/api/translations'))]);
      if (!infoRes.ok || !trRes.ok) throw new Error(`the server answered ${infoRes.ok ? trRes.status : infoRes.status}`);
      state.info = await infoRes.json();
      state.translations = await trRes.json();
      loadReached();
      noteReachedFromSaves();
      loadFlow();

      if (!bound) {
        bindEvents();
        bound = true;
      }
      applyLanguage(state.lang, false);
      loadChoices();
    })();
    ready = p;
    p.catch(() => { if (ready === p) ready = null; });
    return p;
  };

  const start = () => bootGame().catch((err) => {
    console.error('[gos-se-web] Start failed:', err);
    showToast(`Startup error: ${err.message}`, 0);
  });
  // Back on a phone, which the Android app passes on as this event (android/): in the game it is Esc, and
  // on the start page, and after Exit Game, it is left to the app, which then steps aside as Back does.
  document.addEventListener('appback', (e) => {
    if ((front && !front.root.hidden) || state.ended) return;
    e.preventDefault();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', cancelable: true }));
  });

  // The original starts with sound the moment it is launched, and so do the port's apps (desktop/, android/),
  // which let their page make sound unasked: they open on the game itself, in the device's language unless
  // the player has picked another in the game.
  if (inApp) {
    await load();
    holdLandscape(); // on a phone: landscape, as after Start (orientation.js)
    start();
    return;
  }

  // A browser lets a page make sound only after the visitor has clicked or pressed a key in it, so there
  // the page opens on the start page (front.js), there while the game's lists come in, and its Start is the
  // click that launches the game.
  front = new FrontPage(frontRoot, {
    lang: state.lang,
    tab: state.frontTab,
    onLanguage: (lang) => {
      if (state.translations) {
        applyLanguage(lang);
      } else {
        // the game's lists are still coming in: they take the language up when they are in
        state.lang = lang;
        state.langChosen = true;
        saveSettings();
        front.setLanguage(lang);
      }
    },
    onPress: () => holdLandscape(), // on a phone: the whole screen, in landscape (orientation.js)
    onStart: async () => {
      await load();
      state.frontTab = 'play';
      saveSettings();
      front.hide();
      start();
    },
  });
  front.show();
  await load();
}

init().catch((err) => {
  console.error('[gos-se-web] Init failed:', err);
  if (front) front.fail(err);
  else showToast(`Startup error: ${err.message}`, 0);
});

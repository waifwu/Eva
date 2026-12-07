import { AudioEngine } from './audio.js';
import { StageRenderer } from './stage.js';
import { ScriptVM } from './vm.js';

const STORAGE_SETTINGS = 'gos_se_web_settings_v1';
const STORAGE_SAVES = 'gos_se_web_saves_v1';
const STORAGE_ALBUM = 'gos_se_web_album_v1';
const SAVE_SLOT_COUNT = 12;

const state = {
  lang: 'en', // 'en' | 'ru' | 'ja'
  timingMode: 'sync', // 'sync' | 'click'
  showJpSub: false,
  volumes: { voice: 0.9, bgm: 0.55, se: 0.75 },
  info: null,
  translations: null,
  ruIdSet: new Set(),
  albumCgs: [],
  albumPage: 0,
  unlockedCgs: new Set(),
  backlog: [],
  currentDialogue: null,
  currentLocation: '',
  currentSceneTitle: '',
  pendingChoices: null,
  pendingCmnd: null,
  onTitle: true,
};

// ---- DOM References ----
const $ = (id) => document.getElementById(id);
const canvas = $('stage-canvas');
const portraitLayer = $('portrait-layer');
const fadeOverlay = $('fade-overlay');
const titleOverlay = $('title-overlay');
const movieOverlay = $('movie-overlay');
const openingVideo = $('opening-video');
const choiceOverlay = $('choice-overlay');
const choiceList = $('choice-list');
const cmndOverlay = $('cmnd-overlay');
const cmndSubmenu = $('cmnd-submenu');
const subtitleOverlay = $('subtitle-overlay');
const speakerBadge = $('speaker-badge');
const locationBadge = $('location-badge');
const subSourceBadge = $('sub-source-badge');
const subtitleBox = $('subtitle-box');
const subtitleImg = $('subtitle-img');
const subtitleText = $('subtitle-text');
const subtitleJpSecondary = $('subtitle-jp-secondary');
const advanceIndicator = $('advance-indicator');
const stageToast = $('stage-toast');

const dlgSaveLoad = $('dlg-saveload');
const dlgSettings = $('dlg-settings');
const dlgBacklog = $('dlg-backlog');
const dlgChapters = $('dlg-chapters');
const dlgAlbum = $('dlg-album');
const dlgLightbox = $('dlg-lightbox');

const pauseDrawer = $('pause-drawer');
const drawerOpenBtn = $('drawer-open');
const drawerCloseBtn = $('drawer-close');
const drawerScroller = pauseDrawer.querySelector('.Drawer-scroller');
const drawerSheet = pauseDrawer.querySelector('.Drawer-sheet');

const audio = new AudioEngine();
const stage = new StageRenderer(canvas, portraitLayer, fadeOverlay);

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
  } catch { /* ignore */ }
}

function saveSettings() {
  localStorage.setItem(STORAGE_SETTINGS, JSON.stringify({
    lang: state.lang,
    timingMode: state.timingMode,
    showJpSub: state.showJpSub,
    volumes: state.volumes,
  }));
}

function loadSaves() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_SAVES) || '{}');
  } catch {
    return {};
  }
}

function writeSaves(saves) {
  localStorage.setItem(STORAGE_SAVES, JSON.stringify(saves));
  refreshContinueButton();
}

function loadUnlockedAlbum() {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_ALBUM) || '[]');
    state.unlockedCgs = new Set(arr);
  } catch {
    state.unlockedCgs = new Set();
  }
}

function unlockCg(cgName) {
  if (!cgName || state.unlockedCgs.has(cgName)) return;
  state.unlockedCgs.add(cgName);
  localStorage.setItem(STORAGE_ALBUM, JSON.stringify(Array.from(state.unlockedCgs)));
}

// ---- Localization Helpers ----
const EXTRA_UI_LABELS = {
  en: { pauseTitle: 'Paused', resume: 'Resume', returnTitle: 'Return to Title' },
  ru: { pauseTitle: 'Пауза', resume: 'Продолжить', returnTitle: 'В главное меню' },
  ja: { pauseTitle: 'ポーズ', resume: '再開', returnTitle: 'タイトルへ戻る' },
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

function localizeLocation(locJp, fallbackTitle = '') {
  if (state.lang === 'ja') return locJp || fallbackTitle || '';
  if (locJp) {
    const entry = state.translations?.locations?.[locJp];
    if (entry) return entry[state.lang] || entry.en || '';
  }
  if (fallbackTitle) {
    const entry = state.translations?.locations?.[fallbackTitle];
    if (entry) return entry[state.lang] || entry.en || '';
  }
  return '';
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

function showToast(msg) {
  stageToast.textContent = msg;
  stageToast.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { stageToast.hidden = true; }, 2000);
}

// ---- Subtitle Rendering ----
function syncSubtitleOverlayVisibility() {
  const hasContent = Boolean(state.currentDialogue) || !locationBadge.hidden;
  subtitleOverlay.hidden = state.onTitle || !hasContent;
}

function renderCurrentDialogue() {
  const dlg = state.currentDialogue;
  if (!dlg) {
    speakerBadge.hidden = true;
    subSourceBadge.hidden = true;
    subtitleImg.hidden = true;
    subtitleImg.removeAttribute('src');
    subtitleText.hidden = true;
    subtitleJpSecondary.hidden = true;
    syncSubtitleOverlayVisibility();
    return;
  }

  const spk = localizeSpeaker(dlg.speaker);
  speakerBadge.textContent = spk;
  speakerBadge.hidden = !spk;

  if (state.lang === 'ja') {
    subtitleImg.hidden = true;
    subtitleText.textContent = dlg.jp || '';
    subtitleText.hidden = false;
    subtitleJpSecondary.hidden = true;
    subSourceBadge.textContent = '日本語 (2006 SE)';
    subSourceBadge.className = 'sub-source-badge';
    subSourceBadge.hidden = false;
  } else {
    subtitleText.hidden = true;
    const isRu = state.lang === 'ru';
    const hasRuBmp = state.ruIdSet.has(dlg.id);
    // For new 2006 SE scenes in RU mode, server automatically serves authentic 2006 SE English bitmap!
    subtitleImg.src = `/api/sub/${state.lang}/${encodeURIComponent(dlg.id)}`;
    subtitleImg.alt = dlg.jp || dlg.id;
    subtitleImg.hidden = false;

    if (isRu && hasRuBmp) {
      subSourceBadge.textContent = 'RU · 1997 Patch';
      subSourceBadge.className = 'sub-source-badge';
    } else if (isRu && !hasRuBmp) {
      subSourceBadge.textContent = '2006 SE Scene · EN';
      subSourceBadge.className = 'sub-source-badge se-en';
    } else {
      subSourceBadge.textContent = 'EN · 2006 SE';
      subSourceBadge.className = 'sub-source-badge';
    }
    subSourceBadge.hidden = false;

    if (state.showJpSub && dlg.jp) {
      subtitleJpSecondary.textContent = dlg.jp;
      subtitleJpSecondary.hidden = false;
    } else {
      subtitleJpSecondary.hidden = true;
    }
  }
  syncSubtitleOverlayVisibility();
}

function renderLocationBadge() {
  const txt = localizeLocation(state.currentLocation, state.currentSceneTitle);
  locationBadge.textContent = txt ? `◆ ${txt}` : '';
  locationBadge.hidden = !txt;
  syncSubtitleOverlayVisibility();
}

// ---- Choice & Adventure Command UI ----
function renderChoices(items) {
  state.pendingChoices = items;
  choiceList.innerHTML = '';
  items.forEach((item, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-btn';
    btn.textContent = localizeChoiceLabel(item.labelEn, item.labelJp);
    btn.addEventListener('click', () => {
      choiceOverlay.hidden = true;
      state.pendingChoices = null;
      vm.selectChoice(idx);
    });
    choiceList.appendChild(btn);
  });
  choiceOverlay.hidden = false;
}

function renderCmndHud(cfg) {
  state.pendingCmnd = cfg;
  cmndSubmenu.hidden = true;
  cmndSubmenu.innerHTML = '';

  const btnLook = $('cmnd-look');
  const btnTalk = $('cmnd-talk');
  const btnThink = $('cmnd-think');
  const btnMove = $('cmnd-move');
  const btnSys = $('cmnd-system');

  const hasLook = Boolean(cfg.look || cfg.lookList.length > 0);
  const hasTalk = Boolean(cfg.talk || cfg.talkList.length > 0);
  const hasThink = Boolean(cfg.think);
  const hasMove = Boolean(cfg.move || cfg.moveList.length > 0);

  btnLook.disabled = !hasLook;
  btnTalk.disabled = !hasTalk;
  btnThink.disabled = !hasThink;
  btnMove.disabled = !hasMove;
  btnSys.disabled = false;

  const openSubmenu = (list) => {
    cmndSubmenu.innerHTML = '';
    for (const item of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cmnd-sub-btn';
      b.textContent = localizeCmndLabel(item.labelEn, item.target);
      b.addEventListener('click', () => {
        cmndOverlay.hidden = true;
        cmndSubmenu.hidden = true;
        state.pendingCmnd = null;
        vm.selectCmnd({ target: item.target, isCall: item.isCall });
      });
      cmndSubmenu.appendChild(b);
    }
    cmndSubmenu.hidden = false;
  };

  btnLook.onclick = () => {
    if (cfg.lookList.length > 0) return openSubmenu(cfg.lookList);
    if (cfg.look) { cmndOverlay.hidden = true; state.pendingCmnd = null; vm.selectCmnd(cfg.look); }
  };
  btnTalk.onclick = () => {
    if (cfg.talkList.length > 0) return openSubmenu(cfg.talkList);
    if (cfg.talk) { cmndOverlay.hidden = true; state.pendingCmnd = null; vm.selectCmnd(cfg.talk); }
  };
  btnThink.onclick = () => {
    if (cfg.think) { cmndOverlay.hidden = true; state.pendingCmnd = null; vm.selectCmnd(cfg.think); }
  };
  btnMove.onclick = () => {
    if (cfg.moveList.length > 0) return openSubmenu(cfg.moveList);
    if (cfg.move) { cmndOverlay.hidden = true; state.pendingCmnd = null; vm.selectCmnd(cfg.move); }
  };
  btnSys.onclick = () => {
    cmndOverlay.hidden = true;
    state.pendingCmnd = null;
    vm.selectCmnd({ type: 'system' });
  };

  cmndOverlay.hidden = false;
}

// ---- Opening Movie ----
function playOpeningMovie() {
  return new Promise((resolve) => {
    audio.stopAll();
    movieOverlay.hidden = false;
    openingVideo.src = '/movie/opening.mp4';
    openingVideo.currentTime = 0;
    openingVideo.volume = state.volumes.bgm;

    const cleanup = () => {
      openingVideo.pause();
      openingVideo.removeEventListener('ended', cleanup);
      $('btn-skip-movie').removeEventListener('click', cleanup);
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
    openingVideo.addEventListener('ended', cleanup);
    $('btn-skip-movie').addEventListener('click', cleanup);
    window.addEventListener('keydown', onKey);
    openingVideo.play().catch(() => {
      // If autoplay muted required, allow user to click video or skip
    });
  });
}

// ---- Title Screen ----
async function enterTitleScreen() {
  vm.stop();
  state.onTitle = true;
  state.currentDialogue = null;
  state.currentLocation = '';
  state.currentSceneTitle = '';
  renderCurrentDialogue();
  renderLocationBadge();
  choiceOverlay.hidden = true;
  cmndOverlay.hidden = true;
  titleOverlay.hidden = false;
  refreshContinueButton();
  await stage.showTitleScreen();
  audio.playBgm('bfit', true, true); // BAREFOOT IN THE PARK (official title screen BGM!)
}

function refreshContinueButton() {
  const saves = loadSaves();
  const hasAny = Object.keys(saves).length > 0;
  $('btn-title-continue').hidden = !hasAny;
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
    onLocation(loc, sceneTitle) {
      state.currentLocation = loc;
      state.currentSceneTitle = sceneTitle;
      renderLocationBadge();
    },
    onChoices(items) {
      renderChoices(items);
    },
    onCmnd(cfg) {
      renderCmndHud(cfg);
    },
    onHideOverlays() {
      choiceOverlay.hidden = true;
      cmndOverlay.hidden = true;
      cmndSubmenu.hidden = true;
    },
    onUnlockCg(cgName) {
      unlockCg(cgName);
    },
    onWaiting(isWaiting) {
      advanceIndicator.hidden = !isWaiting;
    },
    onTitle() {
      enterTitleScreen();
    },
    onMovie() {
      return playOpeningMovie();
    },
    onSaveModal() {
      return new Promise((resolve) => {
        openSaveLoadDialog();
        const onClose = () => {
          dlgSaveLoad.removeEventListener('close', onClose);
          resolve();
        };
        dlgSaveLoad.addEventListener('close', onClose);
      });
    },
    onOpenAlbum() {
      enterTitleScreen().then(() => openAlbumDialog());
    },
    onOpenSettings() {
      enterTitleScreen().then(() => openSettingsDialog());
    },
  },
});

// ---- Side Pause Drawer (following modern-web-guidance navigation-drawer) ----
function syncPauseState() {
  const anyDialogOpen = Boolean(document.querySelector('dialog[open]'));
  if (!state.onTitle && vm.running) {
    vm.setPaused(anyDialogOpen);
  } else {
    vm.setPaused(false);
  }
}

function updateDrawerContext() {
  const inGame = !state.onTitle;
  $('drawer-playback-group').hidden = !inGame;
  $('btn-backlog').hidden = !inGame;
  $('btn-to-title').hidden = !inGame;
  $('pause-drawer-title').textContent = inGame ? t('pauseTitle') : t('title');
}

let drawerHasOpened = false;

async function openDrawer() {
  if (pauseDrawer.open || !movieOverlay.hidden) return;
  drawerHasOpened = false;
  updateDrawerContext();
  pauseDrawer.showModal();
  syncPauseState();

  // Fallback for browsers without scroll-initial-target support
  if (!CSS.supports('scroll-initial-target', 'nearest')) {
    drawerScroller.scrollTo({ left: drawerScroller.offsetWidth, behavior: 'instant' });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
  drawerScroller.scrollTo({ left: 0, behavior: 'auto' });
}

function closeDrawer() {
  if (!pauseDrawer.open) return;
  drawerHasOpened = true;
  drawerScroller.scrollTo({ left: drawerScroller.offsetWidth, behavior: 'auto' });
}

function closeDrawerInstant() {
  if (!pauseDrawer.open) return;
  drawerHasOpened = false;
  pauseDrawer.close();
  drawerOpenBtn.setAttribute('aria-expanded', 'false');
  syncPauseState();
}

function setupPauseDrawer() {
  const onDrawerOpened = () => {
    drawerHasOpened = true;
    drawerOpenBtn.setAttribute('aria-expanded', 'true');
  };
  const onDrawerClosed = () => {
    if (!pauseDrawer.open || !drawerHasOpened) return;
    drawerHasOpened = false;
    pauseDrawer.close();
    drawerOpenBtn.setAttribute('aria-expanded', 'false');
    syncPauseState();
  };

  const visibleThreshold = 1 / Math.max(320, window.innerWidth);
  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries.at(-1);
      if (!entry) return;
      if (entry.intersectionRatio >= 0.99) onDrawerOpened();
      else if (entry.intersectionRatio < visibleThreshold) onDrawerClosed();
    },
    { root: pauseDrawer, threshold: [visibleThreshold, 0.99] },
  );
  observer.observe(drawerSheet);

  // Backdrop fade fallback when scroll-driven animations are unsupported
  if (!CSS.supports('animation-timeline: scroll()')) {
    drawerScroller.addEventListener('scroll', () => {
      const w = drawerSheet.offsetWidth || 1;
      const ratio = Math.max(0, Math.min(1, 1 - drawerScroller.scrollLeft / w));
      pauseDrawer.style.setProperty('--drawer-backdrop', String(ratio));
    });
  }

  drawerOpenBtn.addEventListener('click', openDrawer);
  drawerCloseBtn.addEventListener('click', closeDrawer);
  $('btn-drawer-resume').addEventListener('click', closeDrawer);

  // Light-dismiss when tapping outside the side sheet
  pauseDrawer.addEventListener('click', (event) => {
    if (!drawerSheet.contains(event.target)) closeDrawer();
  });

  // Slide out smoothly on Escape
  pauseDrawer.addEventListener('cancel', (event) => {
    if (event.cancelable) {
      event.preventDefault();
      closeDrawer();
    }
  });
  pauseDrawer.addEventListener('close', () => {
    drawerOpenBtn.setAttribute('aria-expanded', 'false');
    syncPauseState();
  });
}

// ---- Modals (Native <dialog> with closedby="any" + fallback) ----
function openDialog(dlg) {
  if (!dlg.open) {
    dlg.showModal();
    syncPauseState();
  }
}

function setupDialogFallbacks() {
  // Mandatory fallback per modern-web-guidance `dialog` & `light-dismiss-a-dialog`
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

  // Range slider CSS progress fallback for browsers without accent-color
  if (!CSS.supports('accent-color', 'auto')) {
    document.querySelectorAll('input[type="range"]').forEach((slider) => {
      const sync = () => slider.style.setProperty('--progress', `${slider.value}%`);
      sync();
      slider.addEventListener('input', sync);
    });
  }
}

function openSaveLoadDialog() {
  const grid = $('save-slots-grid');
  const saves = loadSaves();
  grid.innerHTML = '';

  for (let slot = 1; slot <= SAVE_SLOT_COUNT; slot++) {
    const rec = saves[slot];
    const card = document.createElement('div');
    card.className = 'save-slot-card';

    const thumb = document.createElement('div');
    thumb.className = 'save-slot-thumb';
    if (rec?.thumb) {
      const im = document.createElement('img');
      im.src = rec.thumb;
      im.alt = `Slot ${slot}`;
      thumb.appendChild(im);
    } else {
      thumb.textContent = t('emptySlot');
    }

    const title = document.createElement('div');
    title.className = 'save-slot-title';
    title.textContent = `#${String(slot).padStart(2, '0')} · ${
      rec ? (localizeLocation(rec.vmState.location, rec.vmState.sceneTitle) || rec.vmState.scriptStem.toUpperCase()) : t('emptySlot')
    }`;

    const meta = document.createElement('div');
    meta.className = 'save-slot-meta';
    meta.textContent = rec ? new Date(rec.savedAt).toLocaleString() : '—';

    const actions = document.createElement('div');
    actions.className = 'save-slot-actions';

    if (!state.onTitle && vm.script) {
      const bSave = document.createElement('button');
      bSave.type = 'button';
      bSave.className = 'small-btn';
      bSave.textContent = t('saveHere');
      bSave.onclick = () => {
        const cur = loadSaves();
        cur[slot] = {
          savedAt: Date.now(),
          thumb: stage.captureThumbnail(),
          vmState: vm.exportState(),
        };
        writeSaves(cur);
        showToast(`${t('save')} #${slot}`);
        openSaveLoadDialog();
      };
      actions.appendChild(bSave);
    }

    if (rec) {
      const bLoad = document.createElement('button');
      bLoad.type = 'button';
      bLoad.className = 'small-btn';
      bLoad.textContent = t('loadSlot');
      bLoad.onclick = async () => {
        dlgSaveLoad.close();
        state.onTitle = false;
        titleOverlay.hidden = true;
        await vm.importState(rec.vmState);
        showToast(`${t('load')} #${slot}`);
      };
      actions.appendChild(bLoad);

      const bDel = document.createElement('button');
      bDel.type = 'button';
      bDel.className = 'small-btn';
      bDel.textContent = t('deleteSlot');
      bDel.onclick = () => {
        const cur = loadSaves();
        delete cur[slot];
        writeSaves(cur);
        openSaveLoadDialog();
      };
      actions.appendChild(bDel);
    }

    card.append(thumb, title, meta, actions);
    grid.appendChild(card);
  }
  openDialog(dlgSaveLoad);
}

function openSettingsDialog() {
  $('set-lang').value = state.lang;
  $('set-timing').value = state.timingMode;
  $('set-vol-voice').value = String(Math.round(state.volumes.voice * 100));
  $('out-vol-voice').textContent = `${Math.round(state.volumes.voice * 100)}%`;
  $('set-vol-bgm').value = String(Math.round(state.volumes.bgm * 100));
  $('out-vol-bgm').textContent = `${Math.round(state.volumes.bgm * 100)}%`;
  $('set-vol-se').value = String(Math.round(state.volumes.se * 100));
  $('out-vol-se').textContent = `${Math.round(state.volumes.se * 100)}%`;
  $('set-show-jp').checked = state.showJpSub;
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
        im.src = `/api/sub/${state.lang}/${encodeURIComponent(item.id)}`;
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
      state.onTitle = false;
      titleOverlay.hidden = true;
      await vm.startScript(ch.id, ch.label === '0,0' ? '' : ch.label, true);
    };
    list.appendChild(btn);
  }
  openDialog(dlgChapters);
}

const ALBUM_PAGE_SIZE = 24;

function renderAlbumPage() {
  const grid = $('album-grid');
  grid.innerHTML = '';
  const total = state.albumCgs.length;
  const totalPages = Math.max(1, Math.ceil(total / ALBUM_PAGE_SIZE));
  state.albumPage = Math.max(0, Math.min(totalPages - 1, state.albumPage));
  $('album-counter').textContent = `${state.unlockedCgs.size} / ${total}`;
  $('album-page-info').textContent = `${state.albumPage + 1} / ${totalPages}`;
  $('btn-album-prev').disabled = state.albumPage <= 0;
  $('btn-album-next').disabled = state.albumPage >= totalPages - 1;

  const start = state.albumPage * ALBUM_PAGE_SIZE;
  const slice = state.albumCgs.slice(start, start + ALBUM_PAGE_SIZE);

  for (const cg of slice) {
    const unlocked = state.unlockedCgs.has(cg);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = unlocked ? 'album-card' : 'album-card locked';
    if (unlocked) {
      const im = document.createElement('img');
      im.src = `/api/img/${encodeURIComponent(cg)}`;
      im.alt = cg.toUpperCase();
      card.appendChild(im);
      card.onclick = () => {
        $('dlg-lightbox-title').textContent = cg.toUpperCase();
        $('lightbox-img').src = `/api/img/${encodeURIComponent(cg)}`;
        openDialog(dlgLightbox);
      };
    } else {
      card.disabled = true;
      card.textContent = '???';
    }
    grid.appendChild(card);
  }
}

function openAlbumDialog() {
  renderAlbumPage();
  openDialog(dlgAlbum);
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
  document.querySelectorAll('[data-lang]').forEach((el) => {
    el.classList.toggle('active', el.dataset.lang === newLang);
  });

  updateDrawerContext();
  stage.refreshPortraitNames();
  renderCurrentDialogue();
  renderLocationBadge();
  if (state.pendingChoices && !choiceOverlay.hidden) renderChoices(state.pendingChoices);
  if (state.pendingCmnd && !cmndOverlay.hidden) renderCmndHud(state.pendingCmnd);
}

// ---- Event Bindings ----
function bindEvents() {
  // Language toggles (title bar & HUD)
  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => applyLanguage(btn.dataset.lang));
  });

  // Title buttons
  $('btn-title-start').addEventListener('click', async () => {
    state.onTitle = false;
    titleOverlay.hidden = true;
    await vm.startScript('ava011', '', true);
  });
  $('btn-title-continue').addEventListener('click', async () => {
    const saves = loadSaves();
    const latest = Object.values(saves).sort((a, b) => b.savedAt - a.savedAt)[0];
    if (!latest) return;
    state.onTitle = false;
    titleOverlay.hidden = true;
    await vm.importState(latest.vmState);
  });
  $('btn-title-load').addEventListener('click', () => openSaveLoadDialog());
  $('btn-title-chapters').addEventListener('click', () => openChaptersDialog());
  $('btn-title-album').addEventListener('click', () => openAlbumDialog());
  $('btn-title-movie').addEventListener('click', async () => {
    await playOpeningMovie();
    if (state.onTitle) audio.playBgm('bfit', true, true);
  });
  $('btn-title-settings').addEventListener('click', () => openSettingsDialog());

  // Stage & Subtitle click to advance
  canvas.addEventListener('click', () => {
    if (!state.onTitle && choiceOverlay.hidden && cmndOverlay.hidden) vm.userAdvance();
  });
  subtitleOverlay.addEventListener('click', () => {
    if (!state.onTitle && choiceOverlay.hidden && cmndOverlay.hidden) vm.userAdvance();
  });

  // Side Drawer controls
  $('btn-auto').addEventListener('click', (e) => {
    vm.autoMode = !vm.autoMode;
    e.currentTarget.classList.toggle('active', vm.autoMode);
    if (vm.autoMode) {
      closeDrawer();
      vm.userAdvance();
    }
  });
  $('btn-skip').addEventListener('click', (e) => {
    vm.skipMode = !vm.skipMode;
    e.currentTarget.classList.toggle('active', vm.skipMode);
    if (vm.skipMode) {
      closeDrawer();
      vm.userAdvance();
    }
  });
  $('btn-backlog').addEventListener('click', () => { closeDrawerInstant(); openBacklogDialog(); });
  $('btn-saveload').addEventListener('click', () => { closeDrawerInstant(); openSaveLoadDialog(); });
  $('btn-chapters').addEventListener('click', () => { closeDrawerInstant(); openChaptersDialog(); });
  $('btn-album').addEventListener('click', () => { closeDrawerInstant(); openAlbumDialog(); });
  $('btn-settings').addEventListener('click', () => { closeDrawerInstant(); openSettingsDialog(); });
  $('btn-to-title').addEventListener('click', () => { closeDrawerInstant(); enterTitleScreen(); });
  $('btn-fullscreen').addEventListener('click', () => {
    closeDrawer();
    const frame = document.querySelector('.viewport-frame');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else frame.requestFullscreen?.().catch(() => {});
  });

  // Settings controls
  $('set-lang').addEventListener('change', (e) => applyLanguage(e.target.value));
  $('set-timing').addEventListener('change', (e) => {
    state.timingMode = e.target.value;
    vm.timingMode = state.timingMode;
    saveSettings();
  });
  $('set-vol-voice').addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    state.volumes.voice = v;
    $('out-vol-voice').textContent = `${e.target.value}%`;
    audio.setVolumes({ voice: v });
    saveSettings();
  });
  $('set-vol-bgm').addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    state.volumes.bgm = v;
    $('out-vol-bgm').textContent = `${e.target.value}%`;
    audio.setVolumes({ bgm: v });
    saveSettings();
  });
  $('set-vol-se').addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    state.volumes.se = v;
    $('out-vol-se').textContent = `${e.target.value}%`;
    audio.setVolumes({ se: v });
    saveSettings();
  });
  $('set-show-jp').addEventListener('change', (e) => {
    state.showJpSub = e.target.checked;
    saveSettings();
    renderCurrentDialogue();
  });

  // Save JSON export / import
  $('btn-export-saves').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(loadSaves(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'gos-se-web-saves.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('btn-import-saves').addEventListener('click', () => $('input-import-saves').click());
  $('input-import-saves').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      writeSaves(parsed);
      openSaveLoadDialog();
      showToast('Saves imported');
    } catch {
      showToast('Invalid JSON');
    }
    e.target.value = '';
  });

  // Album unlock all & pagination
  $('btn-unlock-album').addEventListener('click', () => {
    state.albumCgs.forEach((cg) => state.unlockedCgs.add(cg));
    localStorage.setItem(STORAGE_ALBUM, JSON.stringify(Array.from(state.unlockedCgs)));
    renderAlbumPage();
  });
  $('btn-album-prev').addEventListener('click', () => {
    if (state.albumPage > 0) {
      state.albumPage--;
      renderAlbumPage();
    }
  });
  $('btn-album-next').addEventListener('click', () => {
    const totalPages = Math.ceil(state.albumCgs.length / ALBUM_PAGE_SIZE);
    if (state.albumPage < totalPages - 1) {
      state.albumPage++;
      renderAlbumPage();
    }
  });

  // Keyboard shortcuts (Esc / Backspace toggles Side Pause Drawer; Space/Enter advances; L cycles language)
  window.addEventListener('keydown', (e) => {
    if (!movieOverlay.hidden) return;
    const tag = document.activeElement?.tagName;
    const inEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if (e.key === 'Backspace' && !inEditable) {
      e.preventDefault();
      const openSubModal = document.querySelector('dialog.game-dialog[open]');
      if (openSubModal) {
        openSubModal.close();
      } else if (pauseDrawer.open) {
        closeDrawer();
      } else {
        openDrawer();
      }
      return;
    }

    if (e.key === 'Escape') {
      if (!document.querySelector('dialog[open]')) {
        e.preventDefault();
        openDrawer();
      }
      return;
    }

    if (document.querySelector('dialog[open]')) return;

    if (e.code === 'Space' || e.code === 'Enter') {
      if (tag === 'BUTTON') return;
      if (!state.onTitle && choiceOverlay.hidden && cmndOverlay.hidden) {
        e.preventDefault();
        vm.userAdvance();
      }
    } else if (e.key === 'l' || e.key === 'L') {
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
  loadUnlockedAlbum();
  setupDialogFallbacks();
  setupPauseDrawer();
  stage.setSpeakerLocalizer(localizeSpeaker);
  audio.setVolumes(state.volumes);
  vm.timingMode = state.timingMode;

  const [infoRes, trRes, subManRes, albumRes] = await Promise.all([
    fetch('/api/info'),
    fetch('/api/translations'),
    fetch('/api/sub-manifest'),
    fetch('/api/album'),
  ]);
  state.info = await infoRes.json();
  state.translations = await trRes.json();
  const subMan = await subManRes.json();
  state.ruIdSet = new Set(subMan.ruIds || []);
  const albumData = await albumRes.json();
  state.albumCgs = albumData.cgs || [];

  bindEvents();
  applyLanguage(state.lang);
  await enterTitleScreen();
}

init().catch((err) => {
  console.error('[gos-se-web] Init failed:', err);
  $('title-status').textContent = `Startup error: ${err.message}`;
});

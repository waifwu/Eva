/**
 * The page the port opens on. A browser lets a page make sound only after a click, so the game cannot start
 * the moment the page opens as the original does on launch; this page is where that click is made. It has
 * four tabs: what the port is (About), the port's apps (Download; left out inside an app), Play, where the language is chosen and the
 * game is started, and Play More, with links to five more games, Girlfriend of Steel 2nd, Secret of Evangelion,
 * Ayanami Raising Project, Neon Genesis Evangelion 2 and Detective Evangelion.
 *
 * It is dressed as the game's title screen and panels. The ground, the lettering and the copyright line are
 * the title's own pictures (BG02, BG02tl01, BG02tl02, BG02COPY), read from the game's files like
 * every other picture. The tabs and Start are the title menu's boxes (select2) with the port's orange light
 * in their glass, and the chosen one flashes as the title's does before it goes on. The pages are the Pause
 * Panel's screen: the honeycomb, brackets in the corners, the head with its warning stripes, capitals and
 * the orange line work. Its text is in a plain sans-serif face, headings and plates included: easier to read
 * than the panel's serif, which only the logo's stand-in keeps.
 *
 * Unlike the panels it is page content rather than a picture on the canvas: its text wraps in every
 * language, the page scrolls, the link can be followed and the tabs work from the keyboard.
 */
import { panelWords, menuLabel } from './ui-words.js';
import { letter } from './lettering.js';
import { at, staticCopy } from './site.js';

// the port's apps do not show this page: they open on the game itself (main.js, init)
const TABS = ['about', 'download', 'play', 'games'];
const LANGS = ['en', 'ru', 'es', 'pt', 'ja'];
const LANG_NAMES = { en: 'English', ru: 'Русский', es: 'Español', pt: 'Português (BR)', ja: '日本語' };
const REPO = 'https://github.com/waifwu/Eva';
const REPO_TEXT = 'github.com/waifwu/Eva';
// Five more games, on Play More: each a site of its own.
const GAMES = {
  second: 'https://second.ayanami.date/',
  secret: 'https://secret.ayanami.date/',
  raising: 'https://rei.ayanami.date/',
  eva2: 'https://eva.ayanami.date/',
  detective: 'https://detective.ayanami.date/',
};
// The port's apps, each a file of the newest release under a name that stays the same from release to
// release (desktop/, android/), so that its address here starts the download of the newest one.
const RELEASE = `${REPO}/releases/latest/download`;
const APPS = {
  windows: `${RELEASE}/GirlfriendOfSteel-Setup.exe`,
  mac: `${RELEASE}/GirlfriendOfSteel.dmg`,
  android: `${RELEASE}/GirlfriendOfSteel.apk`,
};
// An Android phone and a Mac are shown their own app first. (An iPad says it is a Mac; it has a touch
// screen, which no Mac has.)
const APP_ORDER = /Android/i.test(navigator.userAgent) ? ['android', 'windows', 'mac']
  : /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints < 2 ? ['mac', 'windows', 'android']
    : ['windows', 'mac', 'android'];
// Pictures of the port's three main extras, taken from the port early in the story (Chapters 1 and 2).
// Whose the fan translations are. English: the PSP translation, where its makers publish it. Russian: the pages of those it came
// from, by the names they go by: the two the 1997 patch came from, and Планета Мисато, who translated the scenes new in 2006. Spanish: the
// patch names its makers in its own first lines, which the credit's words repeat; it has no site to link. Portuguese:
// who contributed it to the port.
const CREDITS = {
  en: [{ name: 'github.com/tehmugi/patches_release', href: 'https://github.com/tehmugi/patches_release' }],
  ru: [
    { name: 'Living FLCL', href: 'https://vk.ru/living_flcl' },
    { name: 'Evangelion Not End', href: 'https://evanotend.com/' },
    { name: 'Планета Мисато', href: 'https://vk.ru/ourlittleplanet' },
  ],
  es: [],
  pt: [{ name: 'Caio', href: 'https://github.com/caioincau' }],
};

const SHOTS = [
  { src: '/img/about-flowchart.webp', width: 768, height: 500 },
  { src: '/img/about-hint.webp', width: 768, height: 500 },
  { src: '/img/about-wide.webp', width: 768, height: 416 },
];

// The title menu's box: the top left 180 x 59 of select2, its glass made see-through as the game does it
// (Select02's ALPHA_PATCH).
const BOX = { w: 180, h: 59, glass: { x0: 14, y0: 12, x1: 255, y1: 46, alpha: 119 } };
// The chosen box flashes bright, plain, bright, plain for 31 frames before the game goes on (Select02).
const FLASH_MS = Math.round((31 * 1000) / 60);
// The screen's honeycomb as the Pause Panel draws it: hexagons of 22 px, lines of faint orange. The tile is
// two columns wide and ten rows high, so it repeats with no visible seam.
const HEX = { r: 22, line: 'rgba(243, 152, 0, 0.07)', cols: 2, rows: 10 };

const WORDS = {
  en: {
    title: { main: 'Neon Genesis Evangelion: Girlfriend of Steel', se: 'Special Edition', text: 'Neon Genesis Evangelion: Girlfriend of Steel Special Edition' },
    tabsLabel: 'Pages',
    tabs: { about: 'About', download: 'Download', play: 'Play', games: 'Play More' },
    games: {
      go: 'Play',
      list: {
        second: {
          title: 'Girlfriend of Steel 2nd',
          text: 'The sequel, GAINAX\'s 2003 PC game. It plays in English, Russian, Spanish or Japanese, with a message log and a flowchart of its routes. There are apps for Windows, macOS and Android.',
        },
        secret: {
          title: 'Secret of Evangelion',
          text: 'The 2006 PlayStation 2 visual novel, with its Japanese voices, artwork, music and movies. It plays in English, Spanish or Japanese. There are apps for Windows, macOS and Android.',
        },
        raising: {
          title: 'Ayanami Raising Project',
          text: 'The game where you look after Rei or Asuka and plan her weeks, with its PC, PlayStation 2 and Nintendo DS versions joined into one. It plays in English, Spanish or Japanese. There are apps for Windows, macOS and Android.',
        },
        eva2: {
          title: 'Neon Genesis Evangelion 2',
          text: 'The game where you live in Tokyo-3 as Shinji, Asuka and others, and fight the Angels in the Evas. It joins the 18 scenarios of the PSP version with two from the PlayStation 2 version. It plays in English, Spanish or Japanese. There are apps for Windows, macOS and Android.',
        },
        detective: {
          title: 'Detective Evangelion',
          text: 'The 2007 PlayStation 2 game where Shinji investigates murders, questions witnesses and proves in court which suspect is an Angel in human form. It plays in English, Spanish or Japanese. There are apps for Windows, macOS and Android.',
        },
      },
    },
    credits: {
      en: { title: 'English translation', text: 'The English subtitles and choices are an edited version of the PSP fan translation by Mugi and xyz. Their translation:' },
      ru: { title: 'Russian translation', text: 'The Russian subtitles come from the fan translation by:' },
      es: { title: 'Spanish translation', text: 'The Spanish subtitles come from the fan translation by Fansubs of Steel: Masterjuantex translated it from EclipseZeta\'s English, and roxfan edited and rebuilt it.' },
      pt: { title: 'Portuguese translation', text: 'The Brazilian Portuguese subtitles and menus were contributed to this port by:' },
    },
    heads: { about: 'About', download: 'Download', play: 'Play', games: 'Play More' },
    status: 'WEB PORT',
    foot: {
      about: 'Esc in a scene opens the Pause Panel',
      download: '',
      play: 'Choose a language and click Start',
      games: 'Each game is a site of its own, with its own saves',
    },
    about: {
      lead: [
        'A port of Neon Genesis Evangelion: Girlfriend of Steel Special Edition, the 2006 Windows release, that plays in a web browser.',
        'It runs the game\'s own 62 scripts on the game\'s own files: the pictures, voices, music, menus and timing are the original\'s, in English, Russian, Spanish, Portuguese or Japanese.',
      ],
      // the end of the last lead paragraph, so it starts with the space between the two (Japanese has none):
      // where the game's files come from, a static copy such as the site or a folder on the server's computer
      files: {
        site: ' This site brings the game\'s files with it, so there is nothing to install and no copy of the game to bring.',
        folder: ' It reads them from a copy of the 2006 Special Edition, in a folder on this computer.',
      },
      addsTitle: 'What the port adds',
      addsLead: 'The extras are on the Pause Panel, which Esc opens in a scene. It is made from the save panel\'s own artwork, so it looks like a panel of the game.',
      main: [
        {
          where: 'Pause Panel ▸ Flowchart',
          title: 'Flowchart',
          text: 'The story\'s five choices on one chart, from the prologue to the endings. The answer picked in this game is lit, and a click on a choice goes back to it with its window open.',
          shot: 'The Flowchart early in the story: the first chapters, then a choice not yet read',
        },
        {
          where: 'Pause Panel ▸ Hint',
          title: 'Hint',
          text: 'In the exploration parts, the fewest look, talk, think and move picks that take the story on from where you are. It plays ahead on a copy of your game, so what you have already seen counts.',
          shot: 'The Hint page at the school\'s shoe lockers: move to the corridor, then to the classroom, and the story goes on',
        },
        {
          where: 'Settings ▸ Layout',
          title: 'Wide layout',
          text: 'Story scenes fill the browser window, with the lines and faces on the picture instead of in a black band under it. The original\'s layout is one switch away.',
          shot: 'A school scene in the wide layout, the face and the line on the picture',
        },
      ],
      more: [
        { title: 'Skip', text: 'Hold Ctrl to skip. The voice keeps in step, so the scene goes on from where you let go.' },
        { title: 'Quick save and load', text: 'On the Pause Panel\'s lamp keys. A quick load plays the scene on from where it was saved.' },
        { title: 'Log and chapter jump', text: 'Read back past lines, or jump to any chapter or ending you have reached.' },
        { title: 'Five languages', text: 'Japanese from the 2006 edition, English from a fan translation of the PSP version, Russian and Spanish from fan patches for the 1997 edition, and Brazilian Portuguese translated for this port. The L key switches at once, the title logo, menus and panels included.' },
        { title: 'Font', text: 'The lines, the choices and the log are lettered in a sans-serif face; Settings ▸ Font changes it to a serif or rounded one, or to the game\'s own lettering. The patches\' Russian and Spanish text was read from their line pictures.' },
        { title: 'Pacing', text: 'Voice Sync as in the original, or Click, where a click skips the rest of a line\'s voice.' },
        { title: 'Save files', text: 'Export your saves to a file and import them again.' },
        { title: 'Clean sound', text: 'Played through Web Audio: no pop when a sound stops, and no gap when ambience loops.' },
        { title: 'Album', text: 'The mouse wheel zooms about the pointer, and a locked thumbnail no longer stops the others from answering.' },
      ],
      builtTitle: 'How it is built',
      built: [
        'The server is a small Node.js program with no npm packages. It opens the game\'s archives and decodes what the page asks for as it is asked: BP3 pictures, ZDF animations, the script and subtitle text, and WAV sound streamed in parts.',
        'In the browser, a script engine plays the game\'s scripts with their variables, branches, exploration menus and choice windows. A canvas stage draws the scenes and the original\'s title, settings, album and save panels, and the Web Audio API plays the sound at the original\'s levels and fades.',
        'To run it yourself you need Node.js 20 or later and the game\'s folder; then npm start.',
      ],
      source: 'Source code',
    },
    download: {
      get: 'Download',
      apps: {
        windows: {
          title: 'Windows',
          text: 'The whole game in one installer, about 890 MB. It plays without a connection, keeps its saves on your computer and updates itself.',
          note: 'The installer is not signed, so Windows shows an "unknown publisher" notice the first time: choose More info, then Run anyway.',
        },
        mac: {
          title: 'macOS',
          text: 'The whole game in one app, about 900 MB, for Macs with Apple silicon (M1 and later) on macOS 13 or later; it does not run on Intel Macs. It plays without a connection, keeps its saves on your Mac and tells you when a newer version is out.',
          note: 'The app is not signed with an Apple certificate, so macOS will not open it the first time. Try to open it and press Done in the notice, then open System Settings > Privacy & Security and, under Security, choose Open Anyway. That is needed only once.',
        },
        android: {
          title: 'Android',
          text: 'The whole game in one app, about 790 MB, for Android 8 and later. It plays without a connection, keeps its saves on your phone and tells you when a newer version is out.',
          note: 'It is installed from this file and not from a store, so Android asks you once to let your browser install apps.',
        },
      },
    },
    play: {
      language: 'Language',
      langs: {
        en: 'Subtitles from the PSP fan translation',
        ru: 'Translation by Living FLCL, Evangelion Not End and Планета\u00a0Мисато',
        es: 'Subtitles from the Spanish patch for the 1997 edition; scenes new in 2006 are skipped',
        pt: 'Subtitles and menus in Brazilian Portuguese',
        ja: 'The original Japanese script',
      },
      controls: 'Controls',
      keys: [
        ['Click, Space, Enter', 'Next line'],
        ['Ctrl (hold)', 'Skip'],
        ['Esc', 'Pause Panel'],
        ['Right click', 'Back'],
        ['Wheel', 'Scroll a list, zoom an album picture'],
        ['Middle button', 'The whole album picture again'],
        ['L', 'Change language'],
        ['Alt + Enter', 'Full screen'],
      ],
      touch: 'Touch screen',
      touchKeys: [
        ['Tap', 'Next line, or the button under the finger'],
        ['Swipe down, the PAUSE tab', 'Pause Panel'],
        ['Touch and hold', 'Back, as a right click'],
        ['Two fingers (hold)', 'Skip'],
        ['Drag', 'Gauges, scroll bars, lists'],
        ['Pinch, drag', 'Zoom and move an album picture'],
        ['Two-finger tap', 'The whole album picture again'],
        ['Pause Panel, Settings', 'Language, full screen'],
      ],
      failed: 'The game could not be loaded:',
    },
  },
  ru: {
    title: { main: 'Евангелион Нового Поколения: Стальная подружка', se: 'Особое издание', text: 'Евангелион Нового Поколения: Стальная подружка. Особое издание' },
    tabsLabel: 'Разделы',
    tabs: { about: 'Об игре', download: 'Скачать', play: 'Играть', games: 'Ещё игры' },
    games: {
      go: 'Играть',
      list: {
        second: {
          title: 'Girlfriend of Steel 2nd',
          text: 'Продолжение, игра GAINAX для ПК 2003 года. На английском, русском, испанском или японском, с журналом реплик и схемой сюжета. Есть приложения для Windows, macOS и Android.',
        },
        secret: {
          title: 'Secret of Evangelion',
          text: 'Визуальная новелла 2006 года для PlayStation 2, с японской озвучкой, картинками, музыкой и роликами оригинала. На английском, испанском или японском; русского перевода нет. Есть приложения для Windows, macOS и Android.',
        },
        raising: {
          title: 'Ayanami Raising Project',
          text: 'Игра, в которой вы заботитесь о Рей или Аске и планируете её недели. Версии для ПК, PlayStation 2 и Nintendo DS объединены в одну. На английском, испанском или японском; русского перевода нет. Есть приложения для Windows, macOS и Android.',
        },
        eva2: {
          title: 'Neon Genesis Evangelion 2',
          text: 'Игра, в которой вы живёте в Токио-3 за Синдзи, Аску и других героев и сражаетесь с Ангелами на Евах. 18 сценариев версии для PSP объединены с двумя сценариями версии для PlayStation 2. На английском, испанском или японском; русского перевода нет. Есть приложения для Windows, macOS и Android.',
        },
        detective: {
          title: 'Detective Evangelion',
          text: 'Игра 2007 года для PlayStation 2, в которой Синдзи расследует убийства, допрашивает свидетелей и доказывает в суде, кто из подозреваемых — Ангел в человеческом облике. На английском, испанском или японском; русского перевода нет. Есть приложения для Windows, macOS и Android.',
        },
      },
    },
    credits: {
      en: { title: 'Английский перевод', text: 'Английские субтитры и варианты выбора: отредактированная версия любительского перевода для PSP, авторы Mugi и xyz. Их перевод:' },
      ru: { title: 'Русский перевод', text: 'Русские субтитры взяты из любительского перевода команд:' },
      es: { title: 'Испанский перевод', text: 'Испанские субтитры взяты из любительского перевода команды Fansubs of Steel: Masterjuantex перевёл игру с английского перевода EclipseZeta, а roxfan отредактировал и собрал перевод.' },
      pt: { title: 'Португальский перевод', text: 'Субтитры и меню на бразильском португальском добавлены в этот порт благодаря:' },
    },
    heads: { about: 'Об игре', download: 'Скачать', play: 'Играть', games: 'Ещё игры' },
    status: 'ВЕБ-ВЕРСИЯ',
    foot: {
      about: 'Esc во время сцены открывает панель паузы',
      download: '',
      play: 'Выберите язык и нажмите «Начать»',
      games: 'У каждой игры свой сайт и свои сохранения',
    },
    about: {
      lead: [
        'Порт Neon Genesis Evangelion: Girlfriend of Steel Special Edition, издания для Windows 2006 года, который работает в браузере.',
        'Он исполняет 62 сценария самой игры на её собственных файлах: картинки, голоса, музыка, меню и тайминги остаются как в оригинале, на английском, русском, испанском, португальском или японском.',
      ],
      files: {
        site: ' Этот сайт отдаёт файлы игры вместе с портом, так что ничего не нужно устанавливать и своя копия игры не нужна.',
        folder: ' Он читает их из копии Special Edition 2006 года, из папки на этом компьютере.',
      },
      addsTitle: 'Что добавляет порт',
      addsLead: 'Дополнения собраны на панели паузы, которую открывает Esc во время сцены. Она сделана из графики панели сохранений и выглядит как панель самой игры.',
      main: [
        {
          where: 'Пауза ▸ Схема сюжета',
          title: 'Схема сюжета',
          text: 'Пять развилок сюжета на одной схеме, от пролога до концовок. Ответ, выбранный в этой игре, подсвечен, а щелчок по выбору возвращает к нему с открытым окном выбора.',
          shot: 'Схема сюжета в начале игры: первые главы, затем ещё не прочитанный выбор',
        },
        {
          where: 'Пауза ▸ Подсказка',
          title: 'Подсказка',
          text: 'В частях с исследованием: самый короткий путь из команд «смотреть», «говорить», «думать» и «идти», который продвигает сюжет с того места, где вы стоите. Подсказка проигрывает игру вперёд на копии, поэтому уже увиденное учитывается.',
          shot: 'Подсказка у школьных шкафчиков для обуви: пойти в коридор, затем в класс, и сюжет продолжится',
        },
        {
          where: 'Настройки ▸ Вид',
          title: 'Широкий вид',
          text: 'Сюжетные сцены занимают всё окно браузера, а реплики и лица стоят на картинке, а не в чёрной полосе под ней. Вид оригинала включается одним переключателем.',
          shot: 'Школьная сцена в широком виде: лицо и реплика поверх картинки',
        },
      ],
      more: [
        { title: 'Пропуск', text: 'Удерживайте Ctrl. Голос идёт в такт, и сцена продолжается с того места, где вы отпустили клавишу.' },
        { title: 'Быстрое сохранение и загрузка', text: 'На клавишах-лампах панели паузы. Быстрая загрузка продолжает сцену с места сохранения.' },
        { title: 'Журнал и переход по главам', text: 'Перечитывайте прошедшие реплики или переходите к любой главе и концовке, до которой уже дошли.' },
        { title: 'Пять языков', text: 'Японский из издания 2006 года, английский из любительского перевода версии для PSP, русский и испанский из любительских переводов издания 1997 года, а бразильский португальский сделан для этого порта. Клавиша L переключает язык сразу, вместе с логотипом, меню и панелями.' },
        { title: 'Шрифт', text: 'Реплики, варианты выбора и журнал набраны шрифтом без засечек; в «Настройки ▸ Шрифт» можно выбрать шрифт с засечками, округлый или надписи самой игры. Русский и испанский текст переводов 1997 года прочитан с их картинок реплик.' },
        { title: 'Темп', text: '«По озвучке», как в оригинале, или «По клику», когда щелчок обрывает голос реплики.' },
        { title: 'Файлы сохранений', text: 'Сохранения можно выгрузить в файл и загрузить обратно.' },
        { title: 'Чистый звук', text: 'Звук идёт через Web Audio: без щелчка при остановке и без паузы, когда фоновый звук повторяется.' },
        { title: 'Альбом', text: 'Колёсико мыши увеличивает картинку вокруг указателя, а закрытая миниатюра больше не мешает остальным.' },
      ],
      builtTitle: 'Как это устроено',
      built: [
        'Сервер: небольшая программа на Node.js без пакетов npm. Он открывает архивы игры и распаковывает то, что просит страница, в момент запроса: картинки BP3, анимации ZDF, текст сценариев и субтитров и звук WAV, который передаётся частями.',
        'В браузере движок сценариев исполняет сценарии игры с их переменными, ветвлениями, меню исследования и окнами выбора. Сцена на canvas рисует картинки, а также титульный экран, настройки, альбом и панель сохранений оригинала, а Web Audio воспроизводит звук с громкостью и затуханиями оригинала.',
        'Чтобы запустить у себя, нужны Node.js 20 или новее и папка игры; затем npm start.',
      ],
      source: 'Исходный код',
    },
    download: {
      get: 'Скачать',
      apps: {
        windows: {
          title: 'Windows',
          text: 'Вся игра в одном установщике, около 890 МБ. Работает без подключения к интернету, хранит сохранения на вашем компьютере и обновляется само.',
          note: 'Установщик не подписан, поэтому в первый раз Windows покажет предупреждение о неизвестном издателе: нажмите «Подробнее», затем «Выполнить в любом случае».',
        },
        mac: {
          title: 'macOS',
          text: 'Вся игра в одном приложении, около 900 МБ, для Mac с процессором Apple (M1 и новее) на macOS 13 и новее; на Mac с процессором Intel не работает. Работает без подключения к интернету, хранит сохранения на вашем Mac и сообщает, когда выходит новая версия.',
          note: 'Приложение не подписано сертификатом Apple, поэтому в первый раз macOS его не откроет. Попробуйте открыть его и закройте предупреждение, затем откройте «Системные настройки» > «Конфиденциальность и безопасность» и в разделе «Безопасность» нажмите «Все равно открыть». Это нужно сделать только один раз.',
        },
        android: {
          title: 'Android',
          text: 'Вся игра в одном приложении, около 790 МБ, для Android 8 и новее. Работает без подключения к интернету, хранит сохранения на вашем телефоне и сообщает, когда выходит новая версия.',
          note: 'Приложение устанавливается из этого файла, а не из магазина, поэтому Android один раз попросит разрешить браузеру установку приложений.',
        },
      },
    },
    play: {
      language: 'Язык',
      langs: {
        en: 'Субтитры из любительского перевода для PSP',
        ru: 'Перевод: Living FLCL, Evangelion Not End и Планета\u00a0Мисато',
        es: 'Субтитры из испанского перевода издания 1997 года; сцены, добавленные в 2006 году, пропускаются',
        pt: 'Субтитры и меню на бразильском португальском',
        ja: 'Оригинальный японский текст',
      },
      controls: 'Управление',
      keys: [
        ['Щелчок, пробел, Enter', 'Следующая реплика'],
        ['Ctrl (удерживать)', 'Пропуск'],
        ['Esc', 'Панель паузы'],
        ['Правый щелчок', 'Назад'],
        ['Колесо мыши', 'Прокрутка списка, масштаб картинки в альбоме'],
        ['Средняя кнопка', 'Снова вся картинка в альбоме'],
        ['L', 'Сменить язык'],
        ['Alt + Enter', 'Полный экран'],
      ],
      touch: 'Сенсорный экран',
      touchKeys: [
        ['Касание', 'Следующая реплика или кнопка под пальцем'],
        ['Свайп вниз, вкладка ПАУЗА', 'Панель паузы'],
        ['Удерживать палец', 'Назад, как правый щелчок'],
        ['Два пальца (удерживать)', 'Пропуск'],
        ['Перетаскивание', 'Ползунки, полосы прокрутки, списки'],
        ['Щипок, перетаскивание', 'Масштаб и сдвиг картинки в альбоме'],
        ['Касание двумя пальцами', 'Снова вся картинка в альбоме'],
        ['Панель паузы, Настройки', 'Язык, полный экран'],
      ],
      failed: 'Не удалось загрузить игру:',
    },
  },
  es: {
    // the Spanish translation keeps the game's English name, and so does the logo (title-logo.js)
    title: { main: 'Neon Genesis Evangelion: Girlfriend of Steel', se: 'Special Edition', text: 'Neon Genesis Evangelion: Girlfriend of Steel Special Edition' },
    tabsLabel: 'Páginas',
    tabs: { about: 'Acerca de', download: 'Descargar', play: 'Jugar', games: 'Más juegos' },
    games: {
      go: 'Jugar',
      list: {
        second: {
          title: 'Girlfriend of Steel 2nd',
          text: 'La secuela, el juego de GAINAX para PC de 2003. Se juega en inglés, ruso, español o japonés, con un historial de textos y un diagrama de sus rutas. Tiene aplicaciones para Windows, macOS y Android.',
        },
        secret: {
          title: 'Secret of Evangelion',
          text: 'La novela visual de 2006 para PlayStation 2, con sus voces japonesas, imágenes, música y vídeos originales. Se juega en inglés, español o japonés. Tiene aplicaciones para Windows, macOS y Android.',
        },
        raising: {
          title: 'Ayanami Raising Project',
          text: 'El juego en el que cuidas de Rei o de Asuka y planificas sus semanas, con las versiones de PC, PlayStation 2 y Nintendo DS unidas en una sola. Se juega en inglés, español o japonés. Tiene aplicaciones para Windows, macOS y Android.',
        },
        eva2: {
          title: 'Neon Genesis Evangelion 2',
          text: 'El juego en el que vives en Tokio-3 como Shinji, Asuka y otros personajes, y combates a los Ángeles con los Evas. Reúne los 18 escenarios de la versión de PSP y dos de la de PlayStation 2. Se juega en inglés, español o japonés. Tiene aplicaciones para Windows, macOS y Android.',
        },
        detective: {
          title: 'Detective Evangelion',
          text: 'El juego de 2007 para PlayStation 2 en el que Shinji investiga asesinatos, interroga a testigos y demuestra ante un tribunal qué sospechoso es un Ángel con forma humana. Se juega en inglés, español o japonés. Tiene aplicaciones para Windows, macOS y Android.',
        },
      },
    },
    credits: {
      en: { title: 'Traducción al inglés', text: 'Los subtítulos y las opciones en inglés son una versión editada de la traducción de aficionados para PSP de Mugi y xyz. Su traducción:' },
      ru: { title: 'Traducción al ruso', text: 'Los subtítulos en ruso proceden de la traducción de aficionados de:' },
      es: { title: 'Traducción al español', text: 'Los subtítulos en español proceden de la traducción de aficionados de Fansubs of Steel: Masterjuantex la tradujo del inglés de EclipseZeta, y roxfan la editó y recompiló.' },
      pt: { title: 'Traducción al portugués', text: 'Los subtítulos y los menús en portugués de Brasil los aportó a esta adaptación:' },
    },
    heads: { about: 'Acerca de', download: 'Descargar', play: 'Jugar', games: 'Más juegos' },
    status: 'VERSIÓN WEB',
    foot: {
      about: 'Esc en una escena abre el panel de pausa',
      download: '',
      play: 'Elige un idioma y pulsa Empezar',
      games: 'Cada juego es un sitio aparte, con sus propias partidas',
    },
    about: {
      lead: [
        'Una adaptación de Neon Genesis Evangelion: Girlfriend of Steel Special Edition, la edición de 2006 para Windows, que se juega en un navegador web.',
        'Ejecuta los 62 guiones del propio juego sobre sus propios archivos: las imágenes, las voces, la música, los menús y los tiempos son los del original, en inglés, ruso, español, portugués o japonés.',
      ],
      files: {
        site: ' Este sitio trae consigo los archivos del juego, así que no hay nada que instalar ni hace falta tener una copia del juego.',
        folder: ' Los lee de una copia de la Special Edition de 2006, en una carpeta de este ordenador.',
      },
      addsTitle: 'Lo que añade esta versión',
      addsLead: 'Los extras están en el panel de pausa, que se abre con Esc en una escena. Está hecho con las ilustraciones del propio panel de guardado, así que parece un panel más del juego.',
      main: [
        {
          where: 'Panel de pausa ▸ Diagrama',
          title: 'Diagrama',
          text: 'Las cinco elecciones de la historia en un solo diagrama, del prólogo a los finales. La respuesta elegida en esta partida está iluminada, y un clic en una elección vuelve a ella con su ventana abierta.',
          shot: 'El diagrama al principio de la historia: los primeros capítulos y, después, una elección aún sin leer',
        },
        {
          where: 'Panel de pausa ▸ Pista',
          title: 'Pista',
          text: 'En las partes de exploración, el menor número de acciones de mirar, hablar, pensar e ir que hacen avanzar la historia desde donde estás. Juega por adelantado en una copia de tu partida, así que cuenta lo que ya has visto.',
          shot: 'La página de pista en el zapatero del instituto: ir al pasillo, luego a la clase, y la historia continúa',
        },
        {
          where: 'Ajustes ▸ Vista',
          title: 'Vista ancha',
          text: 'Las escenas de la historia llenan la ventana del navegador, con los textos y las caras sobre la imagen en lugar de en una banda negra debajo. La disposición original está a un solo cambio.',
          shot: 'Una escena del instituto en la vista ancha, con la cara y el texto sobre la imagen',
        },
      ],
      more: [
        { title: 'Saltar', text: 'Mantén pulsado Ctrl para saltar. La voz sigue el paso, así que la escena continúa desde donde sueltas.' },
        { title: 'Guardado y carga rápidos', text: 'En las teclas luminosas del panel de pausa. Una carga rápida reanuda la escena desde donde se guardó.' },
        { title: 'Historial y salto de capítulo', text: 'Relee los textos anteriores o salta a cualquier capítulo o final al que hayas llegado.' },
        { title: 'Cinco idiomas', text: 'Japonés de la edición de 2006, inglés de una traducción de aficionados de la versión de PSP, ruso y español de parches de aficionados para la edición de 1997, y portugués de Brasil traducido para esta adaptación. La tecla L cambia al instante, incluidos el logotipo del título, los menús y los paneles.' },
        { title: 'Fuente', text: 'Los textos, las elecciones y el historial se muestran en una letra sin serifas; Ajustes ▸ Fuente la cambia por una con serifas o redondeada, o por la rotulación propia del juego. El texto en ruso y español de los parches se leyó de sus imágenes de texto.' },
        { title: 'Ritmo', text: 'Con las voces, como en el original, o Con clic, donde un clic salta el resto de la voz de una línea.' },
        { title: 'Archivos de guardado', text: 'Exporta tus partidas a un archivo e impórtalas de nuevo.' },
        { title: 'Sonido limpio', text: 'Se reproduce con Web Audio: sin chasquidos cuando un sonido se detiene y sin cortes cuando el ambiente se repite.' },
        { title: 'Álbum', text: 'La rueda del ratón amplía en torno al puntero, y una miniatura bloqueada ya no impide que las demás respondan.' },
      ],
      builtTitle: 'Cómo está hecho',
      built: [
        'El servidor es un pequeño programa de Node.js sin paquetes de npm. Abre los archivos del juego y decodifica lo que la página pide en el momento: imágenes BP3, animaciones ZDF, el texto de los guiones y de los subtítulos, y sonido WAV enviado por partes.',
        'En el navegador, un motor de guiones ejecuta los guiones del juego con sus variables, bifurcaciones, menús de exploración y ventanas de elección. Un escenario en canvas dibuja las escenas y los paneles originales de título, ajustes, álbum y guardado, y la Web Audio API reproduce el sonido con los niveles y fundidos del original.',
        'Para ejecutarlo tú mismo necesitas Node.js 20 o posterior y la carpeta del juego; después, npm start.',
      ],
      source: 'Código fuente',
    },
    download: {
      get: 'Descargar',
      apps: {
        windows: {
          title: 'Windows',
          text: 'El juego completo en un solo instalador, de unos 890 MB. Funciona sin conexión, guarda las partidas en tu ordenador y se actualiza solo.',
          note: 'El instalador no está firmado, así que Windows muestra un aviso de «editor desconocido» la primera vez: elige Más información y, después, Ejecutar de todas formas.',
        },
        mac: {
          title: 'macOS',
          text: 'El juego completo en una sola app, de unos 900 MB, para Mac con chip de Apple (M1 y posteriores) con macOS 13 o posterior; no funciona en Mac con Intel. Funciona sin conexión, guarda las partidas en tu Mac y te avisa cuando sale una versión nueva.',
          note: 'La app no está firmada con un certificado de Apple, así que macOS no la abrirá la primera vez. Intenta abrirla y cierra el aviso; después abre Ajustes del Sistema > Privacidad y seguridad y, en Seguridad, elige Abrir igualmente. Solo hace falta una vez.',
        },
        android: {
          title: 'Android',
          text: 'El juego completo en una sola app, de unos 790 MB, para Android 8 y posteriores. Funciona sin conexión, guarda las partidas en tu teléfono y te avisa cuando sale una versión nueva.',
          note: 'Se instala desde este archivo y no desde una tienda, así que Android te pide una vez que permitas a tu navegador instalar apps.',
        },
      },
    },
    play: {
      language: 'Idioma',
      langs: {
        en: 'Subtítulos de la traducción de aficionados para PSP',
        ru: 'Traducción de Living FLCL, Evangelion Not End y Планета\u00a0Мисато',
        es: 'Subtítulos del parche español para la edición de 1997; se omiten las escenas nuevas de 2006',
        pt: 'Subtítulos y menús en portugués de Brasil',
        ja: 'El texto original en japonés',
      },
      controls: 'Controles',
      keys: [
        ['Clic, Espacio, Intro', 'Siguiente línea'],
        ['Ctrl (mantener)', 'Saltar'],
        ['Esc', 'Panel de pausa'],
        ['Clic derecho', 'Atrás'],
        ['Rueda', 'Desplazar una lista, ampliar una imagen del álbum'],
        ['Botón central', 'La imagen del álbum entera de nuevo'],
        ['L', 'Cambiar de idioma'],
        ['Alt + Intro', 'Pantalla completa'],
      ],
      touch: 'Pantalla táctil',
      touchKeys: [
        ['Toque', 'Siguiente línea, o el botón bajo el dedo'],
        ['Deslizar hacia abajo, la pestaña PAUSA', 'Panel de pausa'],
        ['Mantener pulsado', 'Atrás, como un clic derecho'],
        ['Dos dedos (mantener)', 'Saltar'],
        ['Arrastrar', 'Indicadores, barras de desplazamiento, listas'],
        ['Pellizcar, arrastrar', 'Ampliar y mover una imagen del álbum'],
        ['Toque con dos dedos', 'La imagen del álbum entera de nuevo'],
        ['Panel de pausa, Ajustes', 'Idioma, pantalla completa'],
      ],
      failed: 'No se pudo cargar el juego:',
    },
  },
  ja: {
    title: { main: '新世紀エヴァンゲリオン 鋼鉄のガールフレンド', se: '特別編', text: '新世紀エヴァンゲリオン 鋼鉄のガールフレンド 特別編' },
    tabsLabel: 'ページ',
    tabs: { about: '概要', download: 'ダウンロード', play: 'プレイ', games: 'ほかのゲーム' },
    games: {
      go: 'プレイ',
      list: {
        second: {
          title: '鋼鉄のガールフレンド2nd',
          text: '続編。GAINAXが2003年に発売したPCゲームです。英語・ロシア語・スペイン語・日本語で遊べ、メッセージログとルートのフローチャートがあります。Windows、Mac、Android用のアプリもあります。',
        },
        secret: {
          title: 'シークレット・オブ・エヴァンゲリオン',
          text: '2006年発売のPlayStation 2用アドベンチャーゲームです。オリジナルの日本語音声・画像・音楽・ムービーで遊べます。英語・スペイン語・日本語に対応。Windows、Mac、Android用のアプリもあります。',
        },
        raising: {
          title: '綾波育成計画',
          text: 'レイかアスカを受け持ち、一週間の予定を決めて育てるゲームです。PC版、PlayStation 2版、ニンテンドーDS版を一つにまとめました。英語・スペイン語・日本語に対応。Windows、Mac、Android用のアプリもあります。',
        },
        eva2: {
          title: '新世紀エヴァンゲリオン2',
          text: 'シンジやアスカたちとして第3新東京市で暮らし、エヴァで使徒と戦うゲームです。PSP版の全18シナリオに、PlayStation 2版だけの2シナリオを加えました。英語・スペイン語・日本語に対応。Windows、Mac、Android用のアプリもあります。',
        },
        detective: {
          title: '名探偵エヴァンゲリオン',
          text: 'シンジが殺人事件を捜査し、証人に話を聞き、人の姿をした死徒が誰なのかを法廷で証明する、2007年発売のPlayStation 2用アドベンチャーゲームです。英語・スペイン語・日本語に対応。Windows、Mac、Android用のアプリもあります。',
        },
      },
    },
    credits: {
      en: { title: '英語翻訳', text: '英語の字幕と選択肢は、Mugi と xyz による PSP 版ファン翻訳を編集したものです。元の翻訳：' },
      ru: { title: 'ロシア語翻訳', text: 'ロシア語字幕は、次のチームによるファン翻訳です。' },
      es: { title: 'スペイン語翻訳', text: 'スペイン語字幕は、Fansubs of Steel によるファン翻訳です。EclipseZeta の英訳から Masterjuantex が翻訳し、roxfan が編集・再構築しました。' },
      pt: { title: 'ポルトガル語翻訳', text: 'ブラジルポルトガル語の字幕とメニューは、次の方からこの移植版に提供されたものです。' },
    },
    heads: { about: '概要', download: 'ダウンロード', play: 'プレイ', games: 'ほかのゲーム' },
    status: 'WEB PORT',
    foot: {
      about: 'シーン中に Esc でポーズパネル',
      download: '',
      play: '言語を選んで Start をクリック',
      games: 'ゲームごとに別のサイトで、セーブデータも別です',
    },
    about: {
      lead: [
        '『新世紀エヴァンゲリオン 鋼鉄のガールフレンド 特別編』（2006年・Windows版）を、ウェブブラウザで遊べるようにした移植版です。',
        'ゲーム本来の62本のスクリプトを、ゲーム自身のデータで動かします。画像・音声・音楽・メニュー・タイミングはオリジナルのままで、英語・ロシア語・スペイン語・ポルトガル語・日本語に対応しています。',
      ],
      files: {
        site: 'ゲームのデータはこのサイトが一緒に配信するので、インストールもゲーム本体も必要ありません。',
        folder: 'データは、このコンピューターのフォルダにある2006年版「特別編」から読み込みます。',
      },
      addsTitle: '移植版で加わったもの',
      addsLead: '追加機能はポーズパネルにまとめてあります（シーン中に Esc で開きます）。セーブパネルの画像から作られていて、ゲームのパネルと同じ見た目です。',
      main: [
        {
          where: 'ポーズ ▸ フローチャート',
          title: 'フローチャート',
          text: 'プロローグからエンディングまで、物語の5つの選択肢を一枚の図に。このゲームで選んだ答えが光り、選択肢をクリックすると選択画面が開いた状態でそこへ戻れます。',
          shot: '物語の序盤のフローチャート：最初の章と、まだ読んでいない選択肢',
        },
        {
          where: 'ポーズ ▸ ヒント',
          title: 'ヒント',
          text: '探索パートで、今いる場所から物語を進める最短の「見る・話す・考える・移動」を示します。ゲームの写しで先まで試すので、すでに見たことも反映されます。',
          shot: '学校の下駄箱でのヒント：廊下へ移動し、教室へ移動すると物語が進む',
        },
        {
          where: '設定 ▸ レイアウト',
          title: 'ワイドレイアウト',
          text: 'ストーリーシーンの絵をブラウザの窓いっぱいに広げ、台詞と顔は下の黒い帯ではなく絵の上に表示します。オリジナルのレイアウトにもすぐ戻せます。',
          shot: 'ワイドレイアウトの学校の場面：顔と台詞が絵の上に',
        },
      ],
      more: [
        { title: 'スキップ', text: 'Ctrl を押している間スキップ。音声も合わせて進むので、離した所からシーンが続きます。' },
        { title: 'クイックセーブ・ロード', text: 'ポーズパネルのランプキーで。クイックロードはセーブした所からシーンを再開します。' },
        { title: 'ログとチャプタージャンプ', text: '過去の台詞を読み返したり、到達したチャプターやエンディングへ移動できます。' },
        { title: '5つの言語', text: '日本語は2006年版から、英語はPSP版のファン翻訳から、ロシア語とスペイン語は1997年版用のファン翻訳パッチから。ブラジルポルトガル語はこの移植版のための翻訳です。L キーでタイトルロゴ・メニュー・パネルも含めてすぐ切り替わります。' },
        { title: 'フォント', text: '台詞・選択肢・ログはゴシック体で表示されます。設定 ▸ フォントで、明朝・丸ゴシック、またはゲーム本来の文字に切り替えられます。パッチのロシア語・スペイン語の文章は、その台詞画像から読み取ったものです。' },
        { title: 'テキスト送り', text: 'オリジナルどおりの「ボイス同期」と、クリックで台詞の音声を飛ばせる「クリック送り」。' },
        { title: 'セーブファイル', text: 'セーブデータをファイルに書き出し、また読み込めます。' },
        { title: 'クリアな音', text: 'Web Audio で鳴らすので、音を止めてもプツッと鳴らず、ループする環境音にも切れ目がありません。' },
        { title: 'アルバム', text: 'マウスホイールでポインタの位置を中心に拡大でき、未開放のサムネイルが他のサムネイルを止めなくなりました。' },
      ],
      builtTitle: '仕組み',
      built: [
        'サーバーは npm パッケージを使わない小さな Node.js プログラムです。ゲームのアーカイブを開き、ページに求められたものをその場で展開します。BP3 画像、ZDF アニメーション、スクリプトと字幕のテキスト、そして分けて送る WAV 音声です。',
        'ブラウザでは、スクリプトエンジンが変数・分岐・探索メニュー・選択肢を含むゲームのスクリプトを実行します。canvas のステージがシーンとオリジナルのタイトル・設定・アルバム・セーブパネルを描き、Web Audio API がオリジナルの音量とフェードで音を鳴らします。',
        '自分で動かすには Node.js 20 以降とゲームのフォルダを用意し、npm start を実行します。',
      ],
      source: 'ソースコード',
    },
    download: {
      get: 'ダウンロード',
      apps: {
        windows: {
          title: 'Windows',
          text: 'ゲーム全体をひとつのインストーラーに収めています（約890 MB）。インターネットに接続しなくても遊べ、セーブデータはお使いのパソコンに保存され、アプリは自動で更新されます。',
          note: 'インストーラーは署名されていないため、初回はWindowsが「不明な発行元」の警告を表示します。「詳細情報」を選び、「実行」を押してください。',
        },
        mac: {
          title: 'macOS',
          text: 'ゲーム全体をひとつのアプリに収めています（約900 MB）。Appleシリコン搭載のMac（M1以降）、macOS 13以降が必要で、Intel搭載のMacでは動きません。インターネットに接続しなくても遊べ、セーブデータはお使いのMacに保存され、新しいバージョンが出るとお知らせします。',
          note: 'アプリはAppleの証明書で署名されていないため、初回はmacOSが開きません。一度開こうとして警告を閉じてから、「システム設定」>「プライバシーとセキュリティ」の「セキュリティ」で「このまま開く」を選んでください。必要なのは最初の1回だけです。',
        },
        android: {
          title: 'Android',
          text: 'ゲーム全体をひとつのアプリに収めています（約790 MB、Android 8以降）。インターネットに接続しなくても遊べ、セーブデータはお使いのスマートフォンに保存され、新しいバージョンが出るとお知らせします。',
          note: 'ストアではなくこのファイルからインストールするため、初回はAndroidがブラウザーによるアプリのインストールの許可を求めます。',
        },
      },
    },
    play: {
      language: '言語',
      langs: {
        en: 'PSP版ファン翻訳の英語字幕',
        ru: '翻訳：Living FLCL、Evangelion Not End、Планета\u00a0Мисато',
        es: '1997年版用スペイン語パッチの字幕（2006年の新しいシーンは省略）',
        pt: 'ブラジルポルトガル語の字幕とメニュー',
        ja: 'オリジナルの日本語テキスト',
      },
      controls: '操作',
      keys: [
        ['クリック・Space・Enter', '次の台詞'],
        ['Ctrl（押し続ける）', 'スキップ'],
        ['Esc', 'ポーズパネル'],
        ['右クリック', '戻る'],
        ['ホイール', 'リストのスクロール、アルバム画像の拡大・縮小'],
        ['中ボタン', 'アルバム画像を全体表示に戻す'],
        ['L', '言語の切り替え'],
        ['Alt + Enter', 'フルスクリーン'],
      ],
      touch: 'タッチ画面',
      touchKeys: [
        ['タップ', '次の台詞、指の下のボタン'],
        ['下にスワイプ・PAUSEタブ', 'ポーズパネル'],
        ['長押し', '戻る（右クリックと同じ）'],
        ['2本指（押し続ける）', 'スキップ'],
        ['ドラッグ', 'ゲージ・スクロールバー・リスト'],
        ['ピンチ・ドラッグ', 'アルバム画像の拡大・縮小と移動'],
        ['2本指でタップ', 'アルバム画像を全体表示に戻す'],
        ['ポーズパネルの設定', '言語・フルスクリーン'],
      ],
      failed: 'ゲームを読み込めませんでした：',
    },
  },
  pt: {
    title: { main: 'Neon Genesis Evangelion: Girlfriend of Steel', se: 'Special Edition', text: 'Neon Genesis Evangelion: Girlfriend of Steel Special Edition' },
    tabsLabel: 'Páginas',
    tabs: { about: 'Sobre', download: 'Baixar', play: 'Jogar', games: 'Mais jogos' },
    games: {
      go: 'Jogar',
      list: {
        second: {
          title: 'Girlfriend of Steel 2nd',
          text: 'A sequência, o jogo de PC da GAINAX de 2003. Dá para jogar em inglês, russo, espanhol ou japonês, com histórico de falas e um fluxograma das rotas. Há apps para Windows, macOS e Android.',
        },
        secret: {
          title: 'Secret of Evangelion',
          text: 'A visual novel de 2006 para PlayStation 2, com as vozes, artes, músicas e filmes originais em japonês. Dá para jogar em inglês, espanhol ou japonês. Há apps para Windows, macOS e Android.',
        },
        raising: {
          title: 'Ayanami Raising Project',
          text: 'O jogo em que você cuida da Rei ou da Asuka e planeja as semanas dela, com as versões de PC, PlayStation 2 e Nintendo DS reunidas em uma só. Dá para jogar em inglês, espanhol ou japonês; não há tradução em português. Há apps para Windows, macOS e Android.',
        },
        eva2: {
          title: 'Neon Genesis Evangelion 2',
          text: 'O jogo em que você vive em Tóquio-3 como Shinji, Asuka e outros personagens e enfrenta os Anjos com os Evas. Reúne os 18 cenários da versão de PSP e dois da versão de PlayStation 2. Dá para jogar em inglês, espanhol ou japonês; não há tradução em português. Há apps para Windows, macOS e Android.',
        },
        detective: {
          title: 'Detective Evangelion',
          text: 'O jogo de 2007 para PlayStation 2 em que Shinji investiga assassinatos, interroga testemunhas e prova no tribunal qual suspeito é um Anjo em forma humana. Dá para jogar em inglês, espanhol ou japonês; não há tradução em português. Há apps para Windows, macOS e Android.',
        },
      },
    },
    credits: {
      en: { title: 'Tradução em inglês', text: 'As legendas e escolhas em inglês são uma versão editada da tradução de fãs para PSP de Mugi e xyz. A tradução deles:' },
      ru: { title: 'Tradução em russo', text: 'As legendas em russo vêm da tradução de fãs de:' },
      es: { title: 'Tradução em espanhol', text: 'As legendas em espanhol vêm da tradução de fãs da Fansubs of Steel: Masterjuantex traduziu a partir do inglês de EclipseZeta, e roxfan editou e remontou.' },
      pt: { title: 'Tradução em português', text: 'As legendas e os menus em português do Brasil foram enviados para esta versão por:' },
    },
    heads: { about: 'Sobre', download: 'Baixar', play: 'Jogar', games: 'Mais jogos' },
    status: 'VERSÃO WEB',
    foot: {
      about: 'Esc numa cena abre o painel de pausa',
      download: '',
      play: 'Escolha um idioma e clique em Começar',
      games: 'Cada jogo é um site à parte, com os próprios jogos salvos',
    },
    about: {
      lead: [
        'Uma versão de Neon Genesis Evangelion: Girlfriend of Steel Special Edition, o lançamento de 2006 para Windows, que roda no navegador.',
        'Ela executa os 62 scripts do próprio jogo com os arquivos originais: imagens, vozes, música, menus e tempo são os do original, em inglês, russo, espanhol, português ou japonês.',
      ],
      files: {
        site: ' Este site já traz os arquivos do jogo, então não há nada para instalar e não é preciso ter uma cópia do jogo.',
        folder: ' Ela lê os arquivos de uma cópia da Special Edition de 2006, numa pasta deste computador.',
      },
      addsTitle: 'O que esta versão acrescenta',
      addsLead: 'Os extras ficam no painel de pausa, que o Esc abre numa cena. Ele foi feito com a arte do painel de salvamento, então parece um painel do próprio jogo.',
      main: [
        {
          where: 'Painel de pausa ▸ Fluxograma',
          title: 'Fluxograma',
          text: 'As cinco escolhas da história num só quadro, do prólogo aos finais. A resposta escolhida nesta partida fica acesa, e um clique numa escolha volta a ela com a janela aberta.',
          shot: 'O fluxograma no começo da história: os primeiros capítulos e, depois, uma escolha ainda não lida',
        },
        {
          where: 'Painel de pausa ▸ Dica',
          title: 'Dica',
          text: 'Nas partes de exploração, o menor número de ações de olhar, falar, pensar e ir que fazem a história seguir de onde você está. Ela joga adiante numa cópia da sua partida, então o que você já viu conta.',
          shot: 'A página de dica nos armários de sapato da escola: ir ao corredor, depois à sala, e a história segue',
        },
        {
          where: 'Configurações ▸ Layout',
          title: 'Layout amplo',
          text: 'As cenas da história ocupam a janela do navegador, com as falas e os rostos sobre a imagem em vez de numa faixa preta embaixo. O layout original fica a um clique.',
          shot: 'Uma cena da escola no layout amplo, com o rosto e a fala sobre a imagem',
        },
      ],
      more: [
        { title: 'Pular', text: 'Segure Ctrl para pular. A voz acompanha, então a cena segue de onde você soltar.' },
        { title: 'Salvar e carregar rápido', text: 'Nas teclas luminosas do painel de pausa. Um carregamento rápido retoma a cena de onde ela foi salva.' },
        { title: 'Histórico e salto de capítulo', text: 'Releia falas anteriores ou pule para qualquer capítulo ou final que você já alcançou.' },
        { title: 'Cinco idiomas', text: 'Japonês da edição de 2006, inglês de uma tradução de fãs da versão de PSP, russo e espanhol de patches de fãs da edição de 1997, e português do Brasil traduzido para esta versão. A tecla L troca na hora, inclusive o logo do título, os menus e os painéis.' },
        { title: 'Fonte', text: 'As falas, as escolhas e o histórico usam uma fonte sem serifa; Configurações ▸ Fonte troca para uma com serifa, uma arredondada ou a letra original do jogo. O texto em russo e espanhol dos patches foi lido das imagens das falas.' },
        { title: 'Ritmo', text: 'Com as vozes, como no original, ou Com clique, em que um clique pula o resto da voz da fala.' },
        { title: 'Arquivos de jogo salvo', text: 'Exporte seus jogos salvos para um arquivo e importe de novo.' },
        { title: 'Som limpo', text: 'Tocado com Web Audio: sem estalo quando um som para e sem falha quando o ambiente se repete.' },
        { title: 'Álbum', text: 'A rodinha do mouse amplia em torno do ponteiro, e uma miniatura bloqueada não impede mais as outras de responder.' },
      ],
      builtTitle: 'Como foi feito',
      built: [
        'O servidor é um programa pequeno em Node.js, sem pacotes npm. Ele abre os arquivos do jogo e decodifica o que a página pede na hora: imagens BP3, animações ZDF, o texto dos scripts e das legendas, e som WAV enviado em partes.',
        'No navegador, um motor de scripts executa os scripts do jogo com variáveis, ramificações, menus de exploração e janelas de escolha. Um palco em canvas desenha as cenas e os painéis originais de título, configurações, álbum e salvamento, e a Web Audio API toca o som nos níveis e fades do original.',
        'Para rodar você mesmo, precisa do Node.js 20 ou mais novo e da pasta do jogo; depois, npm start.',
      ],
      source: 'Código-fonte',
    },
    download: {
      get: 'Baixar',
      apps: {
        windows: {
          title: 'Windows',
          text: 'O jogo inteiro num instalador, com cerca de 890 MB. Roda sem conexão, guarda os jogos salvos no seu computador e se atualiza sozinho.',
          note: 'O instalador não é assinado, então o Windows mostra um aviso de "editor desconhecido" na primeira vez: escolha Mais informações e depois Executar assim mesmo.',
        },
        mac: {
          title: 'macOS',
          text: 'O jogo inteiro num app, com cerca de 900 MB, para Macs com chip da Apple (M1 ou mais novo) no macOS 13 ou mais novo; não roda em Macs Intel. Roda sem conexão, guarda os jogos salvos no seu Mac e avisa quando sai uma versão nova.',
          note: 'O app não é assinado com um certificado da Apple, então o macOS não abre na primeira vez. Tente abrir e feche o aviso; depois abra Ajustes do Sistema > Privacidade e Segurança e, em Segurança, escolha Abrir Mesmo Assim. Isso só é preciso uma vez.',
        },
        android: {
          title: 'Android',
          text: 'O jogo inteiro num app, com cerca de 790 MB, para Android 8 ou mais novo. Roda sem conexão, guarda os jogos salvos no seu celular e avisa quando sai uma versão nova.',
          note: 'Ele é instalado a partir deste arquivo, não de uma loja, então o Android pede uma vez que você permita ao navegador instalar apps.',
        },
      },
    },
    play: {
      language: 'Idioma',
      langs: {
        en: 'Legendas da tradução de fãs para PSP',
        ru: 'Tradução de Living FLCL, Evangelion Not End e Планета\u00a0Мисато',
        es: 'Legendas do patch em espanhol da edição de 1997; as cenas novas de 2006 são puladas',
        pt: 'Legendas e menus em português do Brasil',
        ja: 'O roteiro original em japonês',
      },
      controls: 'Controles',
      keys: [
        ['Clique, Espaço, Enter', 'Próxima fala'],
        ['Ctrl (segurar)', 'Pular'],
        ['Esc', 'Painel de pausa'],
        ['Clique direito', 'Voltar'],
        ['Rodinha', 'Rolar uma lista, ampliar uma imagem do álbum'],
        ['Botão do meio', 'A imagem do álbum inteira de novo'],
        ['L', 'Trocar de idioma'],
        ['Alt + Enter', 'Tela cheia'],
      ],
      touch: 'Tela sensível ao toque',
      touchKeys: [
        ['Toque', 'Próxima fala, ou o botão sob o dedo'],
        ['Deslizar para baixo, a aba PAUSA', 'Painel de pausa'],
        ['Tocar e segurar', 'Voltar, como um clique direito'],
        ['Dois dedos (segurar)', 'Pular'],
        ['Arrastar', 'Medidores, barras de rolagem, listas'],
        ['Beliscar, arrastar', 'Ampliar e mover uma imagem do álbum'],
        ['Toque com dois dedos', 'A imagem do álbum inteira de novo'],
        ['Painel de pausa, Configurações', 'Idioma, tela cheia'],
      ],
      failed: 'Não foi possível carregar o jogo:',
    },
  },
};

/** An element with its attributes (`k` names the words it shows) and children. */
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [name, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (name === 'class') e.className = v;
    else if (name === 'k') e.dataset.k = v;
    else e.setAttribute(name, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) e.append(kid);
  return e;
}

/** The words at `path` ("about.main.0.title") in `words`. */
function wordsAt(words, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), words);
}

function loadImage(src) {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => img);
}

/** The honeycomb tile, drawn as the Pause Panel draws its screen's. */
function hexTile() {
  const { r, line, cols, rows } = HEX;
  const dx = r * 1.5;
  const dy = r * Math.sqrt(3);
  const c = document.createElement('canvas');
  c.width = Math.round(dx * 2 * (cols / 2));
  c.height = Math.round(dy * rows);
  const g = c.getContext('2d');
  g.strokeStyle = line;
  g.lineWidth = 1;
  for (let col = -1; col <= cols + 1; col++) {
    for (let row = -1; row <= rows + 1; row++) {
      const cx = col * dx;
      const cy = row * dy + (col & 1 ? dy / 2 : 0);
      g.beginPath();
      for (let a = 0; a < 6; a++) {
        const t = (Math.PI / 3) * a;
        const x = cx + r * Math.cos(t);
        const y = cy + r * Math.sin(t);
        if (a) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.closePath();
      g.stroke();
    }
  }
  return c.toDataURL();
}

export class FrontPage {
  /**
   * `onLanguage(lang)` when a language is picked, `onPress()` in the click on Start (what a browser allows only
   * in a click), `onStart()` when Start has flashed (a promise; if it fails, the page says so and Start can be
   * pressed again), `onTab(tab)` when the tab changes.
   */
  constructor(root, { lang = 'en', tab = '', onLanguage, onPress, onStart, onTab } = {}) {
    this.root = root;
    this.lang = LANGS.includes(lang) ? lang : 'en';
    this.onLanguage = onLanguage || (() => {});
    this.onPress = onPress || (() => {});
    this.onStart = onStart || (() => {});
    this.onTab = onTab || (() => {});
    this.tab = '';
    this._starting = false;
    this._build();
    this.setLanguage(this.lang);
    this.select(this._tabFromHash() || (TABS.includes(tab) ? tab : 'about'), { quiet: true });
    this._onHash = () => { const t = this._tabFromHash(); if (t) this.select(t); };
    window.addEventListener('hashchange', this._onHash);
    this._art();
  }

  get visible() { return !this.root.hidden; }

  show() {
    this.root.hidden = false;
    // The page scrolls in a box of its own, and Space or the arrow keys scroll a box only once something in it
    // has focus: so it takes focus itself when nothing else has it, and the keys work before the first click.
    this.root.tabIndex = -1;
    if (!document.activeElement || document.activeElement === document.body) this.root.focus({ preventScroll: true });
  }

  hide() {
    this.root.hidden = true;
    window.removeEventListener('hashchange', this._onHash);
  }

  _tabFromHash() {
    const h = location.hash.replace(/^#/, '');
    return TABS.includes(h) ? h : '';
  }

  // ---------------------------------------------------------------- building

  _build() {
    const R = this.root;
    R.className = 'front';
    R.replaceChildren();

    // the pictures are given once the language is known (setLanguage): the logo is lettered in it
    const logo = el('img', {
      class: 'front-logo', width: 889, height: 256, decoding: 'async',
      alt: WORDS.en.title.main, 'data-alt': 'title.main', 'data-pic': 'BG02tl01',
    });
    const logoSe = el('img', {
      class: 'front-logo-se', width: 278, height: 95, decoding: 'async',
      alt: WORDS.en.title.se, 'data-alt': 'title.se', 'data-pic': 'BG02tl02',
    });
    const title = el('h1', { class: 'front-title' },
      logo, logoSe,
      el('span', { class: 'front-title-text', k: 'title.text' }));
    // with no copy of the game to read the lettering from, the title is set in type instead
    const noLogo = () => title.classList.add('no-logo');
    logo.addEventListener('error', noLogo);
    logoSe.addEventListener('error', noLogo);
    this.logos = [logo, logoSe];
    this._noLogo = noLogo;
    // pictures that come after all (asked for again, or in another language) take the type's place again
    const hasLogo = () => {
      if (this.logos.every((img) => img.complete && img.naturalWidth > 0)) title.classList.remove('no-logo');
    };
    logo.addEventListener('load', hasLogo);
    logoSe.addEventListener('load', hasLogo);
    this._hasLogo = hasLogo;
    this._logoUrls = new Map();
    this._logoToken = 0;

    this.tabButtons = {};
    const tablist = el('div', { class: 'front-tablist', role: 'tablist' });
    this.tablist = tablist;
    for (const t of TABS) {
      const b = el('button', {
        type: 'button', class: 'front-box front-tab', role: 'tab', id: `front-tab-${t}`,
        'aria-controls': `front-${t}`, 'aria-selected': 'false', tabindex: '-1', 'data-tab': t,
      }, el('span', { class: 'front-box-label', k: `tabs.${t}` }));
      b.addEventListener('click', () => this.select(t));
      this.tabButtons[t] = b;
      tablist.append(b);
    }
    tablist.addEventListener('keydown', (e) => this._tabKey(e));

    const head = el('header', { class: 'front-head' },
      title,
      el('nav', { class: 'front-tabs' }, tablist));

    this.panes = {};
    const screen = el('div', { class: 'front-screen' },
      ['tl', 'tr', 'bl', 'br'].map((c) => el('i', { class: `front-corner ${c}`, 'aria-hidden': 'true' })));
    for (const t of TABS) {
      const pane = el('section', {
        class: `front-pane front-pane-${t}`, id: `front-${t}`, role: 'tabpanel',
        'aria-labelledby': `front-tab-${t}`, tabindex: '0', hidden: true,
      },
      this._paneHead(t),
      { about: () => this._about(), download: () => this._download(), play: () => this._play(), games: () => this._games() }[t](),
      el('footer', { class: 'front-pane-foot' },
        el('p', { k: `foot.${t}` }),
        el('a', { class: 'front-repo', href: REPO, target: '_blank', rel: 'noopener' }, REPO_TEXT)));
      this.panes[t] = pane;
      screen.append(pane);
    }

    const copy = el('footer', { class: 'front-copy' },
      el('img', {
        src: at('/api/img/BG02COPY?arc=bg02'), width: 401, height: 34, decoding: 'async', loading: 'lazy',
        alt: '© 1997, 2006 GAINAX  © 2006 CYBERFRONT',
      }));
    copy.querySelector('img').addEventListener('error', (e) => e.target.replaceWith(e.target.alt));

    R.style.setProperty('--front-ground', `url("${at('/api/img/BG02?arc=bg02')}")`);
    R.append(el('div', { class: 'front-ground', 'aria-hidden': 'true' }), head, screen, copy);
  }

  /** A page's head as the Pause Panel's screen has it: warning stripes, its name, the port's word, a rule. */
  _paneHead(t) {
    return el('div', { class: 'front-pane-head' },
      el('span', { class: 'front-stripes', 'aria-hidden': 'true' }),
      el('h2', { class: 'front-pane-title', k: `heads.${t}` }),
      el('div', { class: 'front-status', 'aria-hidden': 'true' },
        el('span', { class: 'front-status-word', k: 'status' }),
        el('span', { class: 'front-edition' })));
  }

  _sectTitle(k) { return el('h3', { class: 'front-sect-title', k }); }

  _about() {
    const W = WORDS.en.about;
    return el('div', { class: 'front-about' },
      el('div', { class: 'front-lead' }, W.lead.map((_, i) => el('p', {},
        el('span', { k: `about.lead.${i}` }),
        i === W.lead.length - 1 ? el('span', { k: `about.files.${staticCopy ? 'site' : 'folder'}` }) : null))),
      el('section', { class: 'front-sect' },
        this._sectTitle('about.addsTitle'),
        el('p', { class: 'front-note', k: 'about.addsLead' }),
        el('ul', { class: 'front-main' }, W.main.map((_, i) => el('li', { class: 'front-node' },
          this._shot(SHOTS[i], `about.main.${i}.shot`),
          el('span', { class: 'front-tag', k: `about.main.${i}.where` }),
          el('h4', { class: 'front-node-title', k: `about.main.${i}.title` }),
          el('p', { k: `about.main.${i}.text` })))),
        el('ul', { class: 'front-more' }, W.more.map((_, i) => el('li', {},
          el('h4', { k: `about.more.${i}.title` }),
          el('p', { k: `about.more.${i}.text` }))))),
      el('section', { class: 'front-sect' },
        this._sectTitle('about.builtTitle'),
        W.built.map((_, i) => el('p', { class: i === W.built.length - 1 ? 'front-note' : 'front-body', k: `about.built.${i}` })),
        el('a', { class: 'front-node front-source', href: REPO, target: '_blank', rel: 'noopener' },
          el('span', { class: 'front-tag', k: 'about.source' }),
          el('span', { class: 'front-source-url' }, REPO_TEXT))),
      this._credits());
  }

  /**
   * The fan translations' credits, one after the other: a line, and where there is a site to go to, its name
   * as a link to it. On About and on Play.
   */
  _credits() {
    return el('div', { class: 'front-credits' }, Object.entries(CREDITS).map(([lang, sites]) => el('section', { class: 'front-sect' },
      this._sectTitle(`credits.${lang}.title`),
      el('p', { class: 'front-note', k: `credits.${lang}.text` }),
      sites.length ? el('div', { class: 'front-credit-links' }, sites.map((c) => el('a', {
        class: 'front-node front-source front-credit', href: c.href, target: '_blank', rel: 'noopener',
      }, el('span', { class: 'front-source-url' }, c.name)))) : null)));
  }

  /** A picture of the game, shown as the game's own screen is: black around it, a thin dark-orange edge. */
  _shot(shot, altKey) {
    if (!shot) return null;
    const img = el('img', {
      class: 'front-shot', src: shot.src, width: shot.width, height: shot.height,
      loading: 'lazy', decoding: 'async', 'data-alt': altKey, alt: '',
    });
    img.addEventListener('error', () => img.remove());
    return img;
  }

  _download() {
    // Each app's box is a link to its file: a click starts the download, and the page stays as it is.
    return el('div', { class: 'front-download' }, APP_ORDER.map((app) => {
      const title = this._sectTitle(`download.apps.${app}.title`);
      title.id = `front-app-${app}`;
      return el('section', { class: 'front-sect' },
        title,
        el('p', { class: 'front-body', k: `download.apps.${app}.text` }),
        el('p', { class: 'front-note', k: `download.apps.${app}.note` }),
        el('a', {
          class: 'front-box front-get', id: `front-get-${app}`, href: APPS[app], download: '',
          'aria-labelledby': `front-get-${app} front-app-${app}`,
        }, el('span', { class: 'front-box-label', k: 'download.get' })));
    }));
  }

  _games() {
    // Each game's box is a link to its own site, in this tab, as Download's boxes are to their files.
    return el('div', { class: 'front-games' }, Object.entries(GAMES).map(([game, href]) => {
      const title = this._sectTitle(`games.list.${game}.title`);
      title.id = `front-game-${game}`;
      return el('section', { class: 'front-sect' },
        title,
        el('p', { class: 'front-body', k: `games.list.${game}.text` }),
        el('a', {
          class: 'front-box front-get', id: `front-go-${game}`, href,
          'aria-labelledby': `front-go-${game} front-game-${game}`,
        }, el('span', { class: 'front-box-label', k: 'games.go' })));
    }));
  }

  _play() {
    this.langInputs = {};
    const langs = el('fieldset', { class: 'front-langs' },
      el('legend', { class: 'front-sect-title', k: 'play.language' }),
      LANGS.map((l) => {
        const input = el('input', { type: 'radio', name: 'front-lang', value: l });
        input.addEventListener('change', () => { if (input.checked) this.onLanguage(l); });
        this.langInputs[l] = input;
        return el('label', { class: 'front-node front-lang' },
          input,
          el('span', { class: 'front-lamp', 'aria-hidden': 'true' }),
          el('span', { class: 'front-lang-name', lang: l }, LANG_NAMES[l]),
          el('span', { class: 'front-lang-desc', k: `play.langs.${l}` }));
      }));

    this.startButton = el('button', { type: 'button', class: 'front-box front-start' },
      el('span', { class: 'front-box-label front-start-label' }));
    this.startButton.addEventListener('click', () => this._start());
    this.error = el('p', { class: 'front-error', role: 'alert', hidden: true });

    // the mouse and keyboard, then a touch screen's fingers
    const list = (name) => el('dl', {}, WORDS.en.play[name].map((_, i) => el('div', {},
      el('dt', { k: `play.${name}.${i}.0` }),
      el('dd', { k: `play.${name}.${i}.1` }))));
    return el('div', { class: 'front-play' },
      langs,
      el('div', { class: 'front-go' },
        this.startButton,
        this.error,
        el('div', { class: 'front-keys' },
          this._sectTitle('play.controls'),
          list('keys')),
        el('div', { class: 'front-keys' },
          this._sectTitle('play.touch'),
          list('touchKeys'))),
      // under the languages where there are two columns, after the controls where there is one
      this._credits());
  }

  // ---------------------------------------------------------------- the game's pictures

  async _art() {
    this.root.style.setProperty('--front-grid', `url("${hexTile()}")`);
    try {
      const img = await loadImage(at('/api/img/select2?arc=frame'));
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const G = BOX.glass;
      const w = Math.min(G.x1, img.width - 1) - G.x0 + 1;
      const d = g.getImageData(G.x0, G.y0, w, G.y1 - G.y0 + 1);
      for (let i = 3; i < d.data.length; i += 4) d.data[i] = G.alpha;
      g.putImageData(d, G.x0, G.y0);
      const box = document.createElement('canvas');
      box.width = BOX.w;
      box.height = BOX.h;
      box.getContext('2d').drawImage(c, 0, 0, BOX.w, BOX.h, 0, 0, BOX.w, BOX.h);
      this.root.style.setProperty('--front-box', `url("${box.toDataURL()}")`);
      this.root.classList.add('has-box');
    } catch {
      // no picture to cut the boxes from: they keep the plain stand-in the style sheet gives them
    }
  }

  // ---------------------------------------------------------------- language and tabs

  setLanguage(lang) {
    this.lang = LANGS.includes(lang) ? lang : 'en';
    const W = WORDS[this.lang];
    this.root.lang = this.lang;
    for (const node of this.root.querySelectorAll('[data-k]')) {
      const s = wordsAt(W, node.dataset.k);
      if (typeof s === 'string') node.textContent = s;
    }
    for (const img of this.root.querySelectorAll('img[data-alt]')) img.alt = wordsAt(W, img.dataset.alt) || '';
    const edition = panelWords(this.lang).edition;
    for (const node of this.root.querySelectorAll('.front-edition')) node.textContent = edition;
    this.tablist.setAttribute('aria-label', W.tabsLabel);
    this.root.querySelector('.front-start-label').textContent = menuLabel('Start', this.lang);
    for (const l of LANGS) this.langInputs[l].checked = l === this.lang;
    if (this._failure) this._showError(this._failure);
    this._letterLogos(this.lang);
  }

  /**
   * The title's two pictures in `lang`: the game's own in Japanese, lettered anew in English and Russian, the
   * English ones in Spanish
   * (title-logo.js), as the title screen shows them. Until they are ready the pictures shown stay.
   */
  async _letterLogos(lang, tries = 0) {
    const token = ++this._logoToken;
    const srcs = await Promise.all(this.logos.map((img) => this._logoSrc(img.dataset.pic, lang)));
    if (token !== this._logoToken) return;
    if (srcs.some((src) => !src)) {
      this._noLogo();
      // one that did not come this time (not one the copy does not have) is asked for again: after 2 s,
      // then 4, 8, 16 and 32, while the page is still up in this language
      if (srcs.some((src) => src === undefined) && tries < 5) {
        setTimeout(() => {
          if (token === this._logoToken && !this.root.hidden) this._letterLogos(lang, tries + 1);
        }, 2000 * 2 ** tries);
      }
      return;
    }
    this.logos.forEach((img, i) => { if (img.getAttribute('src') !== srcs[i]) img.src = srcs[i]; });
    this._hasLogo();
  }

  /**
   * The address of the title picture `name` in `lang`: null when there is none to have (no copy of the game),
   * undefined when it did not come this time, which is not kept, so that the next to ask fetches it again.
   */
  _logoSrc(name, lang) {
    const url = at(`/api/img/${name}?arc=bg02`);
    if (lang === 'ja') return Promise.resolve(url);
    const key = `${name}#${lang}`;
    if (!this._logoUrls.has(key)) {
      const made = (async () => {
        let res;
        try {
          res = await fetch(url);
        } catch {
          return undefined;   // the request itself failed
        }
        // a server in trouble, or one asking to be asked later, may have it the next time
        if (!res.ok) return res.status >= 500 || res.status === 408 || res.status === 429 ? undefined : null;
        const pic = await letter(name.toLowerCase(), await createImageBitmap(await res.blob()), lang);
        const c = document.createElement('canvas');
        c.width = pic.width;
        c.height = pic.height;
        c.getContext('2d').drawImage(pic, 0, 0);
        const blob = await new Promise((done) => c.toBlob(done, 'image/png'));
        return blob ? URL.createObjectURL(blob) : null;
      })().catch(() => null);
      this._logoUrls.set(key, made);
      made.then((src) => { if (src === undefined && this._logoUrls.get(key) === made) this._logoUrls.delete(key); });
    }
    return this._logoUrls.get(key);
  }

  select(tab, { focus = false, quiet = false } = {}) {
    if (!TABS.includes(tab)) return;
    this.tab = tab;
    for (const t of TABS) {
      const on = t === tab;
      const b = this.tabButtons[t];
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      this.panes[t].hidden = !on;
    }
    if (focus) this.tabButtons[tab].focus();
    if (!quiet) {
      history.replaceState(null, '', `#${tab}`);
      this.onTab(tab);
    }
  }

  /** The arrow keys, Home and End move along the tabs, as tabs do. */
  _tabKey(e) {
    const i = TABS.indexOf(this.tab);
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (i + TABS.length - 1) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    this.select(TABS[next], { focus: true });
  }

  // ---------------------------------------------------------------- Start

  /** The box flashes as the title's chosen box does, then the game starts. */
  _start() {
    if (this._starting) return;
    this._starting = true;
    this.onPress();
    this._failure = null;
    this.error.hidden = true;
    const b = this.startButton;
    b.setAttribute('aria-disabled', 'true');
    b.classList.remove('flash');
    void b.offsetWidth; // the flash starts again from its first frame
    b.classList.add('flash');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => {
      Promise.resolve()
        .then(() => this.onStart())
        .catch((err) => this.fail(err))
        .finally(() => {
          this._starting = false;
          b.classList.remove('flash');
          b.removeAttribute('aria-disabled');
        });
    }, still ? 0 : FLASH_MS);
  }

  /** The game could not be loaded: the Play page says why, and Start can be tried again. */
  fail(err) {
    this._failure = String((err && err.message) || err || '');
    this._showError(this._failure);
    if (this.root.hidden) this.show();
    this.select('play', { quiet: true });
  }

  _showError(msg) {
    this.error.textContent = `${WORDS[this.lang].play.failed} ${msg}`;
    this.error.hidden = false;
  }
}

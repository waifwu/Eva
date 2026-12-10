/**
 * The page the port opens on. A browser lets a page make sound only after a click, so the game cannot start
 * the moment the page opens as the original does on launch; this page is where that click is made. It has
 * three tabs: what the port is (About), the port's apps (Download; left out inside an app) and Play, where the language is chosen and the
 * game is started.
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
import { at, inApp, staticCopy } from './site.js';

// an app has no Download tab: it is what the tab gives
const TABS = inApp ? ['about', 'play'] : ['about', 'download', 'play'];
const LANGS = ['en', 'ru', 'es', 'ja'];
const LANG_NAMES = { en: 'English', ru: 'Русский', es: 'Español', ja: '日本語' };
const REPO = 'https://github.com/waifwu/Eva';
const REPO_TEXT = 'github.com/waifwu/Eva';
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
// Whose the fan translations are. Russian: the two sites it came from, by the names they go by. Spanish: the
// patch names its makers in its own first lines, which the credit's words repeat; it has no site to link.
const CREDITS = {
  ru: [
    { name: 'Living FLCL', href: 'https://livingflcl.evanotend.com/games/girlfriend-of-steel.html#totop' },
    { name: 'Evangelion Not End', href: 'https://evanotend.com/' },
  ],
  es: [],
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
    tabs: { about: 'About', download: 'Download', play: 'Play' },
    credits: {
      ru: { title: 'Russian translation', text: 'The Russian subtitles come from the fan translation by:' },
      es: { title: 'Spanish translation', text: 'The Spanish subtitles come from the fan translation by Fansubs of Steel: Masterjuantex translated it from EclipseZeta\'s English, and roxfan edited and rebuilt it.' },
    },
    heads: { about: 'About', download: 'Download', play: 'Play' },
    status: 'WEB PORT',
    foot: {
      about: 'Esc in a scene opens the Pause Panel',
      download: '',
      play: 'Choose a language and click Start',
    },
    about: {
      lead: [
        'A port of Neon Genesis Evangelion: Girlfriend of Steel Special Edition, the 2006 Windows release, that plays in a web browser.',
        'It runs the game\'s own 62 scripts on the game\'s own files: the pictures, voices, music, menus and timing are the original\'s, in English, Russian, Spanish or Japanese.',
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
        { title: 'Four languages', text: 'English and Japanese from the 2006 edition, Russian and Spanish from fan patches for the 1997 edition. The L key switches at once, the title logo, menus and panels included.' },
        { title: 'Font', text: 'The lines, the choices and the log are lettered in a sans-serif face; Settings ▸ Font changes it to a serif or rounded one, or to the game\'s own lettering. The English, Russian and Spanish text was read from the game\'s line pictures.' },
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
        en: 'Subtitles from the 2006 Special Edition',
        ru: 'Subtitles from the 1997 Russian patch; scenes new in 2006 are skipped',
        es: 'Subtitles from the Spanish patch for the 1997 edition; scenes new in 2006 are skipped',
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
    tabs: { about: 'Об игре', download: 'Скачать', play: 'Играть' },
    credits: {
      ru: { title: 'Русский перевод', text: 'Русские субтитры взяты из любительского перевода команд:' },
      es: { title: 'Испанский перевод', text: 'Испанские субтитры взяты из любительского перевода команды Fansubs of Steel: Masterjuantex перевёл игру с английского перевода EclipseZeta, а roxfan отредактировал и собрал перевод.' },
    },
    heads: { about: 'Об игре', download: 'Скачать', play: 'Играть' },
    status: 'ВЕБ-ВЕРСИЯ',
    foot: {
      about: 'Esc во время сцены открывает панель паузы',
      download: '',
      play: 'Выберите язык и нажмите «Начать»',
    },
    about: {
      lead: [
        'Порт Neon Genesis Evangelion: Girlfriend of Steel Special Edition, издания для Windows 2006 года, который работает в браузере.',
        'Он исполняет 62 сценария самой игры на её собственных файлах: картинки, голоса, музыка, меню и тайминги остаются как в оригинале, на английском, русском, испанском или японском.',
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
        { title: 'Четыре языка', text: 'Английский и японский из издания 2006 года, русский и испанский из любительских переводов издания 1997 года. Клавиша L переключает язык сразу, вместе с логотипом, меню и панелями.' },
        { title: 'Шрифт', text: 'Реплики, варианты выбора и журнал набраны шрифтом без засечек; в «Настройки ▸ Шрифт» можно выбрать шрифт с засечками, округлый или надписи самой игры. Английский, русский и испанский текст прочитан с картинок реплик игры.' },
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
        en: 'Субтитры из Special Edition 2006 года',
        ru: 'Субтитры из русского перевода 1997 года; сцены, добавленные в 2006 году, пропускаются',
        es: 'Субтитры из испанского перевода издания 1997 года; сцены, добавленные в 2006 году, пропускаются',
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
    tabs: { about: 'Acerca de', download: 'Descargar', play: 'Jugar' },
    credits: {
      ru: { title: 'Traducción al ruso', text: 'Los subtítulos en ruso proceden de la traducción de aficionados de:' },
      es: { title: 'Traducción al español', text: 'Los subtítulos en español proceden de la traducción de aficionados de Fansubs of Steel: Masterjuantex la tradujo del inglés de EclipseZeta, y roxfan la editó y recompiló.' },
    },
    heads: { about: 'Acerca de', download: 'Descargar', play: 'Jugar' },
    status: 'VERSIÓN WEB',
    foot: {
      about: 'Esc en una escena abre el panel de pausa',
      download: '',
      play: 'Elige un idioma y pulsa Empezar',
    },
    about: {
      lead: [
        'Una adaptación de Neon Genesis Evangelion: Girlfriend of Steel Special Edition, la edición de 2006 para Windows, que se juega en un navegador web.',
        'Ejecuta los 62 guiones del propio juego sobre sus propios archivos: las imágenes, las voces, la música, los menús y los tiempos son los del original, en inglés, ruso, español o japonés.',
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
        { title: 'Cuatro idiomas', text: 'Inglés y japonés de la edición de 2006, ruso y español de parches de aficionados para la edición de 1997. La tecla L cambia al instante, incluidos el logotipo del título, los menús y los paneles.' },
        { title: 'Fuente', text: 'Los textos, las elecciones y el historial se muestran en una letra sin serifas; Ajustes ▸ Fuente la cambia por una con serifas o redondeada, o por la rotulación propia del juego. El texto en inglés, ruso y español se leyó de las imágenes de texto del juego.' },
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
        en: 'Subtítulos de la Special Edition de 2006',
        ru: 'Subtítulos del parche ruso de 1997; se omiten las escenas nuevas de 2006',
        es: 'Subtítulos del parche español para la edición de 1997; se omiten las escenas nuevas de 2006',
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
    tabs: { about: '概要', download: 'ダウンロード', play: 'プレイ' },
    credits: {
      ru: { title: 'ロシア語翻訳', text: 'ロシア語字幕は、次のチームによるファン翻訳です。' },
      es: { title: 'スペイン語翻訳', text: 'スペイン語字幕は、Fansubs of Steel によるファン翻訳です。EclipseZeta の英訳から Masterjuantex が翻訳し、roxfan が編集・再構築しました。' },
    },
    heads: { about: '概要', download: 'ダウンロード', play: 'プレイ' },
    status: 'WEB PORT',
    foot: {
      about: 'シーン中に Esc でポーズパネル',
      download: '',
      play: '言語を選んで Start をクリック',
    },
    about: {
      lead: [
        '『新世紀エヴァンゲリオン 鋼鉄のガールフレンド 特別編』（2006年・Windows版）を、ウェブブラウザで遊べるようにした移植版です。',
        'ゲーム本来の62本のスクリプトを、ゲーム自身のデータで動かします。画像・音声・音楽・メニュー・タイミングはオリジナルのままで、英語・ロシア語・スペイン語・日本語に対応しています。',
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
        { title: '4つの言語', text: '英語と日本語は2006年版から、ロシア語とスペイン語は1997年版用のファン翻訳パッチから。L キーでタイトルロゴ・メニュー・パネルも含めてすぐ切り替わります。' },
        { title: 'フォント', text: '台詞・選択肢・ログはゴシック体で表示されます。設定 ▸ フォントで、明朝・丸ゴシック、またはゲーム本来の文字に切り替えられます。英語・ロシア語・スペイン語の文章は、ゲームの台詞画像から読み取ったものです。' },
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
        en: '2006年版「特別編」の英語字幕',
        ru: '1997年のロシア語パッチの字幕（2006年の新しいシーンは省略）',
        es: '1997年版用スペイン語パッチの字幕（2006年の新しいシーンは省略）',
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
    const tablist = el('div', { class: 'front-tabs', role: 'tablist' });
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
      tablist);

    this.panes = {};
    const screen = el('div', { class: 'front-screen' },
      ['tl', 'tr', 'bl', 'br'].map((c) => el('i', { class: `front-corner ${c}`, 'aria-hidden': 'true' })));
    for (const t of TABS) {
      const pane = el('section', {
        class: `front-pane front-pane-${t}`, id: `front-${t}`, role: 'tabpanel',
        'aria-labelledby': `front-tab-${t}`, tabindex: '0', hidden: true,
      },
      this._paneHead(t),
      t === 'about' ? this._about() : t === 'download' ? this._download() : this._play(),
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

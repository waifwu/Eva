/**
 * The words of the game's own menus and panels in each language: the labels the scripts give the title and
 * settings rows, the lettering in the panels' pictures and the port's own panel words. English is what the
 * 2006 edition shows (in Japanese too, where its pictures and scripts are lettered in English); Russian and
 * Spanish are the port's. A word with no entry for a language is shown as the game has it.
 */

/**
 * The labels of the select02 rows and lists, as the scripts and the settings lists give them, and the boxes of
 * the port's System Settings row (main.js, systemGroups), named in English like the original's.
 */
const MENU = {
  en: { '戻る': 'Return', '大': 'Large', '中': 'Medium', '小': 'Small', '極小': 'Tiny' },
  ru: {
    Start: 'Начать', Load: 'Загрузить', 'System Settings': 'Настройки', Album: 'Альбом', Exit: 'Выход',
    'Face Size': 'Размер лиц', Return: 'Назад',
    Volume: 'Громкость', Language: 'Язык', 'Visual Settings': 'Графика', 'Game Settings': 'Игра',
    Voice: 'Голоса', Music: 'Музыка', 'Sound Effects': 'Эффекты',
    Font: 'Шрифт', 'Full Screen': 'Полный экран', 'Dialogue Pacing': 'Темп диалогов', Layout: 'Вид',
    '戻る': 'Назад', '大': 'Крупные', '中': 'Средние', '小': 'Мелкие', '極小': 'Очень мелкие',
  },
  es: {
    Start: 'Empezar', Load: 'Cargar', 'System Settings': 'Ajustes', Album: 'Álbum', Exit: 'Salir',
    'Face Size': 'Tamaño de las caras', Return: 'Volver',
    Volume: 'Volumen', Language: 'Idioma', 'Visual Settings': 'Gráficos', 'Game Settings': 'Juego',
    Voice: 'Voces', Music: 'Música', 'Sound Effects': 'Efectos',
    Font: 'Fuente', 'Full Screen': 'Pantalla completa', 'Dialogue Pacing': 'Ritmo de diálogos', Layout: 'Vista',
    '戻る': 'Volver', '大': 'Grandes', '中': 'Medianas', '小': 'Pequeñas', '極小': 'Muy pequeñas',
  },
  pt: {
    Start: 'Começar', Load: 'Carregar', 'System Settings': 'Configurações', Album: 'Álbum', Exit: 'Sair',
    'Face Size': 'Tamanho dos rostos', Return: 'Voltar',
    Volume: 'Volume', Language: 'Idioma', 'Visual Settings': 'Imagem', 'Game Settings': 'Jogo',
    Voice: 'Vozes', Music: 'Música', 'Sound Effects': 'Efeitos',
    Font: 'Fonte', 'Full Screen': 'Tela cheia', 'Dialogue Pacing': 'Ritmo dos diálogos', Layout: 'Layout',
    '戻る': 'Voltar', '大': 'Grandes', '中': 'Médios', '小': 'Pequenos', '極小': 'Mínimos',
  },
};

/** A select02 label in `lang`; a trailing " *" (the current choice) is kept. */
export function menuLabel(label, lang) {
  const s = String(label ?? '');
  if (lang === 'ja') return s;
  const m = /^(.*?)( \*)?$/.exec(s);
  const base = m[1];
  const star = m[2] || '';
  const table = MENU[lang] || MENU.en;
  const out = table[base.trim()] ?? (lang !== 'en' ? MENU.en[base.trim()] : undefined) ?? base;
  return out + star;
}

/** The panels' words: Japanese shows the English of the original's pictures. */
const PANEL = {
  en: {
    pausePlate: 'PAUSE PANEL', pauseTab: 'PAUSE', suspended: 'GAME SUSPENDED', edition: 'IRON MAIDEN  SPECIAL EDITION',
    lamps: ['SKIP', 'Q.SAVE', 'Q.LOAD', 'HINT'], keys: ['SKIP', 'SAVE', 'LOAD', 'HINT'],
    animation: 'Animation',
  },
  ru: {
    pausePlate: 'ПАУЗА', pauseTab: 'ПАУЗА', suspended: 'ИГРА ПРИОСТАНОВЛЕНА', edition: 'СТАЛЬНАЯ ПОДРУЖКА  ОСОБОЕ ИЗДАНИЕ',
    lamps: ['ПРОПУСК', 'Б.СОХР.', 'Б.ЗАГР.', 'ПОДСКАЗКА'], keys: ['ПРОП.', 'СОХР.', 'ЗАГР.', 'ПОДСК.'],
    animation: 'Анимация',
  },
  // the edition plate keeps the game's English name, as the Spanish translation and the logo do
  es: {
    pausePlate: 'PAUSA', pauseTab: 'PAUSA', suspended: 'JUEGO EN PAUSA', edition: 'IRON MAIDEN  SPECIAL EDITION',
    lamps: ['SALTAR', 'G.RÁPIDO', 'C.RÁPIDA', 'PISTA'], keys: ['SALTAR', 'GUARD.', 'CARGAR', 'PISTA'],
    animation: 'Animación',
  },
  pt: {
    pausePlate: 'PAUSA', pauseTab: 'PAUSA', suspended: 'JOGO PAUSADO', edition: 'IRON MAIDEN  SPECIAL EDITION',
    lamps: ['PULAR', 'S.RÁPIDO', 'C.RÁPIDO', 'DICA'], keys: ['PULAR', 'SALVAR', 'CARREG.', 'DICA'],
    animation: 'Animação',
  },
};

export function panelWords(lang) {
  return PANEL[lang] || PANEL.en;
}

/** What the chapter list's tags say. */
const TAGS = {
  en: { story: 'STORY', adventure: 'ADVENTURE', choice: 'CHOICE', ending: 'ENDING', se: '2006 SE' },
  ru: { story: 'СЮЖЕТ', adventure: 'ПОИСК', choice: 'ВЫБОР', ending: 'КОНЦОВКА', se: 'БОНУС' },
  es: { story: 'HISTORIA', adventure: 'EXPLORACIÓN', choice: 'ELECCIÓN', ending: 'FINAL', se: 'EXTRA' },
  pt: { story: 'HISTÓRIA', adventure: 'EXPLORAÇÃO', choice: 'ESCOLHA', ending: 'FINAL', se: 'EXTRA' },
};

export function chapterTag(tag, lang) {
  const k = String(tag || '').toLowerCase();
  return (TAGS[lang] || TAGS.en)[k] || TAGS.en[k] || k.toUpperCase();
}

/** The save slots' place names in Russian, row for row with SAVE_PLACES and SAVE_PLACES_EN. */
const SCHOOL = '1-я средняя школа';
const KABUKI = 'Син-Кабуки-тё';
const HOSPITAL = 'Госпиталь ССО';
const NERV = 'Штаб NERV';
export const SAVE_PLACES_RU = [
  `${SCHOOL}  Шкафчики для обуви`,
  `${SCHOOL}  Коридор`,
  `${SCHOOL}  За теннисным кортом`,
  `${SCHOOL}  Кабинет домоводства`,
  `${SCHOOL}  Крыша`,
  `${SCHOOL}  Библиотека`,
  `${SCHOOL}  Класс`,
  `${KABUKI}  Квартал 1-1`,
  `${KABUKI}  Квартал 1-2`,
  `${KABUKI}  Квартал 1-4`,
  `${KABUKI}  Квартал 2-2`,
  `${KABUKI}  Квартал 2-3`,
  `${KABUKI}  Квартал 3-2`,
  `${KABUKI}  Квартал 3-3`,
  `${KABUKI}  Квартал 4-3`,
  `${KABUKI}  Квартал 5-1`,
  `${KABUKI}  Квартал 5-3`,
  `${KABUKI}  Квартал 5-4`,
  `${KABUKI}  Квартал 6-2`,
  `${KABUKI}  Квартал 6-3`,
  `${KABUKI}  Тротуар у путепровода`,
  `${KABUKI}  Кафе «Ренуар»`,
  `${HOSPITAL}  Вход`,
  `${HOSPITAL}  Вестибюль`,
  `${HOSPITAL}  Коридор`,
  `${HOSPITAL}  Туалет`,
  `${HOSPITAL}  Крыша`,
  `${HOSPITAL}  Реанимация`,
  `${HOSPITAL}  Реанимация`,
  `${NERV}  Ворота Геофронта`,
  `${NERV}  Проход A-1`,
  `${NERV}  Проход B-1`,
  `${NERV}  Проход B-2`,
  `${NERV}  Сектор D-5`,
  `${NERV}  Эскалатор E-1 (вниз)`,
  `${NERV}  Эскалатор E-1 (вверх)`,
  `${NERV}  Проход C-1 (туда)`,
  `${NERV}  Проход C-1 (обратно)`,
  `${NERV}  Лифтовый холл L-1`,
  `${NERV}  Проход C-2 (туда)`,
  `${NERV}  Проход C-2 (обратно)`,
  `${NERV}  Арбузная грядка Кадзи`,
  `${NERV}  Лифт V-1`,
  `${NERV}  Лифтовый холл L-2`,
  `${NERV}  Мужская раздевалка`,
  `${NERV}  Уголок с автоматами`,
  `${NERV}  Лифтовый холл L-3`,
  `${NERV}  Центральный командный пункт`,
  `${NERV}  Проход G-4 (туда)`,
  `${NERV}  Проход G-4 (обратно)`,
  `${NERV}  Лаборатория д-ра Акаги`,
  `${NERV}  Лифтовый холл L-4`,
  `${NERV}  Ангар Евы-00`,
  `${NERV}  Ангар Евы-01`,
  `${NERV}  Ангар Евы-02`,
  `${NERV}  Комната ожидания`,
  'Карта на столе',
  'Перерыв',
];

/** The same in Spanish, with the patch's own names for the places its menus name. */
const SCHOOL_ES = 'Instituto n.º 1';
const KABUKI_ES = 'Shin-Kabukicho';
const HOSPITAL_ES = 'Hospital de las JSSDF';
const NERV_ES = 'Cuartel de NERV';
export const SAVE_PLACES_ES = [
  `${SCHOOL_ES}  Zapatero`,
  `${SCHOOL_ES}  Pasillo`,
  `${SCHOOL_ES}  Tras la pista de tenis`,
  `${SCHOOL_ES}  Economía doméstica`,
  `${SCHOOL_ES}  Azotea`,
  `${SCHOOL_ES}  Biblioteca`,
  `${SCHOOL_ES}  Clase`,
  `${KABUKI_ES}  1-chome 1`,
  `${KABUKI_ES}  1-chome 2`,
  `${KABUKI_ES}  1-chome 4`,
  `${KABUKI_ES}  2-chome 2`,
  `${KABUKI_ES}  2-chome 3`,
  `${KABUKI_ES}  3-chome 2`,
  `${KABUKI_ES}  3-chome 3`,
  `${KABUKI_ES}  4-chome 3`,
  `${KABUKI_ES}  5-chome 1`,
  `${KABUKI_ES}  5-chome 3`,
  `${KABUKI_ES}  5-chome 4`,
  `${KABUKI_ES}  6-chome 2`,
  `${KABUKI_ES}  6-chome 3`,
  `${KABUKI_ES}  Acera junto al paso elevado`,
  `${KABUKI_ES}  Café Renoir`,
  `${HOSPITAL_ES}  Entrada`,
  `${HOSPITAL_ES}  Vestíbulo`,
  `${HOSPITAL_ES}  Pasillo`,
  `${HOSPITAL_ES}  Servicios`,
  `${HOSPITAL_ES}  Azotea`,
  `${HOSPITAL_ES}  UCI`,
  `${HOSPITAL_ES}  UCI`,
  `${NERV_ES}  Puertas de Geo-Front`,
  `${NERV_ES}  Pasaje A-1`,
  `${NERV_ES}  Pasaje B-1`,
  `${NERV_ES}  Pasaje B-2`,
  `${NERV_ES}  Sección D-5`,
  `${NERV_ES}  Elevador E-1 (bajada)`,
  `${NERV_ES}  Elevador E-1 (subida)`,
  `${NERV_ES}  Pasaje C-1 (ida)`,
  `${NERV_ES}  Pasaje C-1 (vuelta)`,
  `${NERV_ES}  Ascensor L-1`,
  `${NERV_ES}  Pasaje C-2 (ida)`,
  `${NERV_ES}  Pasaje C-2 (vuelta)`,
  `${NERV_ES}  Huerto de sandías de Kaji`,
  `${NERV_ES}  Ascensor V-1`,
  `${NERV_ES}  Ascensor L-2`,
  `${NERV_ES}  Vestuario hombres`,
  `${NERV_ES}  Máquina expendedora`,
  `${NERV_ES}  Ascensor L-3`,
  `${NERV_ES}  Sala de operaciones`,
  `${NERV_ES}  Pasaje G-4 (ida)`,
  `${NERV_ES}  Pasaje G-4 (vuelta)`,
  `${NERV_ES}  Laboratorio de la Dra. Akagi`,
  `${NERV_ES}  Ascensor L-4`,
  `${NERV_ES}  Cabina Unidad 00`,
  `${NERV_ES}  Cabina Unidad 01`,
  `${NERV_ES}  Cabina Unidad 02`,
  `${NERV_ES}  Sala de espera`,
  'Mapa sobre la mesa',
  'Descanso',
];

/** The port's place names by language, where it has them: any other language shows the English ones. */
const SCHOOL_PT = 'Colégio Municipal 1';
const KABUKI_PT = 'Shin-Kabukicho';
const HOSPITAL_PT = 'Hospital das SSDF';
const NERV_PT = 'QG da NERV';
export const SAVE_PLACES_PT = [
  `${SCHOOL_PT}  Armários de sapato`,
  `${SCHOOL_PT}  Corredor`,
  `${SCHOOL_PT}  Atrás da quadra de tênis`,
  `${SCHOOL_PT}  Economia doméstica`,
  `${SCHOOL_PT}  Terraço`,
  `${SCHOOL_PT}  Biblioteca`,
  `${SCHOOL_PT}  Sala de aula`,
  `${KABUKI_PT}  1-chome 1`,
  `${KABUKI_PT}  1-chome 2`,
  `${KABUKI_PT}  1-chome 4`,
  `${KABUKI_PT}  2-chome 2`,
  `${KABUKI_PT}  2-chome 3`,
  `${KABUKI_PT}  3-chome 2`,
  `${KABUKI_PT}  3-chome 3`,
  `${KABUKI_PT}  4-chome 3`,
  `${KABUKI_PT}  5-chome 1`,
  `${KABUKI_PT}  5-chome 3`,
  `${KABUKI_PT}  5-chome 4`,
  `${KABUKI_PT}  6-chome 2`,
  `${KABUKI_PT}  6-chome 3`,
  `${KABUKI_PT}  Calçada junto ao viaduto`,
  `${KABUKI_PT}  Café Renoir`,
  `${HOSPITAL_PT}  Entrada`,
  `${HOSPITAL_PT}  Saguão`,
  `${HOSPITAL_PT}  Corredor`,
  `${HOSPITAL_PT}  Banheiro`,
  `${HOSPITAL_PT}  Terraço`,
  `${HOSPITAL_PT}  UTI`,
  `${HOSPITAL_PT}  UTI`,
  `${NERV_PT}  Portão do GeoFront`,
  `${NERV_PT}  Passagem A-1`,
  `${NERV_PT}  Passagem B-1`,
  `${NERV_PT}  Passagem B-2`,
  `${NERV_PT}  Setor D-5`,
  `${NERV_PT}  Escada rolante E-1 (descida)`,
  `${NERV_PT}  Escada rolante E-1 (subida)`,
  `${NERV_PT}  Passagem C-1 (ida)`,
  `${NERV_PT}  Passagem C-1 (volta)`,
  `${NERV_PT}  Saguão do elevador L-1`,
  `${NERV_PT}  Passagem C-2 (ida)`,
  `${NERV_PT}  Passagem C-2 (volta)`,
  `${NERV_PT}  Horta de melancias do Kaji`,
  `${NERV_PT}  Elevador V-1`,
  `${NERV_PT}  Saguão do elevador L-2`,
  `${NERV_PT}  Vestiário masculino`,
  `${NERV_PT}  Canto das máquinas`,
  `${NERV_PT}  Saguão do elevador L-3`,
  `${NERV_PT}  Central de comando`,
  `${NERV_PT}  Passagem G-4 (ida)`,
  `${NERV_PT}  Passagem G-4 (volta)`,
  `${NERV_PT}  Laboratório da Dra. Akagi`,
  `${NERV_PT}  Saguão do elevador L-4`,
  `${NERV_PT}  Hangar da Unidade 00`,
  `${NERV_PT}  Hangar da Unidade 01`,
  `${NERV_PT}  Hangar da Unidade 02`,
  `${NERV_PT}  Sala de espera`,
  'Mapa sobre a mesa',
  'Intervalo',
];

export const SAVE_PLACES_IN = { ru: SAVE_PLACES_RU, es: SAVE_PLACES_ES, pt: SAVE_PLACES_PT };

/** The pictures' lettering, as lettering.js draws it over them. */
const PICTURE = {
  en: {
    lines: {
      bg02m01: 'Choose a button and click it',
      bg02m02: 'Choose the setting to change and click it',
      bg02m03: 'Once more in slow motion',
      msg0001: 'Turn the mouse wheel to zoom the picture in and out',
    },
    back: 'BACK',
  },
  ru: {
    lines: {
      bg02m01: 'Выберите кнопку и щёлкните по ней',
      bg02m02: 'Выберите настройку и щёлкните по ней',
      bg02m03: 'Ещё раз, замедленно',
      msg0001: 'Колесо мыши приближает и отдаляет картинку',
    },
    back: 'НАЗАД',
    savePlate: 'СОХРАНЕНИЯ',
    albumPlate: 'АЛЬБОМ',
    edition: ['СТАЛЬНАЯ ПОДРУЖКА', 'ОСОБОЕ ИЗДАНИЕ'],
    ret: 'ВОЗВРАТ',
    date: 'ДАТА РЕАЛЬНОГО МИРА',
    // the SAVE, LOAD and VOID levers' caps, as short as the pause panel's keys
    levers: ['СОХР.', 'ЗАГР.', 'УДАЛ.'],
    // the exploration menu's buttons, in cmnd1's order (look, move, talk, think), as the hint (main.js) names them
    verbs: ['смотреть', 'идти', 'говорить', 'думать'],
    // and the SYSTEM panel beside them
    system: { system: 'СИСТЕМА', disk: 'ДИСК', memory: 'ПАМЯТЬ', reset: 'СБРОС' },
  },
  // as Russian, but for the small edition plates: they keep the game's English name (no `edition` here)
  es: {
    lines: {
      bg02m01: 'Elige un botón y haz clic en él',
      bg02m02: 'Elige el ajuste que quieras cambiar y haz clic en él',
      bg02m03: 'Otra vez, a cámara lenta',
      msg0001: 'Gira la rueda del ratón para acercar y alejar la imagen',
    },
    back: 'ATRÁS',
    savePlate: 'PARTIDAS',
    albumPlate: 'ÁLBUM',
    ret: 'VOLVER',
    date: 'FECHA DEL MUNDO REAL',
    levers: ['GUARD.', 'CARGAR', 'BORRAR'],
    verbs: ['mirar', 'ir', 'hablar', 'pensar'],
    system: { system: 'SISTEMA', disk: 'DISCO', memory: 'MEMORIA', reset: 'REINICIO' },
  },
  pt: {
    lines: {
      bg02m01: 'Escolha um botão e clique nele',
      bg02m02: 'Escolha a opção que quer mudar e clique nela',
      bg02m03: 'Mais uma vez, em câmera lenta',
      msg0001: 'Gire a rodinha do mouse para aproximar e afastar a imagem',
    },
    back: 'VOLTAR',
    savePlate: 'JOGOS',
    albumPlate: 'ÁLBUM',
    ret: 'VOLTAR',
    date: 'DATA DO MUNDO REAL',
    levers: ['SALVAR', 'CARREG.', 'APAGAR'],
    verbs: ['olhar', 'ir', 'falar', 'pensar'],
    system: { system: 'SISTEMA', disk: 'DISCO', memory: 'MEMÓRIA', reset: 'REINÍCIO' },
  },
};

export function pictureWords(lang) {
  return PICTURE[lang] || PICTURE.en;
}

/**
 * The album's hint for a finger, in place of msg0001's mouse wheel (the port's). Lettered as msg0001 is, in
 * Japanese too, since the original's picture names the wheel.
 */
const FINGER_HINT = {
  en: 'Pinch to zoom the picture in and out, drag to move it',
  ru: 'Два пальца приближают и отдаляют картинку, один двигает её',
  es: 'Pellizca para acercar y alejar la imagen, arrastra para moverla',
  pt: 'Belisque para aproximar e afastar a imagem, arraste para movê-la',
  ja: '2本の指で画像を拡大・縮小、1本の指で移動できます',
};

export function fingerHintWords(lang) {
  return FINGER_HINT[lang] || FINGER_HINT.en;
}

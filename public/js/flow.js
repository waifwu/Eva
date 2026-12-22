/**
 * The story's choices, for the flowchart of the pause panel (the port's own; the original has none).
 *
 * The story runs from one script to the next up to the climax, which branches to the endings. On the way the
 * choice window comes up a few times: a script lists the items (%select.set) and waits (%select.wait). Each
 * choice here is a run of those waits in one script, counted from the script's first wait; what the items are
 * and where they lead is read from the scripts themselves.
 *
 * What was picked in the game being played is kept with the script's variables, under ROUTE: saves of every
 * kind carry it, and a new game clears it, as they do the story's own variables.
 */

export const ROUTE = 'route.';

export const stemOf = (s) => String(s || '').trim().replace(/\.[^.]+$/, '').toLowerCase();

/** The name a wait is known by: the script and the wait's own place in it. */
export const choiceKey = (stem, index) => `${stemOf(stem)}.${index}`;

// The places of the Hakone date, as the plan's items and the variables that keep it name them.
const PLACES = [
  { en: /komagatake/i, jp: /駒ヶ岳/ },
  { en: /pirate/i, jp: /海賊船/ },
  { en: /yumoto/i, jp: /湯本/ },
];
// The variables the date plan sets, stop by stop: each to its place's number, 1 to 3 in the order of PLACES
// (the planning script gives the places those numbers itself, as do the scripts that read the plan).
const PLAN_VARS = ['デートの行き先始め', 'デートの行き先途中', 'デートの行き先最後'];
// Set with a plan the player did not make (givenPlan): such a plan is no pick of theirs.
export const PLAN_GIVEN = 'port.planGiven';

/**
 * The plan of a game entered past the planning (a chapter opened from the list), as variables: the three places
 * in the order the planning lists them. Without one the date and what looks back on it find no place to go to.
 */
export const givenPlan = () => ({ ...Object.fromEntries(PLAN_VARS.map((name, stop) => [name, stop + 1])), [PLAN_GIVEN]: 1 });

export const FLOW_CHOICES = [
  {
    id: 'quiz', script: 'ava023', waits: [0, 0],
    title: { en: "Asuka's Quiz: Her Future Groom", ru: 'Викторина Аски: будущий жених', es: 'El concurso de Asuka: su futuro novio', pt: 'Quiz da Asuka: o futuro marido', ja: 'アスカの花婿クイズ' },
  },
  {
    // first stop of three, then the second of the two left; the last is what remains
    id: 'date', script: 'ava025b', waits: [0, 9], plan: true,
    title: { en: 'Planning the Hakone Date', ru: 'План свидания в Хаконэ', es: 'El plan de la cita en Hakone', pt: 'O plano do encontro em Hakone', ja: '箱根デートの作戦' },
  },
  {
    // sets マナへの思いやり to 1 or 2: the date and the photograph before the climax follow it
    id: 'mana', script: 'ava025b', waits: [10, 10], vars: { name: 'マナへの思いやり', values: ['1', '2'] },
    title: { en: 'A Date at a Time Like This?', ru: 'Свидание в такое время?', es: '¿Una cita en un momento así?', pt: 'Um encontro numa hora dessas?', ja: 'こんな時にデート？' },
  },
  {
    id: 'corridor', script: 'game11c', waits: [0, 0],
    title: { en: 'Where to Go for Now', ru: 'Куда пойти?', es: 'Adónde ir por ahora', pt: 'Para onde ir por enquanto', ja: 'ひとまずどこへ' },
  },
  {
    id: 'final', script: 'ava039b', waits: [0, 0], endings: true,
    title: { en: 'What Should I Do Now?', ru: 'Что же мне теперь делать?', es: '¿Qué debería hacer ahora?', pt: 'O que eu faço agora?', ja: '僕はこれからどうすれば' },
  },
];

/** The %select.wait lines of a script's own part, each with the items listed for it. */
function waitsOf(script) {
  const out = [];
  let items = [];
  const own = script.ownLength ?? script.instructions.length;
  for (let i = 0; i < own; i++) {
    const x = script.instructions[i];
    if (x.op !== 'cmd') continue;
    const cmd = String(x.cmd || '').trim();
    if (cmd === '%select.clear') items = [];
    else if (cmd === '%select.set') {
      const a = x.args || [];
      const target = String(a[0] || '').trim();
      items.push({ target, en: String(a[1] || a[0] || '').replace(/　/g, ' ').trim(), jp: target });
    } else if (cmd === '%select.wait') {
      out.push({ index: i, items });
      items = [];
    }
  }
  return out;
}

const placeOf = (text, kind) => PLACES.findIndex((p) => p[kind].test(String(text || '')));

/**
 * The choices, built from the scripts: `scripts` maps a script's stem to the script as the VM has it, and
 * `resolve(script, label)` finds a label the way the VM does.
 */
export function buildChoices(scripts, resolve) {
  const out = [];
  for (const def of FLOW_CHOICES) {
    const sc = scripts.get(def.script);
    if (!sc) continue;
    const all = waitsOf(sc);
    const waits = all.slice(def.waits[0], def.waits[1] + 1).map((w) => ({
      key: choiceKey(def.script, w.index),
      items: w.items.map((it) => ({ ...it })),
    }));
    if (!waits.length) continue;
    const block = { id: def.id, script: def.script, title: def.title, vars: def.vars || null, waits };
    if (def.plan) {
      // the first wait is the first stop; after it every wait offers the two places left, then the one
      block.places = waits[0].items.map((it) => ({ en: it.en, jp: it.jp.replace(/^初めは/, '') }));
      for (const w of waits) {
        w.stop = w.items.length === 3 ? 0 : w.items.length === 2 ? 1 : 2;
        for (const it of w.items) it.place = placeOf(it.en, 'en');
      }
    }
    if (def.endings) {
      // each item leads to the first script its part loads
      for (const it of waits[0].items) {
        const at = resolve(sc, it.target);
        it.ending = null;
        for (let i = Math.max(0, at); at >= 0 && i < sc.instructions.length; i++) {
          const x = sc.instructions[i];
          if (x.op === 'load') { it.ending = stemOf(x.target); break; }
        }
      }
    }
    out.push(block);
  }
  return out;
}

/** What the game being played has picked: wait key -> item number, from the variables. */
export function routeOf(vars, blocks) {
  const route = {};
  for (const [k, v] of Object.entries(vars || {})) {
    if (k.startsWith(ROUTE)) route[k.slice(ROUTE.length)] = Number(v);
  }
  // a game saved before the port kept its picks: the story's own variables still tell some of them
  for (const b of blocks || []) {
    if (b.vars) {
      const i = b.vars.values.indexOf(String(vars?.[b.vars.name] ?? ''));
      if (i >= 0 && !(b.waits[0].key in route)) route[b.waits[0].key] = i;
    }
  }
  return route;
}

/**
 * The date plan as stops and places: plan[stop] is the place picked for that stop, or -1. From the picks,
 * or, for a game saved before the port kept them, from the variables the plan sets.
 */
export function planOf(block, route, vars) {
  const plan = [-1, -1, -1];
  for (const w of block.waits) {
    const i = route[w.key];
    if (Number.isInteger(i) && w.items[i]) plan[w.stop] = w.items[i].place;
  }
  PLAN_VARS.forEach((name, stop) => {
    if (plan[stop] >= 0 || !vars || vars[name] === undefined) return;
    const n = Number(vars[name]);
    plan[stop] = Number.isInteger(n) ? (n >= 1 && n <= PLACES.length ? n - 1 : -1) : placeOf(vars[name], 'jp');
  });
  return plan;
}

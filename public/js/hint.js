/**
 * The pause panel's hint: the way on from where the game is.
 *
 * An exploration (the look / talk / think / move menu) goes on to the story once some place has been
 * reached or something done. Which, the script itself says: it is run ahead here on a copy of the game's
 * variables, every button of each menu tried (and every item of a list a button opens), the fewest picks
 * first, until the script hands over to the next one. Lines, faces, sounds, films and timers are passed over;
 * nothing is shown or played, and the game itself is not touched.
 *
 * A story's own choice window (Asuka's quiz, the date plan, the climax) is where this stops: any answer goes
 * on, and the flowchart shows what each one changes.
 */
import { evalExpr, findLabel } from './vm.js';

const VERBS = ['look', 'talk', 'move'];
const LIST_MAX = 12;          // the choice window holds twelve items, as the VM's menus do
const MAX_STATES = 60000;     // menus reached before the search gives up
const MAX_OPS = 400000;       // script lines run for one pick: a story scene is a few thousand

/**
 * From the game's state, the fewest picks to the next script or to a story's choice window.
 *
 * `start`: { pc, vars, arrays, callStack, cmnd, selects, cmndMode, location } — `pc` the line to run next,
 * `cmnd` / `selects` the menu's lists and the choice window's items as far as they are built.
 * `story(script)` tells whether a %select of that script is one of the story's choices.
 *
 * Returns { steps: [{ verb, labelEn, labelJp, list, at, to }], end: 'load' | 'choice', target }, or null
 * when no way on was found (nothing in the game should give that).
 */
export function wayOn(script, start, { story = () => false } = {}) {
  const base = start.vars || {};
  const arrays = start.arrays || {};
  const isStory = story(script);

  const first = {
    pc: start.pc,
    delta: {},
    stack: (start.callStack || []).slice(),
    cmnd: copyCmnd(start.cmnd),
    selects: (start.selects || []).slice(),
    mode: start.cmndMode === 2 ? 2 : 1,
    location: start.location || '',
  };

  const seen = new Set();
  let queue = [{ state: first, back: null, step: null }];
  let states = 0;
  while (queue.length) {
    const next = [];
    for (const node of queue) {
      const stop = run(node.state);
      if (!stop) continue;
      if (stop.end) {
        if (node.step) node.step.to = stop.state.location;
        return { steps: path(node), end: stop.end, target: stop.target || '' };
      }
      // the place a pick led to is the place of the menu it led to
      if (node.step) node.step.to = stop.state.location;
      const key = keyOf(stop.state, base);
      if (seen.has(key)) continue;
      seen.add(key);
      if (++states > MAX_STATES) return null;
      for (const pick of picks(stop.state)) next.push({ state: pick.state, back: node, step: pick.step });
    }
    queue = next;
  }
  return null;

  // ---- one pick's run: the script up to the next menu, the next script, or a story's choice window
  function run(st) {
    const s = { ...st, delta: { ...st.delta }, stack: st.stack.slice(), cmnd: copyCmnd(st.cmnd), selects: st.selects.slice() };
    const vars = Object.assign(Object.create(base), s.delta);
    const set = (name, v) => { vars[name] = v; s.delta[name] = v; };
    // an array's elements set on the way are kept with the variables, under `name[i]` (no variable's name
    // can hold a bracket), and read through a copy of the arrays they change
    let arrs = arrays;
    const setElem = (name, i, v) => {
      if (arrs === arrays) arrs = { ...arrays };
      arrs[name] = { ...(arrs[name] || {}), [i]: v };
      s.delta[`${name}[${i}]`] = v;
    };
    for (const k of Object.keys(s.delta)) {
      const m = /^(.+)\[(-?\d+)\]$/.exec(k);
      if (m) setElem(m[1], Number(m[2]), s.delta[k]);
    }
    const ins = script.instructions;
    for (let ops = 0; ops < MAX_OPS; ops++) {
      if (s.pc < 0 || s.pc >= ins.length) return null;    // off the end: back to the title
      const x = ins[s.pc++];
      switch (x.op) {
        case 'savepoint': s.location = x.location || s.location; break;
        case 'assign': set(x.name, evalExpr(x.valueExpr, vars, arrs)); break;
        case 'assign_arr': setElem(x.name, Math.trunc(evalExpr(x.indexExpr, vars, arrs)), evalExpr(x.valueExpr, vars, arrs)); break;
        case 'if': if (!evalExpr(x.expr, vars, arrs)) s.pc = x.endIdx; break;
        case 'loop': if (evalExpr(x.expr, vars, arrs)) s.pc = x.startIdx; break;
        case 'goto': { const i = findLabel(script, x.target); if (i >= 0) s.pc = i; break; }
        case 'call': { const i = findLabel(script, x.target); if (i >= 0) { s.stack.push(s.pc); s.pc = i; } break; }
        case 'on.call': {
          const t = x.targets[Math.trunc(evalExpr(x.expr, vars, arrs)) - 1];
          const i = t ? findLabel(script, t) : -1;
          if (i >= 0) { s.stack.push(s.pc); s.pc = i; }
          break;
        }
        case 'return': if (s.stack.length) s.pc = s.stack.pop(); break;
        case 'load': return { end: 'load', target: String(x.target || '').replace(/\.[^.]+$/, '').toLowerCase(), state: s };
        case 'cmd': {
          const c = String(x.cmd || '').trim();
          const a = x.args || [];
          if (c === '%cmnd.new' || c === '%cmnd.new2' || c === '%cmnd.clear') {
            if (c === '%cmnd.new') s.mode = 1;
            else if (c === '%cmnd.new2') s.mode = 2;
            s.cmnd = copyCmnd();
          } else if (c === '%cmnd.wait') {
            if (VERBS.some((v) => s.cmnd[v].length)) { s.pc -= 1; return { state: s }; }
          } else if (c.startsWith('%cmnd.')) {
            const m = /^%cmnd\.(look|talk|move|think)/.exec(c);
            if (m && a[0]) {
              const verb = m[1] === 'think' ? 'talk' : m[1];
              s.cmnd[verb].push({
                target: a[0],
                labelEn: String(a[1] || a[0]).replace(/　/g, ' ').trim(),
                labelJp: a[0],
                isCall: c.startsWith(`%cmnd.${m[1]}.call`),   // as the VM's own lists have it
              });
            }
          } else if (c === '%select.clear') {
            s.selects = [];
          } else if (c === '%select.set') {
            const target = String(a[0] || '').trim();
            s.selects.push({ target, labelEn: String(a[1] || a[0] || '').replace(/　/g, ' ').trim(), labelJp: target });
          } else if (c === '%select.wait' && s.selects.length) {
            s.pc -= 1;
            if (isStory) return { end: 'choice', state: s };
            return { state: s };
          }
          break;
        }
        default: break;   // lines, scene names, and what is only seen or heard
      }
    }
    return null;
  }

  // ---- what can be picked at the menu or the choice window `st` stands at
  function picks(st) {
    const at = script.instructions[st.pc];
    const out = [];
    const after = st.pc + 1;
    const go = (entry, call, step, extra) => {
      const i = findLabel(script, entry.target);
      if (i < 0) return;
      const s = { ...st, delta: { ...st.delta, ...extra }, stack: st.stack.slice(), pc: i };
      // a picked answer empties the window's list, as the VM does
      if (extra) s.selects = [];
      if (call) s.stack.push(after);
      out.push({ state: s, step });
    };
    if (at && at.op === 'cmd' && String(at.cmd).trim() === '%select.wait') {
      st.selects.slice(0, LIST_MAX).forEach((it, k) => {
        go(it, false, { verb: 'select', labelEn: it.labelEn, labelJp: it.labelJp, list: true, at: st.location }, { 'select.number': k + 1 });
      });
      return out;
    }
    for (const verb of VERBS) {
      const list = st.cmnd[verb].slice(0, LIST_MAX);
      const shown = verb === 'talk' && st.mode === 2 ? 'think' : verb;
      for (const e of list) {
        // a button with one place behind it goes there at once; with more it opens a list to pick from
        go(e, e.isCall, { verb: shown, labelEn: e.labelEn, labelJp: e.labelJp, list: list.length > 1, at: st.location });
      }
    }
    return out;
  }
}

function copyCmnd(c) {
  return { look: (c?.look || []).slice(), talk: (c?.talk || []).slice(), move: (c?.move || []).slice() };
}

/**
 * A menu and what has changed since the search began: one already reached is not gone through again. A
 * variable set back to what it was is no change.
 */
function keyOf(s, base) {
  const vars = Object.keys(s.delta).filter((k) => s.delta[k] !== (base[k] ?? 0)).sort().map((k) => `${k}=${s.delta[k]}`).join(',');
  const lists = VERBS.map((v) => s.cmnd[v].map((e) => e.target).join('|')).join('/');
  return `${s.pc}#${s.stack.join('.')}#${s.mode}#${vars}#${lists}#${s.selects.map((e) => e.target).join('|')}`;
}

function path(node) {
  const out = [];
  for (let n = node; n && n.step; n = n.back) out.push(n.step);
  return out.reverse();
}

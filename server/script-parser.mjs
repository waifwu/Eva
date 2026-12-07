/**
 * Parser for decrypted 2006 Evangelion: Girlfriend of Steel Special Edition scripts.
 * Produces a flat array of typed instructions with precomputed label maps,
 * `if` block skip targets, and `loop` back-edge targets.
 */

function stripComment(line) {
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    if (!inQuote) {
      if (ch === ';') return line.slice(0, i);
      if (ch === '/' && line[i + 1] === '/') return line.slice(0, i);
    }
  }
  return line;
}

function measureIndent(line) {
  let col = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === ' ') col += 1;
    else if (ch === '\t') col += 4;
    else if (ch === '\u3000') col += 2;
    else break;
  }
  return col;
}

export function normalizeLabel(raw) {
  return raw
    .trim()
    .replace(/^[#＊○☆@]/, '')
    .replace(/[ー－―‐]/g, '-')
    .replace(/\u3000/g, ' ')
    .trim();
}

function splitCsvRespectQuotes(str) {
  const out = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '"') {
      inQuote = !inQuote;
      cur += ch;
    } else if (ch === ',' && !inQuote) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim().length > 0 || str.endsWith(',')) {
    out.push(cur.trim());
  }
  return out;
}

function unquote(s) {
  const t = s.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1);
  }
  return t;
}

export function parseScript(name, text) {
  const rawLines = text.split(/\r?\n/);
  const instructions = [];
  const labels = {};
  const normalizedLabels = {};

  for (let idx = 0; idx < rawLines.length; idx++) {
    const lineNo = idx + 1;
    const raw = rawLines[idx];
    const code = stripComment(raw);
    const trimmed = code.trim();
    if (!trimmed) continue;

    const indent = measureIndent(code);
    const first = trimmed[0];

    // 1. Labels & Savepoint locations: #, ＊, ○, ☆
    if (first === '#' || first === '＊' || first === '○' || first === '☆') {
      const labelName = trimmed.slice(1).trim();
      const targetIdx = instructions.length;
      if (labelName) {
        if (!(labelName in labels)) labels[labelName] = targetIdx;
        const norm = normalizeLabel(labelName);
        if (norm && !(norm in normalizedLabels)) normalizedLabels[norm] = targetIdx;
      }
      if (first === '☆' && labelName) {
        instructions.push({ op: 'savepoint', location: labelName, indent, lineNo });
      } else if (first === '○' && labelName) {
        instructions.push({ op: 'scene_marker', title: labelName, indent, lineNo });
      }
      continue;
    }

    // 2. Dialogue line containing $id (e.g. シンジ「$a11001 テキスト」1  or  「$a11001 ...」1)
    const dlgMatch = trimmed.match(/^(?:([^「\s][^「]*))?「\s*\$([A-Za-z0-9_]+)\s*([^」]*)」?\s*(\d*)/);
    if (dlgMatch) {
      instructions.push({
        op: 'dialogue',
        speaker: (dlgMatch[1] || '').trim(),
        id: dlgMatch[2].toLowerCase(),
        jp: (dlgMatch[3] || '').trim(),
        flag: dlgMatch[4] ? Number.parseInt(dlgMatch[4], 10) : 0,
        indent,
        lineNo,
      });
      continue;
    }
    const bareDlg = trimmed.match(/^\$([A-Za-z0-9_]+)\s*(.*)$/);
    if (bareDlg) {
      instructions.push({
        op: 'dialogue',
        speaker: '',
        id: bareDlg[1].toLowerCase(),
        jp: bareDlg[2].trim(),
        flag: 1,
        indent,
        lineNo,
      });
      continue;
    }

    // 3. Control flow: if, loop, goto, call, return, load, end, OnKeyJump, ResetOnKeyJump, on.call
    if (trimmed.startsWith('if ') || trimmed.startsWith('if(')) {
      instructions.push({
        op: 'if',
        expr: trimmed.slice(2).trim(),
        endIdx: -1,
        indent,
        lineNo,
      });
      continue;
    }
    if (trimmed === 'loop' || trimmed.startsWith('loop ') || trimmed.startsWith('loop(')) {
      instructions.push({
        op: 'loop',
        expr: trimmed.length > 4 ? trimmed.slice(4).trim() : '1',
        startIdx: 0,
        indent,
        lineNo,
      });
      continue;
    }
    const flowMatch = trimmed.match(/^(goto|call|load|OnKeyJump)\s+(.+)$/);
    if (flowMatch) {
      instructions.push({
        op: flowMatch[1],
        target: flowMatch[2].trim(),
        indent,
        lineNo,
      });
      continue;
    }
    if (trimmed === 'return' || trimmed === 'end' || trimmed === 'ResetOnKeyJump') {
      instructions.push({ op: trimmed, indent, lineNo });
      continue;
    }
    if (trimmed.startsWith('on.call ')) {
      const parts = splitCsvRespectQuotes(trimmed.slice(8));
      instructions.push({
        op: 'on.call',
        expr: parts[0],
        targets: parts.slice(1),
        indent,
        lineNo,
      });
      continue;
    }

    // 4. Select statements with quoted args: select / selectCancel / select02 / select02can
    const selMatch = trimmed.match(/^(select|selectCancel|select02|select02can)\s+(.+)$/);
    if (selMatch) {
      const opts = splitCsvRespectQuotes(selMatch[2]).map(unquote);
      instructions.push({
        op: selMatch[1],
        options: opts,
        indent,
        lineNo,
      });
      continue;
    }

    // 5. Variable / array assignment (not starting with % and not containing command space before =)
    // Handles: c1=0, c1=c1+1, heightStaffFont[c1]=40, heightStaffFont[ spriteLoadPAINTCount ] =130, from=下駄箱, y1 = y1 + heightStaffFont[c3]
    const arrAssign = trimmed.match(/^([^\s%=\[]+)\s*\[\s*([^\]]+)\s*\]\s*=\s*(.+)$/);
    if (arrAssign) {
      instructions.push({
        op: 'assign_arr',
        name: arrAssign[1].trim(),
        indexExpr: arrAssign[2].trim(),
        valueExpr: arrAssign[3].trim(),
        indent,
        lineNo,
      });
      continue;
    }
    const varAssign = trimmed.match(/^([^\s%=,.(]+)\s*=\s*(.+)$/);
    if (varAssign && !trimmed.startsWith('%')) {
      instructions.push({
        op: 'assign',
        name: varAssign[1].trim(),
        valueExpr: varAssign[2].trim(),
        indent,
        lineNo,
      });
      continue;
    }

    // 6. General command: `<cmd>` or `<cmd> <args...>`
    const spIdx = trimmed.search(/[\s]/);
    const cmd = spIdx === -1 ? trimmed : trimmed.slice(0, spIdx);
    const argStr = spIdx === -1 ? '' : trimmed.slice(spIdx + 1).trim();
    const args = argStr ? splitCsvRespectQuotes(argStr) : [];

    instructions.push({
      op: 'cmd',
      cmd,
      argStr,
      args,
      indent,
      lineNo,
    });
  }

  // Pass 2: Resolve `if` endIdx and `loop` startIdx from indentation structure
  for (let i = 0; i < instructions.length; i++) {
    const ins = instructions[i];
    if (ins.op === 'if') {
      let j = i + 1;
      while (j < instructions.length && instructions[j].indent > ins.indent) {
        j++;
      }
      ins.endIdx = j;
    } else if (ins.op === 'loop') {
      let j = i - 1;
      while (j >= 0 && instructions[j].indent > ins.indent) {
        j--;
      }
      ins.startIdx = j + 1;
    }
  }

  return {
    name,
    stem: name.replace(/\.[^.]+$/, '').toLowerCase(),
    instructions,
    labels,
    normalizedLabels,
  };
}

// Fastest Top-10 Word Frequency Sprint in Node.
//
// Reads the only file in /input/<id>.in, writes the ten most frequent
// lowercase words to /output/<id>.out as "<word> <count>" lines, count
// descending then word ascending (byte order). With no /input file it
// falls back to stdin/stdout for local testing.
//
// Method: one pass over the input Buffer. Whitespace bytes are all below
// 'a', so a single comparison separates letters from whitespace. Words of
// up to 11 letters are packed base-26 with a leading sentinel digit (so
// leading 'a's survive) into an exact JS number (26^11 < 2^53) and counted
// in a custom open-addressing hash
// table over typed arrays, so no string is allocated per occurrence.
// 12-letter words pack their last 11 letters; the lens code carries the
// first letter, keeping the table exact. Words of 1-3 letters go to a
// direct counter array indexed by the word. Words over 12 letters are
// counted in a Map keyed by the actual word, so hash collisions and long
// shared prefixes are always resolved exactly. The top ten are selected
// by scanning the distinct entries once with a threshold check;
// left-aligned packing makes numeric order match lexicographic order for
// tie-breaking (a lex tie means a prefix word plus trailing 'a's, broken
// by length). The code is deliberately lean: each test runs in a fresh
// Node process, so JIT compile time counts.
'use strict';

const fs = require('fs');

const POW26 = [1, 26, 676, 17576, 456976, 11881376, 308915776,
  8031810176, 208827064576, 5429503678976, 141167095653376,
  3670344486987776];

function decodePacked(key, len) {
  const chars = new Array(len);
  let k = key - POW26[len];
  for (let i = len - 1; i >= 0; i--) {
    const d = k % 26;
    chars[i] = String.fromCharCode(97 + d);
    k = (k - d) / 26;
  }
  return chars.join('');
}

function solve(buf) {
  const n = buf.length;

  // Main table for words of 4..12 letters (1..3 use the direct array).
  // Smaller inputs in this bounty carry the highest distinct counts, so
  // they start with the larger table; it doubles if the load passes 0.7.
  let cap = n < 1150000 ? 131072 : 65536;
  let mask = cap - 1;
  let shift = cap === 131072 ? 15 : 16;
  let keys = new Float64Array(cap);
  let counts = new Int32Array(cap);
  let lens = new Uint8Array(cap);
  let slots = new Int32Array(cap);
  let distinct = 0;

  const direct = new Int32Array(18278); // all 1..3 letter words
  let longMap = null; // words over 12 letters, keyed by the word itself

  function grow() {
    cap *= 2; mask = cap - 1; shift--;
    const oKeys = keys, oCounts = counts, oLens = lens, oSlots = slots;
    keys = new Float64Array(cap);
    counts = new Int32Array(cap);
    lens = new Uint8Array(cap);
    slots = new Int32Array(cap);
    for (let s = 0; s < distinct; s++) {
      const os = oSlots[s];
      const ok = oKeys[os];
      const h = Math.imul(ok | 0, 2654435761);
      let ni = (h >>> shift) & mask;
      while (keys[ni] !== 0) ni = (ni + 1) & mask;
      keys[ni] = ok;
      counts[ni] = oCounts[os];
      lens[ni] = oLens[os];
      slots[s] = ni;
    }
  }

  let i = 0;
  while (i < n) {
    if (buf[i] < 97) { i++; continue; } // whitespace bytes are all below 'a'
    const start = i;
    let key = 1, len = 0;
    while (len < 11 && i < n) {
      const c = buf[i];
      if (c < 97) break;
      key = key * 26 + (c - 97);
      len++; i++;
    }
    if (len === 11 && i < n && buf[i] >= 97) {
      if (i + 1 >= n || buf[i + 1] < 97) {
        // Exactly 12 letters: key packs the last 11, lens code carries
        // the first letter (12 + digit), so the table stays exact.
        const first = buf[start] - 97;
        key = POW26[11] + ((key - POW26[11] - first * POW26[10]) * 26 + (buf[i] - 97));
        len = 12 + first;
        i++;
      } else {
        // Over 12 letters: count by the actual word.
        while (i < n && buf[i] >= 97) i++;
        if (longMap === null) longMap = new Map();
        const w = buf.toString('latin1', start, i);
        longMap.set(w, (longMap.get(w) || 0) + 1);
        continue;
      }
    }
    if (len <= 3) {
      let idx;
      if (len === 1) idx = key - 26;
      else if (len === 2) idx = key - 650;
      else idx = key - 16874;
      direct[idx]++;
      continue;
    }
    const h = Math.imul(key | 0, 2654435761);
    let idx = (h >>> shift) & mask;
    while (true) {
      const k = keys[idx];
      if (k === key && lens[idx] === len) { counts[idx]++; break; }
      if (k === 0) {
        keys[idx] = key;
        counts[idx] = 1;
        lens[idx] = len;
        slots[distinct++] = idx;
        if (distinct > cap * 0.7) grow();
        break;
      }
      idx = (idx + 1) & mask;
    }
  }

  // Select the top ten. lex is the left-aligned packed form of the first
  // 11 letters, so numeric comparison is lexicographic comparison. Long,
  // 12-letter and direct words also carry their string, used when lex
  // ties (same first 11 letters); other lex ties are prefix words whose
  // extension is all 'a's, broken by length in better().
  const top = [];
  function better(c, lex, word, len, e) {
    if (c !== e.c) return c > e.c;
    if (lex !== e.lex) return lex < e.lex;
    if (word !== null && e.word !== null) return word < e.word;
    return len < e.len; // lex tie: prefix word (rest all 'a') comes first
  }
  function consider(c, lex, word, key, len) {
    if (top.length === 10 && !better(c, lex, word, len, top[9])) return;
    let pos = top.length;
    while (pos > 0 && better(c, lex, word, len, top[pos - 1])) pos--;
    top.splice(pos, 0, { c, lex, word, key, len });
    if (top.length > 10) top.length = 10;
  }

  for (let s = 0; s < distinct; s++) {
    const idx = slots[s];
    const c = counts[idx];
    if (top.length === 10 && c < top[9].c) continue;
    const ln = lens[idx];
    if (ln <= 11) {
      const lex = (keys[idx] - POW26[ln]) * POW26[11 - ln];
      if (top.length === 10 && c === top[9].c && lex > top[9].lex) continue;
      consider(c, lex, null, keys[idx], ln);
    } else {
      const first = ln - 12;
      const lex = first * POW26[10] + Math.floor((keys[idx] - POW26[11]) / 26);
      if (top.length === 10 && c === top[9].c && lex > top[9].lex) continue;
      const word = String.fromCharCode(97 + first) + decodePacked(keys[idx], 11);
      consider(c, lex, word, keys[idx], 12);
    }
  }
  for (let idx = 0; idx < 18278; idx++) {
    const c = direct[idx];
    if (c === 0) continue;
    if (top.length === 10 && c < top[9].c) continue;
    let word, lex;
    if (idx < 26) {
      word = String.fromCharCode(97 + idx);
      lex = idx * POW26[10];
    } else if (idx < 702) {
      const t = idx - 26, a = (t / 26) | 0, b = t % 26;
      word = String.fromCharCode(97 + a, 97 + b);
      lex = (a * 26 + b) * POW26[9];
    } else {
      const t = idx - 702, a = (t / 676) | 0, r = t % 676, b = (r / 26) | 0, d = r % 26;
      word = String.fromCharCode(97 + a, 97 + b, 97 + d);
      lex = (a * 676 + b * 26 + d) * POW26[8];
    }
    consider(c, lex, word, 0, word.length);
  }
  if (longMap !== null) {
    for (const [w, c] of longMap) {
      if (top.length === 10 && c < top[9].c) continue;
      let k1 = 0;
      for (let j = 0; j < 11; j++) k1 = k1 * 26 + (w.charCodeAt(j) - 97);
      if (top.length === 10 && c === top[9].c && k1 > top[9].lex) continue;
      consider(c, k1, w, 0, w.length);
    }
  }

  let out = '';
  for (const e of top) {
    out += (e.word !== null ? e.word : decodePacked(e.key, e.len)) + ' ' + e.c + '\n';
  }
  return out;
}

let inputName = null;
try {
  const names = fs.readdirSync('/input');
  for (const name of names) {
    if (name.endsWith('.in')) { inputName = name; break; }
  }
} catch (err) {
  inputName = null;
}

if (inputName !== null) {
  const buf = fs.readFileSync('/input/' + inputName);
  const out = solve(buf);
  fs.writeFileSync('/output/' + inputName.slice(0, -3) + '.out', out);
} else {
  const buf = fs.readFileSync(0);
  process.stdout.write(solve(buf));
}

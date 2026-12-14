// Fastest Top-10 Word Frequency Sprint in Node.
//
// Reads the only file in /input/<id>.in, writes the ten most frequent
// lowercase words to /output/<id>.out as "<word> <count>" lines, count
// descending then word ascending (byte order). With no /input file it
// falls back to stdin/stdout for local testing.
//
// Method: one pass over the input Buffer. Whitespace bytes are all below
// 'a', so a single comparison separates letters from whitespace. Words of
// up to 10 letters are packed base-32 (5 bits per letter, digits 1..26)
// into an exact JS number and counted in a custom open-addressing hash
// table over typed arrays, so no string is allocated per occurrence.
// Words of 1-3 letters go to a direct counter array indexed by the word.
// Words over 10 letters are counted in a Map keyed by the actual word, so
// hash collisions and long shared prefixes are always resolved exactly.
// The top ten are selected by scanning the distinct entries once with a
// threshold check; left-aligned packing makes numeric order match
// lexicographic order for tie-breaking. The code is deliberately lean:
// each test runs in a fresh Node process, so JIT compile time counts.
'use strict';

const fs = require('fs');

const POW32 = [1, 32, 1024, 32768, 1048576, 33554432, 1073741824,
  34359738368, 1099511627776, 35184372088832, 1125899906842624];

function decodePacked(key, len) {
  const chars = new Array(len);
  let k = key;
  for (let i = len - 1; i >= 0; i--) {
    const d = k % 32;
    chars[i] = String.fromCharCode(96 + d);
    k = (k - d) / 32;
  }
  return chars.join('');
}

function solve(buf) {
  const n = buf.length;

  // Main table for words of 4..10 letters (1..3 use the direct array).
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
  let longMap = null; // words over 10 letters, keyed by the word itself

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
      const h = Math.imul((ok | 0) ^ ((ok / 4294967296) | 0), 2654435761);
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
    let key = 0, len = 0;
    while (len < 10 && i < n) {
      const c = buf[i];
      if (c < 97) break;
      key = key * 32 + (c - 96);
      len++; i++;
    }
    if (len === 10 && i < n && buf[i] >= 97) {
      // Over 10 letters: count by the actual word.
      while (i < n && buf[i] >= 97) i++;
      if (longMap === null) longMap = new Map();
      const w = buf.toString('latin1', start, i);
      longMap.set(w, (longMap.get(w) || 0) + 1);
      continue;
    }
    if (len <= 3) {
      let idx;
      if (len === 1) idx = key - 1;
      else if (len === 2) idx = 26 + ((key >> 5) - 1) * 26 + ((key & 31) - 1);
      else idx = 702 + (((key >> 10) - 1) * 26 + (((key >> 5) & 31) - 1)) * 26 + ((key & 31) - 1);
      direct[idx]++;
      continue;
    }
    const h = Math.imul((key | 0) ^ ((key / 4294967296) | 0), 2654435761);
    let idx = (h >>> shift) & mask;
    while (true) {
      const k = keys[idx];
      if (k === key) { counts[idx]++; break; }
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
  // 10 letters, so numeric comparison is lexicographic comparison (zero
  // padding puts a prefix word first). Long and direct words also carry
  // their string, used when lex ties (same first 10 letters, or a long
  // word extending a 10-letter word).
  const top = [];
  function better(c, lex, word, e) {
    if (c !== e.c) return c > e.c;
    if (lex !== e.lex) return lex < e.lex;
    if (word !== null && e.word !== null) return word < e.word;
    if (word !== null) return false; // long word extends the other: after it
    if (e.word !== null) return true;
    return false;
  }
  function consider(c, lex, word, key, len) {
    if (top.length === 10 && !better(c, lex, word, top[9])) return;
    let pos = top.length;
    while (pos > 0 && better(c, lex, word, top[pos - 1])) pos--;
    top.splice(pos, 0, { c, lex, word, key, len });
    if (top.length > 10) top.length = 10;
  }

  for (let s = 0; s < distinct; s++) {
    const idx = slots[s];
    const c = counts[idx];
    if (top.length === 10 && c < top[9].c) continue;
    consider(c, keys[idx] * POW32[10 - lens[idx]], null, keys[idx], lens[idx]);
  }
  for (let idx = 0; idx < 18278; idx++) {
    const c = direct[idx];
    if (c === 0) continue;
    if (top.length === 10 && c < top[9].c) continue;
    let word, lex;
    if (idx < 26) {
      word = String.fromCharCode(97 + idx);
      lex = (idx + 1) * POW32[9];
    } else if (idx < 702) {
      const t = idx - 26, a = (t / 26) | 0, b = t % 26;
      word = String.fromCharCode(97 + a, 97 + b);
      lex = ((a + 1) * 32 + (b + 1)) * POW32[8];
    } else {
      const t = idx - 702, a = (t / 676) | 0, r = t % 676, b = (r / 26) | 0, d = r % 26;
      word = String.fromCharCode(97 + a, 97 + b, 97 + d);
      lex = (((a + 1) * 32 + (b + 1)) * 32 + (d + 1)) * POW32[7];
    }
    consider(c, lex, word, 0, word.length);
  }
  if (longMap !== null) {
    for (const [w, c] of longMap) {
      if (top.length === 10 && c < top[9].c) continue;
      let k1 = 0;
      for (let j = 0; j < 10; j++) k1 = k1 * 32 + (w.charCodeAt(j) - 96);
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

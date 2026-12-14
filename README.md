[![make.fun · u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/Hachiko66/wordfreq-blitz/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/Hachiko66/wordfreq-blitz/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

# Fastest Top-10 Word Frequency Sprint in Node

Reads the only file in `/input/<id>.in` (lowercase ASCII words separated
by whitespace) and writes the ten most frequent words to
`/output/<id>.out`, one `<word> <count>` line each, count descending then
word ascending in byte order. With no `/input` file it falls back to
stdin/stdout for local testing.

## Method

One pass over the input `Buffer` in plain Node.js (standard library
only). Whitespace bytes are all below `'a'`, so a single comparison
separates letters from whitespace.

1. **Packed short words** — words of up to 10 letters are packed base-32
   (5 bits per letter, digits 1..26) into an exact JS number while
   scanning, so no string is allocated per occurrence.
2. **Direct counters** — words of 1–3 letters increment a direct counter
   array indexed by the word itself (18,278 entries).
3. **Custom hash table** — words of 4–10 letters are counted in an
   open-addressing hash table over typed arrays (`Float64Array` keys,
   `Int32Array` counts, linear probing, a multiplicative integer mix of
   the packed key). The table starts at 131,072 slots for smaller inputs
   (which carry the highest distinct counts in this bounty) and 65,536
   otherwise, doubling past 0.7 load. Probing compares the full packed
   key, never the hash alone.
4. **Long words** — words over 10 letters are counted in a
   `Map<string, number>` keyed by the actual word, so hash-collision
   pairs and words sharing 2,999-letter prefixes are resolved exactly.
5. **Top-10 selection** — distinct entries are scanned once with a
   threshold check against the current 10th place. Left-aligned packing
   makes numeric order match lexicographic order (zero padding puts a
   prefix word first), which handles count ties exactly, including ties
   at the 10th place.

The code is deliberately lean: each test runs in a fresh Node process,
so JIT compile time is part of the measured CPU.

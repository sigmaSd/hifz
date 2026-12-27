// How alike two words are, letter by letter: to lay two spellings of one text side by side (src/today.ts).

/** Below this similarity two words aren't one (1 - edit distance / longer length). */
const CLOSE = 0.6;

/** 1 for the same word, 0 for nothing in common: 1 - edit distance / the longer one's length. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const longer = Math.max(a.length, b.length);
  // too different in length to reach CLOSE: not worth the distance
  if (Math.abs(a.length - b.length) > longer * (1 - CLOSE)) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let x = 1; x <= a.length; x++) {
    const cur = [x];
    for (let y = 1; y <= b.length; y++)
      cur[y] = Math.min(prev[y] + 1, cur[y - 1] + 1, prev[y - 1] + (a[x - 1] === b[y - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[b.length] / longer;
}

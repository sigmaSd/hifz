// The classical library's lookup table built in a process of its own (it takes minutes, synchronously), for
// the library's setup (src/library-setup.ts): progress as JSON lines on stdout, {done, total}, then {passages,
// books}. Run with the folder as its argument.

import { buildShamelaMeta } from "../src/shamela-meta.ts";

const folder = process.argv[2];
if (!folder) {
  console.error("usage: shamela-meta <folder>");
  process.exit(2);
}
const result = buildShamelaMeta(folder, (done, total) => console.log(JSON.stringify({ done, total })));
console.log(JSON.stringify(result));

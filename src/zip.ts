// The files in a zip archive: the King Fahd Complex's Qalun package, and the Word file inside it (a .docx is a
// zip too). Enough for those, not a general reader: files stored or deflated, no zip64, no encryption.

import { inflateRawSync } from "node:zlib";

/** Each file's bytes, by its path in the archive (folders left out). */
export function unzip(zip: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // the end of the central directory: found from the archive's end (a comment may follow it)
  let end = zip.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip archive");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let k = 0; k < count; k++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("zip: damaged central directory");
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (name.endsWith("/")) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = zip.subarray(start, start + packed);
    const bytes = method === 0 ? data : method === 8 ? new Uint8Array(inflateRawSync(data)) : null;
    if (!bytes) throw new Error(`zip: ${name} is compressed with method ${method}`);
    if (bytes.length !== size) throw new Error(`zip: ${name} is ${bytes.length} bytes, expected ${size}`);
    files.set(name, bytes);
  }
  return files;
}

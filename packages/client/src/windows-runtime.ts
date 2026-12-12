/**
 * What `scripts/build-binaries.ts` needs to build a Windows release as a script and its runtime
 * (A56), here so that a test can hold it. Nothing the CLI runs imports this.
 */
import { inflateRawSync } from "node:zlib";

import { RELEASE_DEFINES } from "./release.ts";

/**
 * The `bun build` argv for a target's script (A56): the same entry and the same defines, bundled
 * for Bun to run from a file, and told that this is what it is (`self.ts`).
 */
export function bundleArgs(name: string, entry: string, outfile: string): string[] {
  const defines = Object.entries({
    ...RELEASE_DEFINES,
    OBRIGADO_RELEASE_TARGET: JSON.stringify(name),
    OBRIGADO_RELEASE_FORM: JSON.stringify("script"),
  }).flatMap(([define, value]) => ["--define", `${define}=${value}`]);
  return ["bun", "build", "--target=bun", ...defines, entry, "--outfile", outfile];
}

/**
 * One file out of a zip archive, by the end of its name.
 *
 * Read here, with no `unzip` to depend on: the release is built on Linux and CI's Windows job
 * builds its own target, and the two have no archive tool in common. Bun's archive is two
 * entries, a folder and `bun.exe`, deflated; anything else is refused.
 */
export function unzipEntry(archive: Uint8Array, suffix: string): Uint8Array {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  // The end-of-central-directory record is the last thing in the file, after a comment at most.
  let end = archive.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("not a zip archive");
  let at = view.getUint32(end + 16, true);
  for (let entry = view.getUint16(end + 10, true); entry > 0; entry -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("zip directory is damaged");
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(archive.subarray(at + 46, at + 46 + nameLength));
    if (name.endsWith(suffix)) {
      const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const bytes = archive.subarray(data, data + packed);
      if (method !== 0 && method !== 8) throw new Error(`${name} is packed in a way not read here`);
      const out = method === 0 ? bytes : new Uint8Array(inflateRawSync(bytes));
      if (out.byteLength !== size) throw new Error(`${name} did not unpack to its size`);
      return out;
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  throw new Error(`no ${suffix} in the archive`);
}

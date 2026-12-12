/**
 * A release's binaries by name: the contract between the build, `SHA256SUMS`, install.sh,
 * install.ps1 and the self-update (A38, A46). A name changed on one side is a 404 on one
 * platform alone, which shows up as a support question rather than a failed build.
 */
import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";

import { join } from "node:path";

import { NOT_ON_NPM, NPM_PLATFORMS } from "../src/npm-packages.ts";
import {
  binaryAsset,
  bundleAsset,
  hasRuntime,
  RELEASE_TARGETS,
  runtimeAsset,
  WINDOWS_RUNTIME,
} from "../src/release.ts";
import { bundleArgs, unzipEntry } from "../src/windows-runtime.ts";

describe("a release's binaries", () => {
  test("are named as the installers and the self-update ask for them", () => {
    expect(Object.keys(RELEASE_TARGETS).map((target) => binaryAsset(target))).toEqual([
      "obrigado-darwin-arm64",
      "obrigado-darwin-x64",
      "obrigado-linux-arm64",
      "obrigado-linux-x64",
      "obrigado-linux-x64-musl",
      "obrigado-windows-x64.exe",
      "obrigado-windows-arm64.exe",
    ]);
  });

  test("are each compiled for the platform they are named for", () => {
    for (const [target, bun] of Object.entries(RELEASE_TARGETS)) {
      expect<string>(bun).toBe(`bun-${target}`);
    }
  });

  test("are each on npm, or refused there by name", () => {
    for (const target of Object.keys(RELEASE_TARGETS)) {
      expect(`${target}: ${target in NPM_PLATFORMS || NOT_ON_NPM.has(target)}`).toBe(
        `${target}: true`,
      );
    }
    expect([...NOT_ON_NPM].every((target) => target.startsWith("windows-"))).toBe(true);
  });
});

/**
 * Windows, as a script and the Bun that runs it (A56). install.ps1 asks for both by these names,
 * and so does the self-update.
 */
describe("a release's Windows script and runtime", () => {
  const windows = Object.keys(RELEASE_TARGETS).filter((target) => target.startsWith("windows-"));

  test("are published for every Windows target, and for no other", () => {
    expect<string[]>(Object.keys(RELEASE_TARGETS).filter((target) => hasRuntime(target))).toEqual(
      windows,
    );
    expect(windows.map((target) => [bundleAsset(target), runtimeAsset(target)])).toEqual([
      ["obrigado-windows-x64.js", "obrigado-runtime-windows-x64.exe"],
      ["obrigado-windows-arm64.js", "obrigado-runtime-windows-arm64.exe"],
    ]);
  });

  test("ship the Bun this repository is built and tested with", async () => {
    const manifest = (await Bun.file(
      join(import.meta.dir, "..", "..", "..", "package.json"),
    ).json()) as { packageManager: string };

    // A Bun upgrade that left this behind would ship a script with a runtime it never ran on.
    expect(`bun@${WINDOWS_RUNTIME.bun}`).toBe(manifest.packageManager);
    for (const { name, sha256 } of Object.values(WINDOWS_RUNTIME.archives)) {
      expect(name).toStartWith("bun-windows-");
      expect(sha256).toMatch(/^[0-9a-f]{64}$/u);
    }
  });

  test("build the script to say that it is one, and which", () => {
    const argv = bundleArgs("windows-x64", "cli.ts", "out.js");

    expect(argv).toContain("--target=bun");
    expect(argv).not.toContain("--compile");
    expect(argv).toContain('OBRIGADO_RELEASE_FORM="script"');
    expect(argv).toContain('OBRIGADO_RELEASE_TARGET="windows-x64"');
    expect(argv).toContain('OBRIGADO_RELEASE_API_ORIGIN="https://obrigado.dev"');
  });
});

/** A zip archive of `entries`, deflated, as Bun's release archives are. */
function zip(entries: Readonly<Record<string, Uint8Array>>): Uint8Array {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const [name, body] of Object.entries(entries)) {
    const packed = body.byteLength === 0 ? body : new Uint8Array(deflateRawSync(body));
    const method = body.byteLength === 0 ? 0 : 8;
    const encoded = new TextEncoder().encode(name);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(8, method, true);
    local.setUint32(18, packed.byteLength, true);
    local.setUint32(22, body.byteLength, true);
    local.setUint16(26, encoded.byteLength, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(10, method, true);
    central.setUint32(20, packed.byteLength, true);
    central.setUint32(24, body.byteLength, true);
    central.setUint16(28, encoded.byteLength, true);
    central.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), encoded, packed);
    directory.push(new Uint8Array(central.buffer), encoded);
    offset += 30 + encoded.byteLength + packed.byteLength;
  }
  const size = directory.reduce((sum, part) => sum + part.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, Object.keys(entries).length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return Buffer.concat([...parts, ...directory, new Uint8Array(end.buffer)]);
}

describe("the runtime's archive", () => {
  const program = new TextEncoder().encode("MZ".repeat(4000));
  const archive = zip({ "bun-windows-x64/": new Uint8Array(), "bun-windows-x64/bun.exe": program });

  test("gives up bun.exe, whole", () => {
    expect(Buffer.from(unzipEntry(archive, "/bun.exe"))).toEqual(Buffer.from(program));
  });

  test("is refused when it has no bun.exe, or is not an archive", () => {
    expect(() => unzipEntry(archive, "/node.exe")).toThrow("no /node.exe in the archive");
    expect(() =>
      unzipEntry(new TextEncoder().encode("<html>Not Found</html>"), "/bun.exe"),
    ).toThrow("not a zip archive");
  });
});

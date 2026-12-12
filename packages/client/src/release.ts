/**
 * What a released binary is compiled with, and nothing a checkout runs with.
 *
 * `scripts/build-binaries.ts` passes these to `bun build --compile` as `--define`s. The server is
 * the one that matters: `obrigado install` saves the origin it resolves, so a release that
 * defaulted to the local stack would register every real install against nothing. A checkout is
 * never built this way and keeps defaulting to the local stack (`config.ts`).
 *
 * `scripts/build-binaries.ts` also compiles in `OBRIGADO_RELEASE_TARGET`, which asset a binary
 * is, per platform rather than here: it is what the self-update downloads (A38).
 */
export const RELEASE_DEFINES = {
  OBRIGADO_RELEASE_API_ORIGIN: JSON.stringify("https://obrigado.dev"),
} as const;

/**
 * The platforms a release is built for, keyed by the name `install.sh` builds from
 * `uname -s`/`uname -m`, each with the `bun build --compile` target that makes it.
 *
 * The key is the contract: rename one and the installer 404s for that platform only, which
 * is the kind of break that shows up as a support question rather than a failed build. The
 * installers derive the same strings, and `test/build-binaries.test.ts` pins them. Here rather
 * than in `scripts/build-binaries.ts` so that a test can hold them.
 */
export const RELEASE_TARGETS = {
  "darwin-arm64": "bun-darwin-arm64",
  "darwin-x64": "bun-darwin-x64",
  "linux-arm64": "bun-linux-arm64",
  "linux-x64": "bun-linux-x64",
  /* Alpine and the distroless images a lot of agents run inside. Bun's glibc build segfaults
     on musl rather than failing to start, so this is a separate artifact and not a fallback. */
  "linux-x64-musl": "bun-linux-x64-musl",
  /* Keyed by what install.ps1 reads from `PROCESSOR_ARCHITECTURE`, and by what install.sh builds
     from `uname` under Git Bash or MSYS2 (A46). Bun's x64 build picks its instructions at run
     time, so there is no baseline variant to choose between. */
  "windows-x64": "bun-windows-x64",
  "windows-arm64": "bun-windows-arm64",
} as const;

/**
 * The file a release publishes for `target`: `obrigado-<target>`, and `obrigado-<target>.exe`
 * for Windows, which runs a program by its extension (A46).
 *
 * The build writes it under this name, `SHA256SUMS` lists it under this name, and install.sh,
 * install.ps1 and the self-update download it by this name, so a Windows install that asked for
 * the bare name would 404 on that platform alone.
 */
export function binaryAsset(target: string): string {
  return target.startsWith("windows-") ? `obrigado-${target}.exe` : `obrigado-${target}`;
}

/**
 * Windows also gets the CLI as a script, and the Bun that runs it (A56).
 *
 * `bun build --compile` writes the code into a copy of Bun, which ends Bun's own Authenticode
 * signature, and Smart App Control will not run a program that is neither signed nor well known
 * to Microsoft: it blocked `obrigado.exe` 283 times on one machine, and the line was blank with
 * no error. Kept apart, the two run there. The runtime is Bun's release, byte for byte, so its
 * signature holds, and the script is a file that program reads.
 *
 * `obrigado-<target>.js` is the script. `obrigado-runtime-<target>.exe` is `bun.exe` out of the
 * archive `WINDOWS_RUNTIME` names. install.ps1 puts both in `obrigado-runtime` beside the
 * launchers it writes, and the self-update replaces each when a release changes it.
 */
export function bundleAsset(target: string): string {
  return `obrigado-${target}.js`;
}

export function runtimeAsset(target: string): string {
  return `obrigado-runtime-${target}.exe`;
}

/** Whether a release carries the script and its runtime for `target`, as well as the binary. */
export function hasRuntime(target: string): target is keyof typeof WINDOWS_RUNTIME.archives {
  return target in WINDOWS_RUNTIME.archives;
}

/**
 * The Bun a Windows release ships, by the archive on Bun's own release and that archive's digest.
 *
 * The version is the one this repository builds and tests with (`packageManager`), which
 * `test/build-binaries.test.ts` holds it to, so the script never meets a Bun it was not tested
 * on. The digests are written here, not read from Bun's release at build time: an archive
 * replaced upstream then fails the build instead of going out under our checksums. To move to a
 * new Bun, change the version and take the two digests from that release's `SHASUMS256.txt`.
 */
export const WINDOWS_RUNTIME = {
  bun: "1.4.2",
  archives: {
    "windows-x64": {
      name: "bun-windows-x64",
      sha256: "ce4c17497b2f29712a99d3d53f028de28cd42e3bacb8589599e7f000e49b6405",
    },
    "windows-arm64": {
      name: "bun-windows-aarch64",
      sha256: "a7a16b876a305fd1029c66dbd27007b4f6112ae896532f675878731a21e50cfd",
    },
  },
} as const;

/** Where the script and its runtime sit, under the folder the launchers are in (install.ps1). */
export const RUNTIME_DIR = "obrigado-runtime";
/** What they are called there. The script's name is how a host's command is known for ours. */
export const RUNTIME_PROGRAM = "bun.exe";
export const RUNTIME_SCRIPT = "obrigado.js";

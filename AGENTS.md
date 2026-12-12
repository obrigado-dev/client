# Working in this repository

`README.md` is the map. `docs/ADDING-A-SURFACE.md` is how a new host gets a status line.
`docs/PUBLISHING.md` is the long form of the release section below.

## The gate

`bun run check` runs lint, format, types and tests; the pre-push hook runs it, and CI runs it
plus `bun run package:vscode`. A change is not done until it passes.

Tests and scripts that spawn the real renderer must strip the CI variables from the child's
environment (`CI_VARIABLES` in `packages/client/src/api.ts`, see `test/chain-order.test.ts`),
because the renderer withholds the sponsored line under any CI system by design. Forgetting
this passes on every laptop and fails on every runner.

## Releasing

### What ships from where

| What | Where it goes | How | State |
|---|---|---|---|
| `@obrigado/surface` | npm | tag `surface-v<version>` → `publish.yml` publishes | 0.4.1: `installedStatuslineArgv`, which names the runtime and the script where Windows has them (A56). 0.4.0: `splitCommand` keeps a Windows path whole, and `installedRendererPaths` (A46) |
| `@obrigado/opencode-plugin` | npm | same (0.1.0 was published by hand; trusted publishing is set up) | 0.4.4: starts the renderer as a script on Bun's runtime where Windows has it installed that way (A56). 0.4.3: draws struck and dimmed runs (A52). 0.4.2: on Windows the renderer starts with its console hidden, and is found where the installers put it when PATH has none (A46). 0.4.1: one module OpenCode 1 and OpenCode 2 both load (A42), reporting the person's last typed message for the attention rule, and drawing a new line only after something happened in the session; a built `dist/tui.js`; pins surface's exact version |
| `obrigado` CLI binaries | GitHub Releases, fetched by `install.sh`, and by `install.ps1` on Windows (A46) | tag `v<version>` → `release.yml` | 0.3.23: on Windows, also a script and Bun's own signed runtime, which Smart App Control runs (A56). 0.3.22: Codex, through the status line provider Codex 0.171.0 added (A55). 0.3.21: `obrigado link` asks about the monthly summary email, and `obrigado link summary [off]` (A54). 0.3.20: strike and dim in every terminal host, and clickable lines in Pi (A52). 0.3.19 released: Antigravity CLI, Antigravity IDE and Kiro (A47); 0.3.17 was the first with Windows builds (A46) |
| `@obrigado/client` and `@obrigado/client-<platform>` | npm: the same binaries, one package per platform, and a launcher that runs the one installed (A44) | the same tag → `release.yml`'s `npm` job, after the GitHub release; the first version by hand (`docs/PUBLISHING.md`) | 0.3.11 by hand; from 0.3.12 by `release.yml` |
| VS Code extension (and Cursor, Antigravity IDE, Kiro) | each GitHub release; installed by `obrigado install --agent vscode\|cursor\|antigravity-ide\|kiro` (A40, A47) | built by `release.yml` with the binaries, stamped with the release version | Marketplace publisher `obrigado` unclaimed; see `docs/PUBLISHING.md` |
| Chrome extension | GitHub ZIP releases, then Chrome Web Store | `browser-extension-v<version>` → `browser-release.yml`; first store submission manual, later updates through WXT and Chrome API v2 with GitHub OIDC | 0.1.0 prepared; store listing and Google/GitHub configuration still needed; see `docs/PUBLISHING.md` |
| JetBrains plugin | each GitHub release; served as a plugin repository at obrigado.dev/jetbrains/updatePlugins.xml (A40); installed by `obrigado install --agent jetbrains` through each IDE's own installer, from a copy checked against the signed checksums (A43) | the same | Marketplace vendor unclaimed; see `docs/PUBLISHING.md` |
| Pi extension | copied into `~/.pi/agent/extensions` by the CLI | ships inside the CLI | n/a |
| Claude Code mod (the desktop app) | the `obrigado` marketplace at this repository's root | tag `claude-code-mod-v<version>`, pushed atomically with the commit whose marketplace names it; see `packages/claude-code-mod/README.md` | 0.1.1 released: a new line only after the session does something, and lines go on after `/clear` and `/resume` |

### A new version of an npm package

1. Bump: `cd packages/<pkg> && bun pm version <version> --no-git-tag-version`. Never plain
   `bun pm version`: it creates a `v*` tag, which is the binaries' namespace.
   Then set that package's `"version"` in `bun.lock` to match, by hand: `bun install` does not,
   and `bun pm pack` pins dependents from the lockfile, not the manifest. `version.test.ts`
   fails the gate until they agree. The platform repository's `bun.lock` carries the same
   entry under `client/packages/<pkg>`; fix it in the pin commit.
2. Commit. Tag that commit `<pkg>-v<version>`. Push the branch, then the tag.
3. `.github/workflows/publish.yml` runs the gate, packs with `bun pm pack` (which rewrites
   `workspace:*` to the exact version and runs `prepack`, the build), and **publishes** the
   version with `npm publish --provenance` through npm trusted publishing. It refuses if the
   tag's version is not the manifest's. There is no approval after it: **pushing the tag is
   the release**, so push one only for a version that should be public.
4. Re-running a tag whose version is already public is a no-op.

### The first version of a new package

By hand, from a laptop, because trusted publishing can only be configured on a package that
already exists:

```sh
cd packages/<pkg>
bun pm pack --destination dist/npm          # prints exactly what will ship
npm publish dist/npm/*.tgz --access public  # the USER runs this: it opens a browser auth step
```

Then the user adds the trusted publisher on npmjs.com: repository `obrigado-dev/client`,
workflow `publish.yml`, and "Allow `npm publish`" checked, which every later version needs.

Things that look like shortcuts and are not:
- `bun publish` cannot complete this account's browser authentication (Bun 1.3.10 polls
  `/-/v1/done`, gets a 404, reports the package as missing and exits 0 without publishing).
- `npm publish` on a folder does not rewrite `workspace:*`; pack with bun first.
- `--provenance`, or `provenance: true` in `publishConfig`, fails outside CI.
- npm's index can lag a published version by minutes; "404 after publish" is usually that.

### Order

Surface before the OpenCode plugin: packing pins the plugin to surface's exact version, so
that version must be public first. The OpenCode plugin before the CLI release that pins it:
the installer writes `OPENCODE_PLUGIN_VERSION` (`packages/client/src/opencode-plugin.ts`, held to
the plugin's manifest by a test) into every `tui.json` and OpenCode 2 `cli.json`, and OpenCode
cannot install a version npm does not have yet (A41, A42). The VS Code extension bundles surface
at build time and never touches the registry. Each package lists what it ships in `files`;
nothing outside that list goes.

### Binaries

A `v<version>` tag runs `release.yml`: the gate, `bun run build:binaries` for every platform,
`bun run build:editors` for the VS Code `.vsix` and the JetBrains zip (A40),
`SHA256SUMS` signed into `SHA256SUMS.sig` with the secret `RELEASE_SIGNING_KEY`, a GitHub release
with all of it, and a download-and-verify of what was published, signature included. The secret
is required: installs that update themselves refuse an unsigned release (A38), so the workflow
does too. The public key is `RELEASE_KEYS` in `packages/client/src/release-signature.ts`; its
header says how one is replaced, and the platform's RUNBOOK what to do if it is lost.

Release binaries are compiled with `packages/client/src/release.ts`'s defines, which point them at
https://obrigado.dev; a checkout keeps defaulting to the local stack.

Windows (A46): the same run builds `obrigado-windows-x64.exe` and `-arm64.exe`, `.exe` included in
the asset's name (`binaryAsset` in `release.ts`). install.ps1, in the platform's
`packages/web/src/install/`, installs them, and so does install.sh under Git Bash; npm leaves them
out (`NOT_ON_NPM` in `npm-packages.ts`). CI's `windows` job runs the Windows-facing tests on Windows
and drives the x64 build the way Claude Code does (`scripts/windows-smoke.ps1`), so a change to how
the CLI spawns, renames or writes a path should be watched there before a tag.

Windows as a script (A56): the same run also builds each Windows target as `obrigado-<target>.js`
and `obrigado-runtime-<target>.exe`, and that pair is what install.ps1 installs. The compiled
`.exe` is Bun with the code written into it, which ends Bun's Authenticode signature, and Smart App
Control blocks a program that has none: the line is blank and nothing says why. The runtime is
`bun.exe` from Bun's own release, byte for byte, so it keeps Bun's signature and runs there. Its
version and its archives' digests are in `packages/client/src/release.ts` (`WINDOWS_RUNTIME`), and
`build-binaries.test.ts` holds the version to `packageManager`: **a Bun upgrade changes all three
together**, the digests from that Bun release's `SHASUMS256.txt`. The self-update replaces the
script, and the runtime with it when a release ships another (`script-update.ts`). A host is given
the two by path (`renderer-command.ts`, `self.ts`); the `obrigado.cmd` on PATH is for a person's
shell. A surface that starts the renderer itself finds the pair through `installedStatuslineArgv`
in `@obrigado/surface`, so **the OpenCode plugin and `@obrigado/surface` need a release of their
own** before OpenCode draws on a Windows install of this form; the VS Code extension and the
JetBrains plugin ship in the CLI's release. CI's `windows` job checks that Windows calls the runtime's signature valid, then drives the
pair as it drives the compiled binary.

Bump `packages/client/package.json` and `CLIENT_VERSION` in `packages/client/src/version.ts`
together first (`version.test.ts` fails if they disagree). `release.yml` refuses a tag that is
not `v` plus that version, and refuses `0.0.0`. The version is how the server knows what an
install is running and how the self-update (A38) decides a release is newer: a release that
reported a lower number than its tag would download itself again every day, and one that reported
a higher number would never take the next release. Installs on a release binary pick up a new tag
within a day of it publishing, so `release.yml` is the release in the fullest sense.

The same run publishes the binaries to npm (A44): its `npm` job downloads what the release
published, checks it against the signed checksums, lays out `@obrigado/client` and its five
platform packages with `scripts/npm-packages.ts`, and publishes them through trusted publishing,
each package's publisher naming `release.yml`. An npm install updates itself in place like any
release binary. See `docs/PUBLISHING.md`, "The CLI on npm".

## The platform pin

This repository is a git submodule of `obrigado-dev/platform`, pinned by commit. After a
commit here: push here first, then in the platform `git add client && git commit -m "Pin the
client at <what changed>"` and push. The other order leaves the platform's CI unable to
resolve the pin.

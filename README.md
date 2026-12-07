# Obrigado client

This repository contains the source for the developer-installed parts of
[Obrigado.dev](https://obrigado.dev):

- the `obrigado` CLI and status-line integrations;
- the shared wire contract and rendering rules;
- the OpenCode plugin;
- the VS Code extension, which Cursor, Antigravity IDE and Kiro run unchanged;
- the JetBrains IDEs plugin.
- the WXT Chrome extension for Claude, ChatGPT, DeepSeek and Replit (coming soon).

This is where that code is developed. The private
[`obrigado-dev/platform`](https://github.com/obrigado-dev/platform) repository holds the
services — auction, settlement, ledger, the website — and depends on this one, pinned to a
commit. Changes here arrive there when that pin moves.

It used to be the other way round: this repository was an export, rewritten wholesale on
every commit to platform, which meant a merged pull request here was reverted by the next
sync. That is gone. A change landed here stays landed, and releases are built from commits
visible in this history.

New coding agents and terminals appear constantly, and adding support for one is the most
self-contained change this repository takes. [Adding a surface](./docs/ADDING-A-SURFACE.md)
covers what counts as a surface, the one row that declares a host, and the per-host behaviour
the compiler will ask you for.

## Install

```sh
curl -fsSL https://obrigado.dev/install.sh | sh    # macOS and Linux: one checksummed binary
irm https://obrigado.dev/install.ps1 | iex         # the same on Windows, in PowerShell
npm install -g @obrigado/client                    # macOS and Linux
```

`obrigado install` then connects it to the coding agents you choose. It asks what advertisers
may target, which is nothing unless you say yes, and shows the signals a render sends with
your answers. [obrigado.dev](https://obrigado.dev) describes what the program does, and each
[release](https://github.com/obrigado-dev/client/releases) lists the builds.

`obrigado uninstall` removes it from every agent it was connected to. Deleting `~/.obrigado`
and the program itself (`~/.local/bin/obrigado`, or `obrigado.exe` on Windows) removes the
rest.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

That is for the Windows builds, `obrigado-windows-x64.exe` and `obrigado-windows-arm64.exe`,
and it is applied for, not yet in place: the releases so far are unsigned, and Windows'
Smart App Control blocks them where it is on. Every release, on every platform, also carries
`SHA256SUMS` and an Ed25519 signature over it, which the installers and the self-update check
([docs/PUBLISHING.md](./docs/PUBLISHING.md)).

Signed builds come only from this repository's release workflow
([`.github/workflows/release.yml`](./.github/workflows/release.yml)), which builds a tagged
commit on GitHub's runners. Nothing built on a maintainer's machine is signed.

- Committers and reviewers: [Amir Abushanab](https://github.com/Amir-Abushanab)
- Approvers: [the organization's owners](https://github.com/orgs/obrigado-dev/people?query=role%3Aowner)

A change from anyone else arrives as a pull request and is reviewed by a committer before it
merges. Each signing request is approved by an approver.

### Privacy

The program talks to obrigado.dev: it fetches the sponsored line it draws and reports what it
drew. With that it sends the package names in your project's lockfile, which agent and
operating system you use, and whether someone is at the keyboard, under a random install ID.
It never sends prompts, source code, file names or the project's name. Advertisers can target
your packages, country, network or recently read packages only if you turn each one on:
`obrigado privacy` shows the four, and all are off by default. The full answer, with the
exact request, is under "What do you collect about me?" at
[obrigado.dev/faq](https://obrigado.dev/faq), and `obrigado install` asks the four questions
itself.

## Development

Requires Bun 1.4 or newer.

```sh
bun install --frozen-lockfile
bun run check
bun run package:vscode
bun run package:browser
```

The JetBrains plugin is Kotlin and builds with its own Gradle wrapper; it needs JDK 21. See
[its README](./packages/jetbrains-plugin/README.md).

The [Chrome extension](./packages/browser-extension/README.md) starts paused and needs no CLI.
Its [design notes](./docs/BROWSER-EXTENSION.md) cover privacy, impression counting and the
limitations of provider DOM adapters. `bun run --cwd packages/browser-extension test:browser`
runs its Chromium fixtures after `bunx playwright install chromium` in that package.

```sh
cd packages/jetbrains-plugin
./gradlew check buildPlugin
```

## Supply chain

Bun refuses to resolve direct or transitive package versions published less than seven days
ago. Known vulnerabilities fail the OSV-Scanner workflow, and the dependency audit also
runs daily so newly published advisories are detected even when the source has not changed.
The scanner downloads the public advisory database and matches `bun.lock` locally; it does
not send the dependency inventory to OSV or npm.

## License

The exported client source is licensed under the
[Apache License 2.0](./LICENSE).

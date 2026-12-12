/**
 * How this CLI was started, for everything that has to start it again.
 *
 * An installer writes the renderer into a host's config, the Codex provider starts the renderer,
 * and a render starts the day's update: each runs this same program a second time, and each used
 * to work out how for itself. There are three answers:
 *
 *   1. A compiled binary (`bun build --compile`): the program is the CLI.
 *   2. A release script (A56): Windows runs Bun's own signed `bun.exe` on `obrigado.js`, because
 *      Smart App Control blocks the compiled binary, which no longer carries Bun's signature.
 *   3. A checkout: the Bun running this, on `cli.ts`.
 */
import { dirname, join } from "node:path";

/** Compiled into a release script by `scripts/build-binaries.ts`; undeclared everywhere else. */
declare const OBRIGADO_RELEASE_FORM: string | undefined;

/** Whether this module was loaded from a `bun build --compile` binary rather than from disk. */
export function isCompiledBinary(path = import.meta.path): boolean {
  return path.includes("$bunfs") || path.includes("~BUN");
}

/**
 * The release script this is, by its path, or null for a compiled binary and for a checkout.
 *
 * `Bun.main` is the file Bun was started on. A release script is one file with nothing beside it
 * to import it, so that file is this one.
 */
export function releaseScript(): string | null {
  return typeof OBRIGADO_RELEASE_FORM === "string" && OBRIGADO_RELEASE_FORM === "script"
    ? Bun.main
    : null;
}

/** A checkout's CLI entry, which sits beside this module. */
export const CHECKOUT_CLI = join(dirname(import.meta.path), "cli.ts");

/** The argv that runs this CLI again, before the command it is asked for. */
export function selfArgv(): string[] {
  if (isCompiledBinary()) return [process.execPath];
  return [process.execPath, releaseScript() ?? CHECKOUT_CLI];
}

/**
 * `obrigado update`: the self-update, on demand or from a render in the background (A38).
 *
 * A developer runs it to update now, whatever the day's check said; a render runs it with
 * `--background`, which prints nothing and always exits 0, because nobody is there to read it.
 * Either way it is the same `runUpdate`, behind the same lock.
 */
import { realpath } from "node:fs/promises";
import { basename, dirname } from "node:path";

import { readConfig } from "../config.ts";
import { RUNTIME_PROGRAM } from "../release.ts";
import { releaseScript } from "../self.ts";
import { releaseTarget, runUpdate, withUpdateLock } from "../self-update.ts";
import type { ScriptRelease } from "../self-update.ts";
import { CLIENT_VERSION } from "../version.ts";
import { refreshEditors } from "./install-editors.ts";

/**
 * What a downloaded binary says it is, for `runUpdate` to check before swapping it in. A script
 * (A56) is asked through the runtime it will run on.
 */
async function reportedVersion(path: string, runtime?: string): Promise<string> {
  const proc = Bun.spawn([...(runtime === undefined ? [] : [runtime]), path, "version"], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
    timeout: 15_000,
    // A background update has no console, and Windows would open one for this (A46).
    windowsHide: true,
  });
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return out;
}

/**
 * The program running a release script (A56), and whether it is this install's to replace: the
 * `bun.exe` in the script's own folder, where install.ps1 puts the two. A script somebody runs
 * with their own Bun updates alone, and leaves that Bun as it found it.
 */
export async function scriptRelease(
  script: string,
  program = process.execPath,
): Promise<ScriptRelease> {
  const [runtime, beside] = await Promise.all(
    [program, script].map((path) => realpath(path).catch(() => path)),
  );
  if (runtime === undefined || beside === undefined) return { runtime: program, owned: false };
  const together = dirname(runtime).toLowerCase() === dirname(beside).toLowerCase();
  return { runtime, owned: together && basename(runtime).toLowerCase() === RUNTIME_PROGRAM };
}

export async function update(argv: readonly string[]): Promise<number> {
  const background = argv.includes("--background");
  const target = releaseTarget();
  if (target === null) {
    if (!background) {
      console.log("This is not a release binary, so it does not update itself.");
      const installer = process.platform === "win32" ? "install.ps1" : "install.sh";
      console.log(
        `A checkout updates with git; https://obrigado.dev/${installer} installs a release.`,
      );
    }
    return background ? 0 : 1;
  }

  const outcome = await withUpdateLock(async () => {
    const script = releaseScript();
    const binary = await realpath(script ?? process.execPath);
    const updated = await runUpdate({
      fetch: (input, init) => fetch(input, init),
      target,
      current: CLIENT_VERSION,
      binary,
      reportedVersion,
      ...(script === null ? {} : { script: await scriptRelease(binary) }),
    });
    // A sideloaded extension does not update itself (A40): the newest release's goes in after the
    // binary, in each editor this install put it in, and is skipped where it is already current.
    await refreshEditors(await readConfig(), background ? () => {} : (line) => console.log(line));
    return updated;
  });
  if (background) return 0;

  if (outcome === null) {
    console.log("Another update is already running.");
    return 0;
  }
  switch (outcome.status) {
    case "current":
      console.log(`Already current: ${outcome.version}.`);
      return 0;
    case "updated":
      console.log(`Updated ${outcome.from} → ${outcome.to}.`);
      return 0;
    case "failed":
      console.error(`Not updated: ${outcome.reason}.`);
      return 1;
  }
}

/** `obrigado version`: the number, alone, which is what the self-update reads back. */
export function version(): Promise<number> {
  console.log(CLIENT_VERSION);
  return Promise.resolve(0);
}

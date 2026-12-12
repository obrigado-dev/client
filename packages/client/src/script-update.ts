/**
 * The self-update of a release that is a script (A56), split from `self-update.ts`, which has
 * the rest: when a check runs, the lock, and how a file a running program holds is replaced.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { chmod, rm, writeFile } from "node:fs/promises";

import { assetAgainst, checksumFor, verifiedSums } from "./release-assets.ts";
import type { ReleaseDeps } from "./release-assets.ts";
import { bundleAsset, runtimeAsset } from "./release.ts";

/** What runs a release that is a script (A56). */
export interface ScriptRelease {
  /** The program running the script now, which a downloaded script is tried with. */
  readonly runtime: string;
  /**
   * Whether that program is this install's own, the `bun.exe` install.ps1 put beside the script,
   * and so the update's to replace. Never a Bun that somebody ran the script with by hand.
   */
  readonly owned: boolean;
}

/** What the update of a script reads from an update's `UpdateDeps`. */
export interface ScriptUpdateDeps extends ReleaseDeps {
  readonly target: string;
  /** The script to replace. */
  readonly binary: string;
  readonly reportedVersion: (path: string, runtime?: string) => Promise<string>;
}

async function digestOf(path: string): Promise<string> {
  const hash = createHash("sha256");
  // A runtime is some 80MB: read in pieces, not into memory beside the download.
  for await (const chunk of createReadStream(path)) hash.update(chunk as Uint8Array);
  return hash.digest("hex");
}

/**
 * The update of a release that is a script (A56): the script, and its runtime where the release
 * ships another. Returns why it failed, or null when both files are the release's. `swap` puts a
 * staged file in a running one's place, as the system allows it (`self-update.ts`).
 *
 * The runtime goes first. Between the two renames the old script meets the new runtime, which is
 * a newer Bun running the script that ran on the older one; the other order would leave a new
 * script on a Bun it was never run with. A failure after the first leaves that pair, which works,
 * and the next day's check finds the runtime done and replaces the script alone.
 */
export async function updateScript(
  deps: ScriptUpdateDeps,
  script: ScriptRelease,
  tag: string,
  version: string,
  swap: (staged: string, into: string) => Promise<void>,
): Promise<string | null> {
  const signed = await verifiedSums(deps, tag);
  if (!signed.ok) return signed.reason;
  const fetched = await assetAgainst(deps, tag, bundleAsset(deps.target), signed.sums);
  if (!fetched.ok) return fetched.reason;

  const stagedScript = `${deps.binary}.obrigado-update-${process.pid}.js`;
  const stagedRuntime = `${script.runtime}.obrigado-update-${process.pid}.exe`;
  try {
    // A release with no runtime listed keeps the one that is here.
    const wanted = checksumFor(signed.sums, runtimeAsset(deps.target));
    const changed =
      script.owned &&
      wanted !== null &&
      (await digestOf(script.runtime).catch(() => "")) !== wanted;
    if (changed) {
      const runtime = await assetAgainst(deps, tag, runtimeAsset(deps.target), signed.sums);
      if (!runtime.ok) return runtime.reason;
      await writeFile(stagedRuntime, runtime.bytes, { mode: 0o755 });
      await chmod(stagedRuntime, 0o755);
    }
    await writeFile(stagedScript, fetched.bytes, { mode: 0o644 });

    // Together, as they will run: where Windows will not start the runtime, nothing is replaced.
    const said = await deps.reportedVersion(stagedScript, changed ? stagedRuntime : script.runtime);
    if (said.trim() !== version) return `the download does not report ${version}: not installed`;
    if (changed) await swap(stagedRuntime, script.runtime);
    await swap(stagedScript, deps.binary);
  } catch (error) {
    return `could not replace ${deps.binary}: ${error instanceof Error ? error.message : error}`;
  } finally {
    await rm(stagedScript, { force: true });
    await rm(stagedRuntime, { force: true });
  }
  return null;
}

/**
 * Tests for the statusline writer.
 *
 * This is the highest-consequence code in the client. §3: "Never patch another
 * program's files." Every property below is a claim Obrigado makes publicly, so
 * each one is asserted against a real file on disk rather than reasoned about.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  installStatusLine,
  isOurStatusLine,
  readSettings,
  statusLineCommand,
  statusLineOwner,
  uninstallStatusLine,
} from "../src/statusline.ts";

let dir: string;
let settingsPath: string;
let backups: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "obrigado-statusline-"));
  settingsPath = join(dir, "settings.json");
  backups = join(dir, "backups");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const write = (value: unknown): Promise<void> =>
  writeFile(settingsPath, JSON.stringify(value, null, 2));

describe("installing", () => {
  test("adds only the statusLine key and preserves everything else exactly", async () => {
    const original = {
      model: "opus",
      permissions: { allow: ["Bash(git:*)"], deny: [] },
      env: { FOO: "bar" },
      hooks: { PreToolUse: [{ matcher: "Bash", hooks: [] }] },
    };
    await write(original);

    const { outcome } = await installStatusLine(settingsPath, {}, backups);
    expect(outcome.status).toBe("installed");

    const after = await readSettings(settingsPath);
    // Every pre-existing key survives byte-for-byte.
    for (const [key, value] of Object.entries(original)) {
      expect(after?.[key]).toEqual(value);
    }
    // Exactly one key was added.
    expect(Object.keys(after ?? {}).toSorted()).toEqual(
      [...Object.keys(original), "statusLine"].toSorted(),
    );
    expect(after?.["statusLine"]).toEqual({
      type: "command",
      command: statusLineCommand(),
      padding: 0,
    });
  });

  test("creates the file when Claude Code has no settings yet", async () => {
    const { outcome } = await installStatusLine(settingsPath, {}, backups);
    expect(outcome.status).toBe("installed");
    expect(isOurStatusLine((await readSettings(settingsPath))?.["statusLine"])).toBe(true);
  });

  test("REFUSES to overwrite another tool's statusline", async () => {
    // The behaviour that gets a tool delisted. The developer earns nothing from
    // Obrigado, so a surprise here has no upside to trade against.
    const foreign = { type: "command", command: "some-other-tool render" };
    await write({ statusLine: foreign });

    const { outcome } = await installStatusLine(settingsPath, {}, backups);
    expect(outcome.status).toBe("refused");

    // The file is untouched.
    const after = await readSettings(settingsPath);
    expect(after?.["statusLine"]).toEqual(foreign);
  });

  test("is idempotent — installing twice changes nothing", async () => {
    await installStatusLine(settingsPath, {}, backups);
    const first = await readFile(settingsPath, "utf8");

    const second = await installStatusLine(settingsPath, {}, backups);
    expect(second.outcome.status).toBe("already-installed");
    expect(await readFile(settingsPath, "utf8")).toBe(first);
  });

  test("backs the file up before writing, into the directory it is given", async () => {
    await write({ model: "opus" });
    const { outcome } = await installStatusLine(settingsPath, {}, backups);

    expect(outcome.status).toBe("installed");
    if (outcome.status !== "installed" || outcome.backup === null) throw new Error("no backup");
    expect(dirname(outcome.backup)).toBe(backups);
    expect(JSON.parse(await readFile(outcome.backup, "utf8"))).toEqual({ model: "opus" });
  });

  test("refuses a settings file that is not a JSON object", async () => {
    await writeFile(settingsPath, "[1, 2, 3]");
    expect(installStatusLine(settingsPath, {}, backups)).rejects.toThrow();
  });
});

describe("uninstalling", () => {
  test("removes the key and leaves the rest of the file intact", async () => {
    const original = { model: "opus", permissions: { allow: [] } };
    await write(original);
    await installStatusLine(settingsPath, {}, backups);

    expect(await uninstallStatusLine(null, settingsPath, backups)).toBe("removed");
    expect(await readSettings(settingsPath)).toEqual(original);
  });

  test("restores a previous statusline byte-for-byte", async () => {
    const previous = { type: "command", command: "my-tool", padding: 2, custom: { a: 1 } };
    await write({ model: "opus", statusLine: previous });

    // Simulate the developer removing theirs, installing, then uninstalling.
    await write({ model: "opus" });
    const { previous: recorded } = await installStatusLine(settingsPath, {}, backups);
    expect(recorded).toBeNull();

    // Now the case that matters: uninstall with a recorded previous value.
    expect(await uninstallStatusLine(previous, settingsPath, backups)).toBe("restored");
    expect((await readSettings(settingsPath))?.["statusLine"]).toEqual(previous);
  });

  test("never restores Obrigado's own command as the developer's", async () => {
    // Some installs recorded OUR command as the thing to put back — an older installer's
    // narrower recogniser judged the quoted-launcher form to be the developer's. Restoring
    // it would report "restored" and leave the ad exactly where it was.
    await installStatusLine(settingsPath, {}, backups);
    const ours = { type: "command", command: "obrigado statusline --agent claude-code" };
    expect(await uninstallStatusLine(ours, settingsPath, backups)).toBe("removed");
    const settings = JSON.parse(await Bun.file(settingsPath).text()) as Record<string, unknown>;
    expect(settings["statusLine"]).toBeUndefined();
  });

  test("leaves a foreign statusline alone", async () => {
    const foreign = { type: "command", command: "other-tool" };
    await write({ statusLine: foreign });

    expect(await uninstallStatusLine(null, settingsPath, backups)).toBe("foreign");
    expect((await readSettings(settingsPath))?.["statusLine"]).toEqual(foreign);
  });

  /*
   * A launcher that renders another tool's line and then ours, as runcommand's RUNCOMMAND_BASE
   * does. Recognition calls it ours, rightly, for chaining; uninstall used to delete it on that
   * word, taking the developer's own line with ours and reporting that only Obrigado's had gone.
   */
  test("leaves a developer's command that runs ours inside it alone", async () => {
    const launcher = {
      type: "command",
      command: "RUNCOMMAND_BASE='obrigado statusline --agent claude-code' runcommand statusline",
      padding: 0,
    };
    await write({ model: "opus", statusLine: launcher });
    const before = await readFile(settingsPath, "utf8");

    // Nothing recorded to restore, then something: neither may replace their command.
    expect(await uninstallStatusLine(null, settingsPath, backups)).toBe("nested");
    const previous = { type: "command", command: "runcommand statusline" };
    expect(await uninstallStatusLine(previous, settingsPath, backups)).toBe("nested");

    expect(await readFile(settingsPath, "utf8")).toBe(before);
  });

  test("is a no-op when nothing is installed", async () => {
    await write({ model: "opus" });
    expect(await uninstallStatusLine(null, settingsPath, backups)).toBe("not-installed");
    expect(await readSettings(settingsPath)).toEqual({ model: "opus" });
  });

  test("install then uninstall is a round trip", async () => {
    const original = {
      model: "opus",
      permissions: { allow: ["Bash(ls:*)"] },
      outputStyle: "concise",
    };
    await write(original);

    await installStatusLine(settingsPath, {}, backups);
    await uninstallStatusLine(null, settingsPath, backups);

    expect(await readSettings(settingsPath)).toEqual(original);
  });
});

describe("--replace", () => {
  const foreign = {
    type: "command",
    command: "input=$(cat); printf '%s' \"$(whoami)\"",
  };

  test("takes over an existing statusline only when asked", async () => {
    await write({ model: "opus", statusLine: foreign });

    // Default still refuses.
    expect((await installStatusLine(settingsPath, {}, backups)).outcome.status).toBe("refused");
    expect((await readSettings(settingsPath))?.["statusLine"]).toEqual(foreign);

    const { outcome, previous } = await installStatusLine(settingsPath, { replace: true }, backups);
    expect(outcome.status).toBe("installed");
    expect(previous).toEqual(foreign);
    expect(isOurStatusLine((await readSettings(settingsPath))?.["statusLine"])).toBe(true);
  });

  test("is reversible — uninstall restores the replaced line exactly", async () => {
    await write({ model: "opus", permissions: { allow: ["Bash(ls:*)"] }, statusLine: foreign });
    const original = await readFile(settingsPath, "utf8");

    const { previous } = await installStatusLine(settingsPath, { replace: true }, backups);
    expect(await uninstallStatusLine(previous, settingsPath, backups)).toBe("restored");

    // Byte-for-byte, including key order and the surrounding settings.
    expect(JSON.parse(await readFile(settingsPath, "utf8"))).toEqual(JSON.parse(original));
  });
});

describe("the installed command must be runnable", () => {
  test("falls back to an absolute bun invocation when obrigado is not on PATH", () => {
    // `obrigado statusline` only resolves once the CLI is globally installed.
    // From a source checkout it is not, and Claude Code would silently invoke a
    // command that does not exist — indistinguishable from a broken product.
    const command = statusLineCommand();
    expect(command).toContain("statusline");
    if (Bun.which("obrigado") === null) {
      expect(command).toContain("cli.ts");
      // From `/`, or on Windows from `~` or a drive and in forward slashes, which is how Git
      // Bash and PowerShell both read a path (A46).
      if (process.platform === "win32") {
        expect(command).toMatch(/^(?:~|[A-Za-z]:)\//u);
        expect(command).not.toContain("\\");
      } else {
        expect(command.startsWith("/")).toBe(true);
      }
    }
  });

  test("an explicit override wins", () => {
    const previous = process.env["OBRIGADO_STATUSLINE_COMMAND"];
    process.env["OBRIGADO_STATUSLINE_COMMAND"] = "my-wrapper obrigado statusline";
    try {
      expect(statusLineCommand()).toBe("my-wrapper obrigado statusline");
    } finally {
      if (previous === undefined) delete process.env["OBRIGADO_STATUSLINE_COMMAND"];
      else process.env["OBRIGADO_STATUSLINE_COMMAND"] = previous;
    }
  });

  test("whatever form is written is recognised as ours", async () => {
    // Otherwise uninstall refuses to clean up its own work and a reinstall
    // reports the slot as belonging to a stranger.
    await installStatusLine(settingsPath, {}, backups);
    const written = (await readSettings(settingsPath))?.["statusLine"];
    expect(isOurStatusLine(written)).toBe(true);
    expect(await uninstallStatusLine(null, settingsPath, backups)).toBe("removed");
  });
});

describe("recognising our own entry", () => {
  test("identifies the entry Obrigado writes", () => {
    expect(
      isOurStatusLine({ type: "command", command: "obrigado statusline --agent claude-code" }),
    ).toBe(true);
    expect(
      isOurStatusLine({ type: "command", command: "/usr/local/bin/obrigado statusline" }),
    ).toBe(true);
  });

  test("does not claim someone else's", () => {
    expect(isOurStatusLine({ type: "command", command: "starship prompt" })).toBe(false);
    expect(isOurStatusLine()).toBe(false);
    expect(isOurStatusLine(null)).toBe(false);
    expect(isOurStatusLine("obrigado statusline")).toBe(false);
    expect(isOurStatusLine({})).toBe(false);
  });
});

/*
 * Recognition decides what gets CHAINED, which is why its boundaries matter more than they look.
 * `chainableCommand` refuses to chain a command it recognises as ours; anything it fails to
 * recognise becomes the thing we run before our own line. Miss one form, and the status line
 * invokes us from inside our own chain — which is how a real install came to print its
 * developer's line twice.
 */
describe("recognising our command wherever it is nested", () => {
  const ours = [
    ["plain, as the installer writes it", "obrigado statusline --agent claude-code"],
    [
      "a source checkout, followed by a flag",
      "/bin/bun /x/client/packages/client/src/cli.ts statusline --agent claude-code",
    ],
    [
      "quoted as a launcher's inner command, closing on the quote",
      "RUNCOMMAND_BASE='/bin/bun /x/packages/client/src/cli.ts statusline' runcommand statusline",
    ],
    ["quoted, installed form", "WRAPPED='obrigado statusline' other statusline"],
    ["followed by a semicolon", "obrigado statusline; something-else"],
  ] as const;

  for (const [name, command] of ours) {
    test(`recognises ${name}`, () => {
      expect(isOurStatusLine({ command })).toBe(true);
    });
  }

  const theirs = [
    ["another tool's own status line", "runcommand statusline"],
    // The developer's own script, which `install` must refuse to overwrite for the same
    // reason it refuses another tool's: they earn nothing from Obrigado, so a surprise
    // here has no upside to trade against.
    ["a developer's own script", "~/bin/my-prompt.sh"],
    ["a longer word that merely starts the same", "mytool statuslines"],
    ["a hyphenated sibling command", "obrigado statusline-preview"],
  ] as const;

  for (const [name, command] of theirs) {
    test(`leaves ${name} alone`, () => {
      expect(isOurStatusLine({ command })).toBe(false);
    });
  }
});

/*
 * Ownership decides what uninstall may DELETE, which recognition cannot: every command below
 * runs ours, and only the first group is ours alone.
 */
describe("telling our entry from a command that runs it", () => {
  const ours = [
    ["the installed CLI by name", "obrigado statusline --agent claude-code"],
    ["the installed CLI by path", "/Users/dev/.local/bin/obrigado statusline --agent claude-code"],
    [
      "a source checkout",
      "/opt/homebrew/bin/bun /x/client/packages/client/src/cli.ts statusline --agent claude-code",
    ],
    ["the checkout form the READMEs document", "bun /x/packages/client/src/cli.ts statusline"],
    // Windows (A46): the binary is `obrigado.exe`, named from home or by a forward-slash path.
    ["the Windows binary from home", "~/.local/bin/obrigado.exe statusline --agent claude-code"],
    ["the Windows binary by path", "D:/tools/obrigado.exe statusline --agent claude-code"],
    [
      "a Windows checkout",
      "~/.bun/bin/bun.exe ~/code/client/packages/client/src/cli.ts statusline",
    ],
    // A release that is a script (A56): Bun's signed runtime, and `obrigado.js` beside it.
    [
      "a Windows release script",
      "~/.local/bin/obrigado-runtime/bun.exe C:/Users/jo/.local/bin/obrigado-runtime/obrigado.js statusline --agent claude-code",
    ],
    [
      "a Windows release script under a profile with a space in its name",
      '~/.local/bin/obrigado-runtime/bun.exe "C:/Users/Jo Doe/.local/bin/obrigado-runtime/obrigado.js" statusline --agent claude-code',
    ],
  ] as const;

  for (const [name, command] of ours) {
    test(`${name} is ours`, () => {
      expect(statusLineOwner({ type: "command", command })).toBe("ours");
    });
  }

  const nested = [
    [
      "a launcher's quoted inner command",
      "RUNCOMMAND_BASE='/bin/bun /x/packages/client/src/cli.ts statusline' runcommand statusline",
    ],
    ["a wrapper given ours as its arguments", "my-wrapper obrigado statusline"],
    ["ours with a second command after it", "obrigado statusline; something-else"],
    ["ours with a second command on the next line", "obrigado statusline\nsomething-else"],
    ["ours piped into something else", "obrigado statusline | tee /tmp/line"],
    // The one quoted form that is ours is a script's path and nothing else (A56).
    [
      "a release script with a second command inside its quotes",
      'bun.exe "C:/x/$(calc)/obrigado.js" statusline',
    ],
    [
      "a release script with a second command after it",
      'bun.exe "C:/Users/Jo Doe/obrigado.js" statusline; calc',
    ],
    [
      "a release script given a quoted argument of the developer's",
      'bun.exe "C:/Users/Jo Doe/obrigado.js" statusline --agent "x y"',
    ],
    [
      "a release script run by a quoted program",
      '"C:/my tools/bun.exe" "C:/Users/Jo Doe/obrigado.js" statusline',
    ],
  ] as const;

  for (const [name, command] of nested) {
    test(`${name} is the developer's`, () => {
      expect(statusLineOwner({ type: "command", command })).toBe("nested");
    });
  }

  test("a command that never runs ours is foreign", () => {
    expect(statusLineOwner({ type: "command", command: "runcommand statusline" })).toBe("foreign");
    expect(statusLineOwner({ type: "command", command: "obrigado statusline-preview" })).toBe(
      "foreign",
    );
    expect(statusLineOwner({ type: "command", command: "obrigado.exe-old statusline" })).toBe(
      "foreign",
    );
    expect(statusLineOwner(null)).toBe("foreign");
  });
});

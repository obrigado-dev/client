import { describe, expect, test } from "bun:test";

import {
  installedRendererPaths,
  installedRendererScripts,
  installedStatuslineArgv,
  parseSponsored,
  splitCommand,
  statuslineArgv,
  type Sponsored,
} from "../src/index.ts";

describe("parseSponsored", () => {
  const line = JSON.stringify({
    label: "oss-sponsor",
    copy: "Postgres, but you never think about it — neon.tech",
    url: "https://obrigado.dev/c/tok",
    spans: [{ text: "Postgres", bold: true, link: true }],
    style: "cyan",
    effect: "italic",
    brand: { name: "Neon", logo: "data:image/png;base64,AAAA" },
  });

  test("keeps every part the renderer sent", () => {
    expect(parseSponsored(line)).toEqual({
      label: "oss-sponsor",
      copy: "Postgres, but you never think about it — neon.tech",
      url: "https://obrigado.dev/c/tok",
      spans: [{ text: "Postgres", bold: true, link: true }],
      style: "cyan",
      effect: "italic",
      brand: { name: "Neon", logo: "data:image/png;base64,AAAA", icon: null },
    });
  });

  test("copy and URL, or nothing", () => {
    // A creative without its URL is an impression nobody can act on, and one without copy is
    // not a line. Neither is drawn.
    for (const missing of ["copy", "url"]) {
      const partial = JSON.parse(line) as Record<string, unknown>;
      delete partial[missing];
      expect(parseSponsored(JSON.stringify(partial))).toBeNull();
      expect(parseSponsored(JSON.stringify({ ...partial, [missing]: "" }))).toBeNull();
    }
  });

  test("no label is a line the developer turned the disclosure off on (A34)", () => {
    // The one case where a line is drawn without one, and only the renderer can ask for it:
    // an advertiser has no field here. Absent and empty read the same, so a host never draws
    // a separator with nothing before it.
    for (const off of [{ label: null }, { label: undefined }, { label: "" }]) {
      const chosen = JSON.stringify({ ...(JSON.parse(line) as object), ...off });
      expect(parseSponsored(chosen)?.label).toBeNull();
      expect(parseSponsored(chosen)?.copy.length).toBeGreaterThan(0);
    }
  });

  test("an older renderer that sends no styling still renders, as one link", () => {
    const bare = JSON.stringify({ label: "oss-sponsor", copy: "hello", url: "https://x.example" });
    expect(parseSponsored(bare)).toEqual({
      label: "oss-sponsor",
      copy: "hello",
      url: "https://x.example",
      spans: [{ text: "hello", link: true }],
      style: "default",
      effect: "none",
      brand: null,
    });
  });

  test("a brand without a name is not a brand", () => {
    const nameless = JSON.stringify({
      label: "oss-sponsor",
      copy: "hello",
      url: "https://x.example",
      brand: { logo: "data:image/png;base64,AAAA" },
    });
    expect(parseSponsored(nameless)?.brand).toBeNull();
  });

  test("garbage is null, never a throw", () => {
    expect(parseSponsored("")).toBeNull();
    expect(parseSponsored("not json")).toBeNull();
    expect(parseSponsored("42")).toBeNull();
    expect(parseSponsored("null")).toBeNull();
  });
});

describe("splitCommand", () => {
  test("splits a command line into argv", () => {
    const cases: ReadonlyArray<readonly [string, readonly string[]]> = [
      // Runs of whitespace, tabs included, are one separator.
      ["obrigado  statusline\t--agent pi", ["obrigado", "statusline", "--agent", "pi"]],
      // The bug every host copy had: a source checkout under a directory with a space became
      // four arguments and the spawn failed silently. Double quotes, single quotes and a
      // backslash escape all keep the path whole.
      [
        'bun "/Users/Jane Doe/obrigado/cli.ts" statusline',
        ["bun", "/Users/Jane Doe/obrigado/cli.ts", "statusline"],
      ],
      ["bun '/Users/Jane Doe/cli.ts' statusline", ["bun", "/Users/Jane Doe/cli.ts", "statusline"]],
      ["bun /Users/Jane\\ Doe/cli.ts statusline", ["bun", "/Users/Jane Doe/cli.ts", "statusline"]],
      // Nothing to run is an empty argv, not one empty argument.
      ["", []],
      ["   ", []],
      // An unterminated quote takes the rest of the line rather than throwing.
      ['bun "unterminated path', ["bun", "unterminated path"]],
    ];

    for (const [command, argv] of cases) {
      expect(`${command} → ${JSON.stringify(splitCommand(command))}`).toBe(
        `${command} → ${JSON.stringify(argv)}`,
      );
    }
  });
});

describe("statuslineArgv", () => {
  test("the installed case runs obrigado from PATH and asks for json", () => {
    expect(statuslineArgv("opencode")).toEqual([
      "obrigado",
      "statusline",
      "--agent",
      "opencode",
      "--json",
    ]);
  });

  test("an override replaces the executable and keeps the host's own arguments", () => {
    expect(statuslineArgv("vscode", 'bun "/a b/cli.ts" statusline')).toEqual([
      "bun",
      "/a b/cli.ts",
      "statusline",
      "--agent",
      "vscode",
      "--json",
    ]);
  });

  test("a blank override is no override", () => {
    expect(statuslineArgv("cursor", "   ")).toEqual(statuslineArgv("cursor"));
  });

  test("a host that wants the rendered line rather than the parts can say so", () => {
    expect(statuslineArgv("pi", undefined, { json: false })).toEqual([
      "obrigado",
      "statusline",
      "--agent",
      "pi",
    ]);
  });
});

describe("the palette", () => {
  test("an unknown slot or effect degrades to none rather than to a string", () => {
    const line = JSON.stringify({
      label: "oss-sponsor",
      copy: "hello",
      url: "https://x.example",
      style: "red",
      effect: "blink",
    });
    expect(parseSponsored(line)).toMatchObject({ style: "default", effect: "none" });
  });
});

/**
 * This package's behaviour as data, for the one host that cannot import it: the JetBrains plugin
 * is Kotlin, and its `VectorsTest` holds that copy to the same file. These tests are what make the
 * file a description of THIS implementation, so a vector can only change when both agree.
 */
interface Vectors {
  readonly splitCommand: readonly { readonly input: string; readonly argv: string[] }[];
  readonly statuslineArgv: readonly {
    readonly agent: string;
    readonly override: string | null;
    readonly json?: boolean;
    readonly argv: string[];
  }[];
  readonly parseSponsored: readonly {
    readonly line: string;
    readonly sponsored: Sponsored | null;
  }[];
}

const vectors = (await Bun.file(new URL("vectors.json", import.meta.url)).json()) as Vectors;

describe("the shared vectors", () => {
  test.each(vectors.splitCommand.map((vector) => [vector.input, vector.argv] as const))(
    "splitCommand(%j)",
    (input, argv) => {
      expect(splitCommand(input)).toEqual(argv);
    },
  );

  test.each(vectors.statuslineArgv.map((vector) => [vector.override, vector] as const))(
    "statuslineArgv with override %j",
    (override, vector) => {
      const options = vector.json === undefined ? {} : { json: vector.json };
      expect(statuslineArgv(vector.agent, override ?? undefined, options)).toEqual(vector.argv);
    },
  );

  test.each(vectors.parseSponsored.map((vector) => [vector.line, vector.sponsored] as const))(
    "parseSponsored(%j)",
    (line, sponsored) => {
      expect(parseSponsored(line)).toEqual(sponsored);
    },
  );
});

/** Where a host looks when PATH has no `obrigado` (A46): the folder the installers put it in. */
describe("installedRendererPaths", () => {
  test("is .local/bin in the home directory, after any folder named for the install", () => {
    expect(installedRendererPaths({ HOME: "/home/jo" }, "linux")).toEqual([
      "/home/jo/.local/bin/obrigado",
    ]);
    expect(
      installedRendererPaths(
        { HOME: "/home/jo", OBRIGADO_INSTALL_DIR: "/opt/obrigado/" },
        "darwin",
      ),
    ).toEqual(["/opt/obrigado/obrigado", "/home/jo/.local/bin/obrigado"]);
  });

  test("is obrigado.exe under USERPROFILE on Windows, which sets no HOME", () => {
    expect(installedRendererPaths({ USERPROFILE: "C:\\Users\\Jo Doe" }, "win32")).toEqual([
      "C:\\Users\\Jo Doe\\.local\\bin\\obrigado.exe",
    ]);
  });

  test("is nothing where there is no home to look in", () => {
    expect(installedRendererPaths({ USERPROFILE: "C:\\Users\\jo" }, "linux")).toEqual([]);
    expect(installedRendererPaths({ HOME: "" }, "darwin")).toEqual([]);
  });
});

/** A Windows machine with `files` on it, for `installedStatuslineArgv`. */
const windows = (files: readonly string[], env: Record<string, string> = {}, onPath = false) => ({
  env: { USERPROFILE: "C:\\Users\\Jo Doe", ...env },
  platform: "win32",
  exists: (path: string) => files.includes(path),
  onPath: () => onPath,
});

/**
 * A release that is a script (A56): what install.ps1 installs on Windows, where Smart App Control
 * blocks the compiled binary. A host starts the runtime on the script itself.
 */
describe("installedStatuslineArgv", () => {
  const ARGV = ["obrigado", "statusline", "--agent", "vscode", "--json"];
  const BIN = "C:\\Users\\Jo Doe\\.local\\bin";
  const SCRIPT = [`${BIN}\\obrigado-runtime\\bun.exe`, `${BIN}\\obrigado-runtime\\obrigado.js`];

  test("starts the runtime on the script, even where PATH has the launcher's name", () => {
    expect(installedStatuslineArgv(ARGV, windows(SCRIPT, {}, true))).toEqual([
      ...SCRIPT,
      "statusline",
      "--agent",
      "vscode",
      "--json",
    ]);
  });

  test("needs both files: a runtime with no script beside it is not an install", () => {
    expect(installedStatuslineArgv(ARGV, windows([SCRIPT[0] ?? ""]))).toEqual(ARGV);
  });

  test("finds a script in a folder on PATH, however Windows spells the variable", () => {
    const files = [
      "D:\\tools\\obrigado-runtime\\bun.exe",
      "D:\\tools\\obrigado-runtime\\obrigado.js",
    ];

    expect(
      installedStatuslineArgv(ARGV, windows(files, { Path: "C:\\Windows;D:\\tools\\;" })).slice(
        0,
        2,
      ),
    ).toEqual(files);
  });

  test("looks in the folder named for the install before any other", () => {
    expect(
      installedRendererScripts(
        { OBRIGADO_INSTALL_DIR: "E:\\o", PATH: "C:\\Windows;E:\\o", USERPROFILE: "C:\\Users\\jo" },
        "win32",
      ).map(([runtime]) => runtime),
    ).toEqual([
      "E:\\o\\obrigado-runtime\\bun.exe",
      "C:\\Windows\\obrigado-runtime\\bun.exe",
      "C:\\Users\\jo\\.local\\bin\\obrigado-runtime\\bun.exe",
    ]);
  });

  test("is the compiled program as before where no script is installed", () => {
    expect(installedStatuslineArgv(ARGV, windows([], {}, true))).toEqual(ARGV);
    expect(installedStatuslineArgv(ARGV, windows([`${BIN}\\obrigado.exe`]))[0]).toBe(
      `${BIN}\\obrigado.exe`,
    );
  });

  test("is never a script anywhere but Windows", () => {
    expect(installedRendererScripts({ HOME: "/home/jo", PATH: "/usr/bin" }, "linux")).toEqual([]);
    expect(
      installedStatuslineArgv(ARGV, {
        env: { HOME: "/home/jo" },
        platform: "linux",
        exists: (path) => path === "/home/jo/.local/bin/obrigado",
        onPath: () => false,
      })[0],
    ).toBe("/home/jo/.local/bin/obrigado");
  });

  test("leaves an override as it was given", () => {
    const override = ["bun", "/x/cli.ts", "statusline"];

    expect(installedStatuslineArgv(override, windows(SCRIPT))).toEqual(override);
  });
});

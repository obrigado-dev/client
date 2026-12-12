/**
 * The command a host is given for the renderer: `obrigado` by name, or by its full path where a
 * package manager installed it, whose bin directory a Node version manager swaps out (A44).
 */
import { describe, expect, test } from "bun:test";

import {
  asShellArgument,
  forShell,
  providerArgv,
  rendererCommand,
  spawnedRendererCommand,
} from "../src/renderer-command.ts";
import { statusLineOwner } from "../src/statusline.ts";

const NODE = "/home/dev/.nvm/versions/node/v22.11.0";
/** Linux and macOS, named rather than taken from the machine the tests run on. */
const LINUX = { platform: "linux" as const, home: "/home/dev" };
const MAC = { platform: "darwin" as const, home: "/Users/Jo Doe" };
const FROM_NPM = {
  onPath: `${NODE}/bin/obrigado`,
  binary: `${NODE}/lib/node_modules/@obrigado/client/node_modules/@obrigado/client-linux-x64/bin/obrigado`,
};

describe("the renderer command", () => {
  test("names an install.sh binary bare, which survives the binary moving", () => {
    const binary = "/home/dev/.local/bin/obrigado";

    expect(rendererCommand("claude-code", { onPath: binary, binary }, LINUX)).toBe(
      "obrigado statusline --agent claude-code",
    );
  });

  test("names a package manager's by the path it has, which runs under any Node version", () => {
    expect(rendererCommand("codex", FROM_NPM, LINUX)).toBe(
      `${NODE}/bin/obrigado statusline --agent codex`,
    );
  });

  test("writes that path in a form uninstall still takes for ours alone", () => {
    const command = rendererCommand("claude-code", FROM_NPM, LINUX);

    expect(statusLineOwner({ type: "command", command })).toBe("ours");
  });

  test("names it bare where the path would need quoting", () => {
    const home = "/Users/Jo Doe/.nvm/versions/node/v22.11.0";

    expect(
      rendererCommand(
        undefined,
        {
          onPath: `${home}/bin/obrigado`,
          binary: `${home}/lib/node_modules/@obrigado/client/node_modules/@obrigado/client-darwin-arm64/bin/obrigado`,
        },
        MAC,
      ),
    ).toBe("obrigado statusline");
  });
});

/**
 * Windows (A46). Claude Code runs the command through Git Bash or PowerShell, and Bash drops a
 * backslash, so a path is written with forward slashes and with `~` for the home directory.
 */
describe("the renderer command on Windows", () => {
  const WINDOWS = { platform: "win32" as const, home: "C:\\Users\\Jo Doe" };
  const INSTALLED = "C:\\Users\\Jo Doe\\.local\\bin\\obrigado.exe";

  test("names the binary by its own path even on PATH, for an agent started before PATH had it", () => {
    expect(
      rendererCommand(
        "claude-code",
        { onPath: INSTALLED, binary: INSTALLED, compiled: true },
        WINDOWS,
      ),
    ).toBe("~/.local/bin/obrigado.exe statusline --agent claude-code");
  });

  test("names one off PATH from home, which needs no quoting with a space in the profile", () => {
    const command = rendererCommand(
      "claude-code",
      { onPath: null, binary: INSTALLED, compiled: true },
      WINDOWS,
    );

    expect(command).toBe("~/.local/bin/obrigado.exe statusline --agent claude-code");
    expect(statusLineOwner({ type: "command", command })).toBe("ours");
  });

  test("names one elsewhere by its full path, in forward slashes", () => {
    expect(
      rendererCommand(
        undefined,
        { onPath: null, binary: "D:\\tools\\obrigado.exe", compiled: true },
        WINDOWS,
      ),
    ).toBe("D:/tools/obrigado.exe statusline");
  });

  test("names it bare where even that would need quoting", () => {
    expect(
      rendererCommand(
        undefined,
        { onPath: null, binary: "C:\\Program Files\\obrigado\\obrigado.exe", compiled: true },
        WINDOWS,
      ),
    ).toBe("obrigado statusline");
  });

  test("names one by its full path where HOME sends Git Bash's ~ elsewhere", () => {
    const binary = "C:\\Users\\jo\\.local\\bin\\obrigado.exe";
    const machine = { platform: "win32" as const, home: "C:\\Users\\jo" };

    expect(forShell(binary, { ...machine, homeVariable: "D:\\dotfiles" })).toBe(
      "C:/Users/jo/.local/bin/obrigado.exe",
    );
    expect(forShell(binary, { ...machine, homeVariable: "C:/Users/jo/" })).toBe(
      "~/.local/bin/obrigado.exe",
    );
  });

  test("reads home without regard to case, as Windows does", () => {
    expect(forShell("c:\\users\\jo doe\\.local\\bin\\obrigado.exe", WINDOWS)).toBe(
      "~/.local/bin/obrigado.exe",
    );
  });

  test("leaves a path alone everywhere else", () => {
    expect(
      forShell("/Users/Jo Doe/.local/bin/obrigado", { platform: "darwin", home: "/Users/Jo Doe" }),
    ).toBe("/Users/Jo Doe/.local/bin/obrigado");
  });
});

/** What install.ps1 leaves under `dir`: the launcher on PATH, the runtime and the script. */
const found = (dir: string) => ({
  onPath: `${dir}\\obrigado.cmd`,
  binary: `${dir}\\obrigado-runtime\\bun.exe`,
  script: `${dir}\\obrigado-runtime\\obrigado.js`,
  compiled: false,
});

/**
 * A release that is a script (A56): Bun's own signed `bun.exe` and `obrigado.js`, where Smart App
 * Control blocks the compiled binary. A host is given the two by path, never the launcher on PATH.
 */
describe("the renderer command for a release that is a script", () => {
  const WINDOWS = { platform: "win32" as const, home: "C:\\Users\\jo" };
  const DIR = "C:\\Users\\jo\\.local\\bin";
  test("is the runtime from home and the script in full, which every shell reads", () => {
    const command = rendererCommand("claude-code", found(DIR), WINDOWS);

    // `~` only in the program's name: Windows PowerShell expands it nowhere else.
    expect(command).toBe(
      "~/.local/bin/obrigado-runtime/bun.exe C:/Users/jo/.local/bin/obrigado-runtime/obrigado.js statusline --agent claude-code",
    );
    expect(statusLineOwner({ type: "command", command })).toBe("ours");
  });

  test("quotes the script where the profile has a space in its name, and is still ours", () => {
    const home = "C:\\Users\\Jo Doe";
    const command = rendererCommand("claude-code", found(`${home}\\.local\\bin`), {
      platform: "win32",
      home,
    });

    expect(command).toBe(
      '~/.local/bin/obrigado-runtime/bun.exe "C:/Users/Jo Doe/.local/bin/obrigado-runtime/obrigado.js" statusline --agent claude-code',
    );
    expect(statusLineOwner({ type: "command", command })).toBe("ours");
  });

  test("names it bare where the runtime's own path would need quoting", () => {
    expect(rendererCommand(undefined, found("D:\\my tools"), WINDOWS)).toBe("obrigado statusline");
  });

  test("names it bare where the script's path holds what a shell acts on inside quotes", () => {
    expect(asShellArgument("C:\\Users\\jo\\$dev\\obrigado.js")).toBeNull();
    expect(asShellArgument("C:\\Users\\jo\\it's\\obrigado.js")).toBeNull();
    expect(asShellArgument("C:\\Users\\jo\\a`b\\obrigado.js")).toBeNull();
    expect(
      rendererCommand(
        undefined,
        { ...found(DIR), script: "C:\\Users\\jo\\$dev\\obrigado.js" },
        WINDOWS,
      ),
    ).toBe("obrigado statusline");
  });

  test("writes a short name's ~ and a folder's brackets as they are", () => {
    expect(asShellArgument("C:\\Users\\JODOE~1\\AppData\\obrigado.js")).toBe(
      "C:/Users/JODOE~1/AppData/obrigado.js",
    );
    expect(asShellArgument("C:\\Program Files (x86)\\o\\obrigado.js")).toBe(
      '"C:/Program Files (x86)/o/obrigado.js"',
    );
    expect(asShellArgument("C:\\Users\\José\\obrigado.js")).toBe('"C:/Users/José/obrigado.js"');
  });

  test("is the two paths for a host with no shell, whatever is on PATH", () => {
    expect(spawnedRendererCommand(found(DIR), WINDOWS)).toBe(
      "'C:\\Users\\jo\\.local\\bin\\obrigado-runtime\\bun.exe' 'C:\\Users\\jo\\.local\\bin\\obrigado-runtime\\obrigado.js' statusline",
    );
  });

  test("is the two paths for Codex, which cannot start the .cmd launcher on PATH", () => {
    expect(providerArgv(found(DIR))).toEqual([
      `${DIR}\\obrigado-runtime\\bun.exe`,
      `${DIR}\\obrigado-runtime\\obrigado.js`,
      "codex-provider",
    ]);
  });
});

/** The Pi extension splits its command itself and spawns it with no shell to expand `~`. */
describe("the renderer command for a host with no shell", () => {
  test("is the shell's command wherever obrigado is on PATH", () => {
    const binary = "/home/dev/.local/bin/obrigado";

    expect(
      spawnedRendererCommand({ onPath: binary, binary }, { platform: "linux", home: "/home/dev" }),
    ).toBe("obrigado statusline");
  });

  test("is the full path on Windows whatever PATH says", () => {
    const binary = "C:\\Users\\jo\\.local\\bin\\obrigado.exe";

    expect(
      spawnedRendererCommand(
        { onPath: binary, binary, compiled: true },
        { platform: "win32", home: "C:\\Users\\jo" },
      ),
    ).toBe("'C:\\Users\\jo\\.local\\bin\\obrigado.exe' statusline");
  });

  test("is the full path elsewhere, in the quotes `splitCommand` keeps it whole in", () => {
    const binary = "C:\\Users\\Jo Doe\\.local\\bin\\obrigado.exe";

    expect(spawnedRendererCommand({ onPath: null, binary, compiled: true })).toBe(
      "'C:\\Users\\Jo Doe\\.local\\bin\\obrigado.exe' statusline",
    );
  });

  test("is a plain path as it was", () => {
    expect(
      spawnedRendererCommand({
        onPath: null,
        binary: "/home/dev/bin/obrigado",
        compiled: true,
      }),
    ).toBe("/home/dev/bin/obrigado statusline");
  });
});

describe("the command Codex starts the status line provider with", () => {
  const RELEASE = "/home/dev/.local/bin/obrigado";

  test("a release names the obrigado on PATH, by its full path: Codex runs it with no shell", () => {
    expect(providerArgv({ onPath: RELEASE, binary: RELEASE, compiled: true })).toEqual([
      RELEASE,
      "codex-provider",
    ]);
  });

  test("a release that is not on PATH names itself", () => {
    expect(providerArgv({ onPath: null, binary: "/tmp/obrigado", compiled: true })).toEqual([
      "/tmp/obrigado",
      "codex-provider",
    ]);
  });

  test("a checkout names itself even beside a release, which may be older than the provider", () => {
    const argv = providerArgv({ onPath: RELEASE, binary: "/usr/local/bin/bun", compiled: false });
    expect(argv[0]).toBe("/usr/local/bin/bun");
    expect(argv[1]).toEndWith("cli.ts");
    expect(argv[2]).toBe("codex-provider");
  });
});

/**
 * The renderer the installer names in the app's settings, split back into argv by the mod.
 *
 * The installer quotes a path with a space in it (`claude-desktop.test.ts` pins this exact
 * string), and the mod splits the variable with the vendored `splitCommand`. The two ends are
 * different packages, so the string is the contract and both sides pin it.
 */
import { describe, expect, test } from "bun:test";

import { statuslineArgv } from "../hooks/surface.ts";

describe("the renderer named by the installer", () => {
  test("comes back as the parts it was written from", () => {
    const written = `'/Applications/My Tools/bun' '/src/it'\\''s/cli.ts' statusline`;

    expect(statuslineArgv("claude-desktop", written)).toEqual([
      "/Applications/My Tools/bun",
      "/src/it's/cli.ts",
      "statusline",
      "--agent",
      "claude-desktop",
      "--json",
    ]);
  });

  // Windows since A56: the renderer is Bun's own program and the CLI as a script, and the
  // installer names both, because the `obrigado` on PATH there is a .cmd launcher this host
  // cannot start. The string is what `desktopRendererCommand` writes for that pair.
  test("is the runtime and the script on Windows, each path whole", () => {
    const written =
      "'C:\\Users\\Jo Doe\\.local\\bin\\obrigado-runtime\\bun.exe' " +
      "'C:\\Users\\Jo Doe\\.local\\bin\\obrigado-runtime\\obrigado.js' statusline";

    expect(statuslineArgv("claude-desktop", written)).toEqual([
      "C:\\Users\\Jo Doe\\.local\\bin\\obrigado-runtime\\bun.exe",
      "C:\\Users\\Jo Doe\\.local\\bin\\obrigado-runtime\\obrigado.js",
      "statusline",
      "--agent",
      "claude-desktop",
      "--json",
    ]);
  });
});

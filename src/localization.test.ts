import { describe, it, expect } from "vite-plus/test";
import { ALL_GALLERY_STRINGS } from "./localization";
import * as packageEntry from "./index";
import ts from "typescript";

// Each localized string's English is written twice: at the l10n() call and in
// ALL_GALLERY_STRINGS, which is what the host is asked to translate.
// Nothing ties the two together at runtime, so these tests do.

// The text of every source file under src, keyed by path.
const sources = import.meta.glob<string>(
  ["./**/*.{ts,tsx}", "!./**/*.test.{ts,tsx}", "!./**/*.d.ts"],
  { query: "?raw", import: "default", eager: true }
);

// A double- or single-quoted string literal; the English is in group 1 or 2.
const literal = String.raw`(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')`;
const unquote = (s: string) => s.replace(/\\(.)/g, "$1");

interface Use {
  file: string;
  id: string;
  english: string;
}

function findUses(): { uses: Use[]; unreadable: string[] } {
  const uses: Use[] = [];
  const unreadable: string[] = [];
  for (const [file, text] of Object.entries(sources)) {
    const calls = new RegExp(
      String.raw`\bl10n\(\s*"([\w.]+)",\s*` + literal,
      "g"
    );
    for (const m of text.matchAll(calls))
      uses.push({ file, id: m[1], english: unquote(m[2] ?? m[3]) });
    // Every call must give its ID and English as plain literals, or the checks below
    // cannot see it.
    const all = text.match(/\bl10n\(\s*(?!\))/g)?.length ?? 0;
    const matched = [...text.matchAll(calls)].length;
    if (all !== matched) unreadable.push(file);
  }
  return { uses, unreadable };
}

// Joins a relative import specifier onto the folder of the file that imports it,
// giving a key of `sources` such as "./search-providers/PixabayProvider.tsx".
function resolveImport(fromFile: string, specifier: string): string | undefined {
  const parts = fromFile.split("/").slice(0, -1);
  for (const part of specifier.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  const base = parts.join("/");
  return [base, `${base}.ts`, `${base}.tsx`].find(
    (candidate) => candidate in sources
  );
}

// The source files that `entry` imports, directly or through other files.
function filesReachableFrom(entry: string): Set<string> {
  const reached = new Set<string>();
  const pending = [entry];
  while (pending.length) {
    const file = pending.pop()!;
    if (reached.has(file)) continue;
    reached.add(file);
    // TypeScript's own scan, so that an import that is commented out does not count.
    const { importedFiles } = ts.preProcessFile(sources[file], true, true);
    for (const { fileName } of importedFiles) {
      const target = fileName.startsWith(".")
        ? resolveImport(file, fileName)
        : undefined;
      if (target) pending.push(target);
    }
  }
  return reached;
}

describe("ALL_GALLERY_STRINGS", () => {
  const { uses, unreadable } = findUses();
  const reachable = filesReachableFrom("./index.ts");
  // The table must match the code that the gallery runs, so a file that nothing imports
  // (such as the Openverse provider) neither needs its IDs there nor keeps an ID there.
  const shipped = uses.filter((u) => reachable.has(u.file));

  it("finds the gallery's l10n calls", () => {
    // Guards against the scan silently matching nothing.
    expect(uses.length).toBeGreaterThan(20);
    expect(unreadable).toEqual([]);
  });

  it("has every ID the code uses", () => {
    const missing = shipped
      .filter((u) => !(u.id in ALL_GALLERY_STRINGS))
      .map((u) => `${u.file}: ${u.id}`);
    expect(missing).toEqual([]);
  });

  it("has the same English as the code", () => {
    const different = shipped
      .filter(
        (u) =>
          u.id in ALL_GALLERY_STRINGS && ALL_GALLERY_STRINGS[u.id] !== u.english
      )
      .map(
        (u) =>
          `${u.file}: ${u.id}\n  code:  ${u.english}\n  table: ${ALL_GALLERY_STRINGS[u.id]}`
      );
    expect(different).toEqual([]);
  });

  it("is exported from the package entry, where BloomDesktop imports it", () => {
    expect(packageEntry.ALL_GALLERY_STRINGS).toBe(ALL_GALLERY_STRINGS);
  });

  it("finds the files that the package entry imports", () => {
    expect(reachable.has("./App.tsx")).toBe(true);
    expect(reachable.has("./search-providers/PixabayProvider.tsx")).toBe(true);
  });

  it("has no IDs the code does not use", () => {
    const used = new Set(shipped.map((u) => u.id));
    const unused = Object.keys(ALL_GALLERY_STRINGS).filter(
      (id) => !used.has(id)
    );
    expect(unused).toEqual([]);
  });
});

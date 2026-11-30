import { describe, expect, it } from "bun:test";

import { createSlugRegistry } from "../src/application/daemon/watch";
import { groupLibrary } from "../src/core/library/index";
import type { LibrarySource } from "../src/core/library/types";

function doc(
  slug: string,
  path: string,
  title: string,
  tags?: string[]
): LibrarySource {
  return tags ? { slug, path, title, tags } : { slug, path, title };
}

const ROOT = "/tmp/library-fixture";

describe("groupLibrary", () => {
  it("turns a directory with a single document into a repository group", () => {
    const groups = groupLibrary([
      doc("notes/only", `${ROOT}/notes/only.md`, "Only note"),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      kind: "repository",
      title: "notes",
      dir: `${ROOT}/notes`,
    });
    expect(groups[0]!.items).toHaveLength(1);
    expect(groups[0]!.items[0]).toEqual({
      slug: "notes/only",
      path: `${ROOT}/notes/only.md`,
      title: "Only note",
      dir: `${ROOT}/notes`,
      tags: [],
    });
  });

  it("turns a directory with two or more documents into a stack", () => {
    const groups = groupLibrary([
      doc("adr/1", `${ROOT}/adr/0001.md`, "Primeira decisão"),
      doc("adr/2", `${ROOT}/adr/0002.md`, "Segunda decisão"),
      doc("adr/3", `${ROOT}/adr/0003.md`, "Terceira decisão"),
    ]);

    expect(groups).toHaveLength(1);
    const stack = groups[0]!;
    expect(stack.kind).toBe("stack");
    expect(stack.title).toBe("adr");
    expect(stack.items).toHaveLength(3);
    expect(stack.items.map((item) => item.title)).toEqual([
      "Primeira decisão",
      "Segunda decisão",
      "Terceira decisão",
    ]);
  });

  it("groups loose documents by their parent directory as repository groups", () => {
    const groups = groupLibrary([
      doc("b/readme", `${ROOT}/bravo/README.md`, "Bravo"),
      doc("a/readme", `${ROOT}/alpha/README.md`, "Alpha"),
    ]);

    expect(groups.map((group) => group.title)).toEqual(["alpha", "bravo"]);
    expect(groups.every((group) => group.kind === "repository")).toBe(true);
  });

  it("propagates frontmatter tags, trimming, deduplicating and limiting to two", () => {
    const [group] = groupLibrary([
      doc("a/full", `${ROOT}/a/full.md`, "Full", [" docs ", "frontmatter", "terceira"]),
      doc("a/repeat", `${ROOT}/a/repeat.md`, "Repeat", ["docs", "docs"]),
      doc("a/none", `${ROOT}/a/none.md`, "None"),
    ]);

    const byTitle = new Map(group!.items.map((item) => [item.title, item]));
    expect(byTitle.get("Full")!.tags).toEqual(["docs", "frontmatter"]);
    expect(byTitle.get("Repeat")!.tags).toEqual(["docs"]);
    expect(byTitle.get("None")!.tags).toEqual([]);
  });

  it("ignores review-only frontmatter and keeps tags as the single extra field", () => {
    const [group] = groupLibrary([
      {
        slug: "a/deps",
        path: `${ROOT}/a/deps.md`,
        title: "Bump deps",
        tags: ["segurança"],
        tier: 4,
        blockers: 3,
        nits: 2,
        drafts: 5,
        kind: "deps",
        status: "Blocker",
        number: 7,
      } as unknown as LibrarySource,
      doc("a/other", `${ROOT}/a/other.md`, "Other"),
    ]);

    const item = group!.items.find((entry) => entry.title === "Bump deps")!;
    expect(item).toEqual({
      slug: "a/deps",
      path: `${ROOT}/a/deps.md`,
      title: "Bump deps",
      dir: `${ROOT}/a`,
      tags: ["segurança"],
    });
    expect(Object.keys(item).sort()).toEqual([
      "dir",
      "path",
      "slug",
      "tags",
      "title",
    ]);
    expect(Object.keys(group!).sort()).toEqual([
      "dir",
      "id",
      "items",
      "kind",
      "title",
    ]);
  });

  it("orders stacks by activity, then repository groups by title", () => {
    const groups = groupLibrary([
      doc("small/1", `${ROOT}/small/1.md`, "Small 1"),
      doc("small/2", `${ROOT}/small/2.md`, "Small 2"),
      doc("big/1", `${ROOT}/big/1.md`, "Big 1"),
      doc("big/2", `${ROOT}/big/2.md`, "Big 2"),
      doc("big/3", `${ROOT}/big/3.md`, "Big 3"),
      doc("solo/x", `${ROOT}/solo/x.md`, "Solo"),
    ]);

    expect(groups.map((group) => group.title)).toEqual([
      "big",
      "small",
      "solo",
    ]);
    expect(groups.map((group) => group.kind)).toEqual([
      "stack",
      "stack",
      "repository",
    ]);
  });

  it("is deterministic for equal group and item names", () => {
    const items = [
      doc("one/b", `${ROOT}/one/b.md`, "Same"),
      doc("one/a", `${ROOT}/one/a.md`, "Same"),
      doc("one/c", `${ROOT}/one/c.md`, "Same"),
    ];
    const first = groupLibrary(items);
    const second = groupLibrary([...items].reverse());

    expect(first).toEqual(second);
    expect(first[0]!.items.map((item) => item.slug)).toEqual([
      "one/a",
      "one/b",
      "one/c",
    ]);
  });
});

describe("registry tags", () => {
  it("publishes only frontmatter tags in SlugInfo, never review metrics", () => {
    const registry = createSlugRegistry();
    try {
      registry.register(
        "doc",
        "",
        "---\ntitle: Doc\ntier: 4\nblockers: 2\nnits: 1\ndrafts: 3\nkind: deps\ntags: [api, security, extra]\n---\n# Doc\n"
      );
      const info = registry.list()[0]!;
      expect(info.tags).toEqual(["api", "security", "extra"]);
      expect(info).not.toHaveProperty("frontmatter");
      expect(info).not.toHaveProperty("tier");
      expect(info).not.toHaveProperty("blockers");
      expect(info).not.toHaveProperty("kind");
    } finally {
      registry.close();
    }
  });
});

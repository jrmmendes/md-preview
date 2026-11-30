import type { SlugInfo } from "../contract";
import type {
  LibraryGroup,
  LibraryItem,
  LibrarySource,
} from "./types";

export type {
  LibraryGroup,
  LibraryGroupKind,
  LibraryItem,
  LibrarySource,
} from "./types";

const LOOSE_TITLE = "Documentos";
const MAX_TAGS = 2;

/* The library runs in the browser (history panel), so path handling is a tiny
   posix-style implementation instead of `node:path`. Registered paths are
   absolute; Windows separators are normalized first. */
function normalizeSeparators(path: string): string {
  return path.replace(/\\/g, "/");
}

function dirnameOf(path: string): string {
  if (!path) {
    return "";
  }
  const norm = normalizeSeparators(path).replace(/\/+$/, "");
  const index = norm.lastIndexOf("/");
  if (index < 0) {
    return ".";
  }
  if (index === 0) {
    return "/";
  }
  return norm.slice(0, index);
}

function basenameOf(path: string): string {
  if (!path) {
    return "";
  }
  const norm = normalizeSeparators(path).replace(/\/+$/, "");
  if (norm === "") {
    return "/";
  }
  const index = norm.lastIndexOf("/");
  return index < 0 ? norm : norm.slice(index + 1);
}

function toTagList(value: unknown): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(",")
      : [];
  const tags: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") {
      continue;
    }
    const tag = entry.trim();
    if (tag === "" || tags.includes(tag)) {
      continue;
    }
    tags.push(tag);
    if (tags.length === MAX_TAGS) {
      break;
    }
  }
  return tags;
}

/** Code-unit comparison keeps ordering stable across machines and locales. */
function compareText(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function groupTitle(dir: string): string {
  if (dir === "") {
    return LOOSE_TITLE;
  }
  return basenameOf(dir) || dir;
}

function groupId(kind: "stack" | "repository", dir: string): string {
  return `${kind === "stack" ? "stack" : "repo"}:${dir === "" ? "loose" : dir}`;
}

function directoryOf(item: SlugInfo): string {
  return item.path ? dirnameOf(item.path) : "";
}

/**
 * Group registered documents by their directory.
 *
 * - documents in a directory with two or more entries form a `stack`;
 * - directories with a single document form a `repository` group (a loose item);
 * - pathless documents (piped content) share a synthetic `Documentos` group.
 *
 * Stacks come first, ordered by activity (document count); repository groups
 * follow alphabetically. Items are ordered by title, then slug, so the result
 * is deterministic.
 */
export function groupLibrary(items: SlugInfo[]): LibraryGroup[] {
  const byDir = new Map<string, LibrarySource[]>();
  for (const item of items) {
    const source = item as LibrarySource;
    const dir = directoryOf(item);
    const list = byDir.get(dir);
    if (list) {
      list.push(source);
    } else {
      byDir.set(dir, [source]);
    }
  }

  const groups: LibraryGroup[] = [];
  for (const [dir, sources] of byDir) {
    const kind: LibraryGroup["kind"] =
      dir !== "" && sources.length >= 2 ? "stack" : "repository";

    const entries = sources.map((source) => ({
      source,
      title: source.title || (source.path ? basenameOf(source.path) : source.slug),
      tags: toTagList(source.tags),
    }));
    entries.sort(
      (a, b) =>
        compareText(a.title, b.title) || compareText(a.source.slug, b.source.slug)
    );

    const groupItems: LibraryItem[] = entries.map((entry) => ({
      slug: entry.source.slug,
      path: entry.source.path,
      title: entry.title,
      dir,
      tags: entry.tags,
    }));

    groups.push({
      id: groupId(kind, dir),
      kind,
      title: groupTitle(dir),
      dir,
      items: groupItems,
    });
  }

  groups.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === "stack" ? -1 : 1;
    }
    if (a.kind === "stack" && a.items.length !== b.items.length) {
      return b.items.length - a.items.length;
    }
    return compareText(a.title, b.title) || compareText(a.id, b.id);
  });

  return groups;
}

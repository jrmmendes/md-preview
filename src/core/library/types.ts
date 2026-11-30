import type { SlugInfo } from "../contract";

/**
 * Library view model: a folder-derived tree over the registered documents.
 *
 * The grouping mirrors the reviewd queue: directories with two or more
 * documents become collapsible "stacks"; the remaining directories become
 * repository groups (the same node, without the `stack` pill). Only slugs,
 * paths, titles and frontmatter tags are part of the model.
 */

export interface LibraryItem {
  slug: string;
  /** Absolute path when the document came from disk, empty for piped input. */
  path: string;
  title: string;
  /** Directory the document lives in; empty for pathless documents. */
  dir: string;
  /** Frontmatter tags, trimmed and limited to two. */
  tags: string[];
}

export type LibraryGroupKind = "stack" | "repository";

export interface LibraryGroup {
  /** Stable id used to remember the user's expand/collapse choice. */
  id: string;
  kind: LibraryGroupKind;
  title: string;
  dir: string;
  items: LibraryItem[];
}

/**
 * `SlugInfo` already carries the document tags parsed by the daemon; the alias
 * keeps the grouping module independent from transport.
 */
export type LibrarySource = SlugInfo;

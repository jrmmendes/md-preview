import type { SlugInfo } from "../../core/contract";
import { groupLibrary } from "../../core/library/index";
import type { LibraryGroup, LibraryItem } from "../../core/library/types";
import { on } from "../services/events";
import { announce, showNoDocumentOpen } from "./empty-state";

function isSlugInfo(value: unknown): value is SlugInfo {
  return typeof value === "object" && value !== null && typeof (value as SlugInfo).slug === "string";
}

/** Encode each path segment so nested slugs keep their slashes. */
function encodeSlug(slug: string): string {
  return slug.split("/").map((segment) => encodeURIComponent(segment)).join("/");
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function chevron(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "mdprv-lib-chevron");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M6 3.5 10.5 8 6 12.5");
  svg.appendChild(path);
  return svg;
}

export function initHistory(): void {
  const listElement = document.getElementById("mdprv-history-list");
  if (!listElement) {
    return;
  }
  const list = listElement;
  const countElement = document.getElementById("mdprv-history-count");

  let current = location.pathname.slice(1);
  try {
    current = decodeURIComponent(current);
  } catch {
    /* keep the raw path */
  }

  let items: SlugInfo[] = [];
  let pendingFocus: string | null = null;
  let revealedSlug: string | null = null;
  let panelSeq = 0;
  /** User choices per group; absent means the kind default (stack closed). */
  const openOverrides = new Map<string, boolean>();

  function isOpen(group: LibraryGroup): boolean {
    return openOverrides.get(group.id) ?? group.kind === "repository";
  }

  function applyOpen(node: HTMLElement, open: boolean): void {
    const groupId = node.dataset.mdprvLibGroupId ?? "";
    const toggle = node.querySelector<HTMLButtonElement>(":scope > .mdprv-lib-row .mdprv-lib-toggle");
    const collapse = node.querySelector<HTMLElement>(":scope > .mdprv-lib-collapse");
    const panel = collapse?.querySelector<HTMLElement>(".mdprv-lib-children") ?? null;

    node.classList.toggle("is-open", open);
    collapse?.classList.toggle("is-open", open);
    if (panel) {
      panel.setAttribute("aria-hidden", open ? "false" : "true");
      if (open) {
        panel.removeAttribute("inert");
      } else {
        panel.setAttribute("inert", "");
      }
    }
    if (toggle) {
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      const label = open ? toggle.dataset.collapseLabel : toggle.dataset.expandLabel;
      if (label) {
        toggle.setAttribute("aria-label", label);
      }
    }
    if (groupId !== "") {
      openOverrides.set(groupId, open);
    }
  }

  function docEntries(): HTMLElement[] {
    return Array.from(list.querySelectorAll<HTMLElement>("[data-slug]"));
  }

  function focusPending(): void {
    if (pendingFocus === null) {
      return;
    }
    const slug = pendingFocus;
    pendingFocus = null;
    const entry = docEntries().find((child) => child.getAttribute("data-slug") === slug);
    entry?.querySelector<HTMLButtonElement>(".mdprv-history-close")?.focus();
  }

  async function closeDocument(item: SlugInfo, entry: HTMLElement, button: HTMLButtonElement): Promise<void> {
    const entries = docEntries();
    const index = entries.indexOf(entry);
    const neighbour = entries[index + 1] ?? entries[index - 1] ?? null;
    const nextSlug = neighbour?.getAttribute("data-slug") ?? null;
    const wasCurrent = item.slug === current;

    button.disabled = true;
    try {
      const response = await fetch(`/__doc/${encodeSlug(item.slug)}`, {
        method: "DELETE",
        headers: { Accept: "application/json" },
      });
      if (response.status !== 204 && response.status !== 404) {
        throw new Error(`close failed with status ${response.status}`);
      }
    } catch {
      button.disabled = false;
      announce("Could not close document");
      return;
    }

    items = items.filter((candidate) => candidate.slug !== item.slug);
    if (wasCurrent || items.length === 0) {
      render(items);
      showNoDocumentOpen();
      return;
    }

    pendingFocus = nextSlug ?? items[0]!.slug;
    render(items);
    announce("Document closed");
  }

  function makeClose(item: LibraryItem, entry: HTMLElement): HTMLButtonElement {
    const close = document.createElement("button");
    close.type = "button";
    close.className = "mdprv-history-close mdprv-lib-close";
    close.setAttribute("aria-label", `Close ${item.title}`);
    close.title = `Close ${item.title} (remove from Recent and stop watching; the file stays on disk)`;
    const glyph = document.createElement("span");
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = "×";
    close.appendChild(glyph);
    close.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void closeDocument({ slug: item.slug, path: item.path, title: item.title }, entry, close);
    });
    return close;
  }

  function makeItem(item: LibraryItem): HTMLLIElement {
    const entry = document.createElement("li");
    entry.className = "mdprv-lib-item";
    entry.setAttribute("data-slug", item.slug);
    entry.setAttribute("role", "listitem");

    const card = document.createElement("a");
    card.className = "mdprv-lib-card";
    card.href = "/" + encodeSlug(item.slug);
    card.title = item.path || item.slug;
    if (item.slug === current) {
      card.classList.add("is-active");
      card.setAttribute("aria-current", "page");
    }

    const title = document.createElement("span");
    title.className = "mdprv-lib-item-title";
    const text = document.createElement("span");
    text.className = "mdprv-lib-item-text";
    text.textContent = item.title;
    title.appendChild(text);

    card.appendChild(title);
    if (item.tags.length > 0) {
      const tags = document.createElement("span");
      tags.className = "mdprv-lib-item-tags";
      for (const tag of item.tags) {
        const pill = document.createElement("span");
        pill.className = "mdprv-lib-tag";
        pill.textContent = tag;
        tags.appendChild(pill);
      }
      card.appendChild(tags);
    }
    entry.append(card, makeClose(item, entry));
    return entry;
  }

  function makeGroup(group: LibraryGroup): HTMLLIElement {
    const open = isOpen(group);
    const panelId = `mdprv-lib-panel-${panelSeq}`;
    panelSeq += 1;

    const node = document.createElement("li");
    node.className = `mdprv-lib-node mdprv-lib-node--${group.kind}${open ? " is-open" : ""}`;
    node.setAttribute("data-mdprv-lib-group-id", group.id);
    node.setAttribute("role", "listitem");

    const row = document.createElement("div");
    row.className = "mdprv-lib-row";

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "mdprv-lib-toggle";
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-controls", panelId);
    toggle.setAttribute("aria-label", `${open ? "Recolher" : "Expandir"} ${group.title}`);
    toggle.dataset.expandLabel = `Expandir ${group.title}`;
    toggle.dataset.collapseLabel = `Recolher ${group.title}`;
    toggle.appendChild(chevron());

    const label = document.createElement("div");
    label.className = "mdprv-lib-label";
    const line = document.createElement("span");
    line.className = "mdprv-lib-line";
    const title = document.createElement("span");
    title.className = "mdprv-lib-node-title";
    title.title = group.title;
    title.textContent = group.title;
    line.appendChild(title);
    const count = document.createElement("span");
    count.className = "mdprv-lib-count";
    count.textContent = plural(group.items.length, "doc", "docs");
    line.appendChild(count);

    label.appendChild(line);
    row.append(toggle, label);

    const collapse = document.createElement("div");
    collapse.className = `mdprv-lib-collapse${open ? " is-open" : ""}`;
    const children = document.createElement("ul");
    children.className = "mdprv-lib-children";
    children.id = panelId;
    children.setAttribute("role", "list");
    children.setAttribute("aria-hidden", open ? "false" : "true");
    if (!open) {
      children.setAttribute("inert", "");
    }
    for (const item of group.items) {
      children.appendChild(makeItem(item));
    }
    collapse.appendChild(children);
    node.append(row, collapse);

    toggle.addEventListener("click", () => {
      applyOpen(node, !node.classList.contains("is-open"));
    });

    return node;
  }

  /** Expand the group that owns the current document once per page load. */
  function revealCurrent(): void {
    if (current === "" || revealedSlug === current) {
      return;
    }
    revealedSlug = current;
    const entry = docEntries().find((child) => child.getAttribute("data-slug") === current);
    const node = entry?.closest<HTMLElement>("[data-mdprv-lib-group-id]");
    if (!entry || !node) {
      return;
    }
    applyOpen(node, true);
    try {
      entry.querySelector<HTMLElement>(".mdprv-lib-card")?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    } catch {
      /* scrollIntoView unavailable */
    }
  }

  function render(next: SlugInfo[]): void {
    const active = document.activeElement;
    const focusedEntry =
      active instanceof HTMLElement && list.contains(active)
        ? active.closest<HTMLElement>("[data-slug]")
        : null;
    const focusedSlug = focusedEntry?.getAttribute("data-slug") ?? null;
    const focusedClose = active instanceof HTMLElement && active.classList.contains("mdprv-history-close");

    items = next.filter(isSlugInfo).filter((item) => item.slug !== "");
    const groups = groupLibrary(items);
    const fragment = document.createDocumentFragment();
    for (const group of groups) {
      fragment.appendChild(makeGroup(group));
    }

    list.textContent = "";
    list.appendChild(fragment);

    if (countElement) {
      countElement.textContent = plural(items.length, "doc", "docs");
    }

    revealCurrent();

    if (pendingFocus !== null) {
      focusPending();
      return;
    }
    if (focusedSlug !== null) {
      const entry = docEntries().find((child) => child.getAttribute("data-slug") === focusedSlug);
      const target = focusedClose
        ? entry?.querySelector<HTMLElement>(".mdprv-history-close")
        : entry?.querySelector<HTMLElement>(".mdprv-lib-card");
      target?.focus();
    }
  }

  on("snapshot", (data) => {
    render(data.slugs);
  });

  on("slugs", (data) => {
    render(data);
  });
}

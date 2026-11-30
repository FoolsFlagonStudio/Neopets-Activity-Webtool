import {
  ALL_CARDS_URL,
  CARDS_PER_GROUP,
  CARD_IDS,
  NEODECK_STORAGE_KEY,
  RARITY_COLORS,
  TOTAL_CARDS,
  cardImageUrl,
  cardName,
  cardRarity,
  emptyNeoDeckStore,
  myCardsUrl,
  unknownNameCount,
} from "../data/neodeck";
import { STALE_AFTER_MS, normalizeName } from "../data/stamps";
import type { NeoDeckStore } from "../types/neodeck";

type Filter = "all" | "missing" | "owned" | "dupes";

let deck: NeoDeckStore = emptyNeoDeckStore();
let filter: Filter = "all";
let search = "";
const expanded = new Set<number>(); // group index
let listener: ((c: Record<string, chrome.storage.StorageChange>, a: string) => void) | null = null;

/* ---------------- helpers ---------------- */

type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.className = v;
    else el.setAttribute(k, v);
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return el;
}

function link(text: string, url: string, cls = ""): HTMLAnchorElement {
  const a = h("a", { href: url, class: cls }, text);
  a.addEventListener("click", (e) => {
    e.preventDefault();
    chrome.tabs.create({ url });
  });
  return a;
}

function ago(ts: number): string {
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

const synced = () => deck.syncedAt > 0;
const countOf = (id: number) => deck.owned[String(id)] ?? 0;

function matches(id: number): boolean {
  const c = countOf(id);
  if (filter === "missing" && (c > 0 || !synced())) return false;
  if (filter === "owned" && c === 0) return false;
  if (filter === "dupes" && c < 2) return false;
  if (!search) return true;
  const name = cardName(id, deck);
  return String(id) === search || (!!name && normalizeName(name).includes(search));
}

/* ---------------- render ---------------- */

function renderSummary(): HTMLElement {
  const ids = Object.keys(deck.owned);
  const unique = ids.length;
  const total = ids.reduce((n, id) => n + deck.owned[id], 0);
  const dupes = total - unique;

  const tile = (value: string, label: string) =>
    h(
      "div",
      { class: "col-4" },
      h(
        "div",
        { class: "stat-tile" },
        h("div", { class: "stat-value" }, value),
        h("div", { class: "stat-label" }, label)
      )
    );

  return h(
    "div",
    { class: "row g-2 mb-2" },
    tile(synced() ? `${unique} / ${TOTAL_CARDS}` : `- / ${TOTAL_CARDS}`, "Unique cards"),
    tile(synced() ? String(total) : "-", "Cards in deck"),
    tile(synced() ? String(dupes) : "-", "Duplicates")
  );
}

function renderSync(): HTMLElement {
  const unknown = unknownNameCount(deck);
  const stale = synced() && Date.now() - deck.syncedAt > STALE_AFTER_MS;

  const rows: HTMLElement[] = [];
  if (!synced() || stale) {
    const btn = h("button", { class: "btn btn-sm btn-primary" }, synced() ? "Re-sync" : "Open My Cards");
    btn.addEventListener("click", () => chrome.tabs.create({ url: myCardsUrl() }));
    rows.push(
      h(
        "div",
        { class: "d-flex justify-content-between align-items-center gap-2" },
        h(
          "div",
          { class: "small" },
          h("strong", {}, synced() ? `Last synced ${ago(deck.syncedAt)}` : "NeoDeck not synced yet"),
          h("div", { class: "text-muted" }, "Opening your NeoDeck cards page records it - nothing loads in the background.")
        ),
        btn
      )
    );
  } else {
    rows.push(
      h(
        "p",
        { class: "small text-muted mb-0" },
        `Synced ${ago(deck.syncedAt)}. Re-syncs whenever you open `,
        link("My Cards", myCardsUrl()),
        "."
      )
    );
  }

  if (unknown > 0) {
    rows.push(
      h(
        "p",
        { class: "small mb-0 mt-1" },
        `${unknown} card names unknown - browse the `,
        link("All Cards", ALL_CARDS_URL),
        " pages once to fill them in (needed to spot those cards in shops)."
      )
    );
  }

  return h("div", { class: !synced() || stale || unknown ? "album-sync-box" : "" }, ...rows);
}

function renderCard(id: number): HTMLElement {
  const c = countOf(id);
  const name = cardName(id, deck);
  const rarity = cardRarity(id);
  const state = !synced() && c === 0 ? "unknown" : c > 0 ? "owned" : "missing";

  const cell = h("div", {
    class: `deck-card ${state}`,
    title: `#${id} ${name ?? "(name unknown)"}${rarity ? ` - ${rarity}` : ""}${c > 1 ? ` - x${c}` : ""}`,
  });
  if (rarity) {
    cell.append(h("span", { class: "deck-rarity", style: `background:${RARITY_COLORS[rarity]}` }));
  }
  cell.append(h("img", { src: cardImageUrl(id), alt: name ?? `#${id}`, loading: "lazy" }));
  if (c > 1) cell.append(h("span", { class: "deck-count" }, `x${c}`));
  return cell;
}

function renderMissing(ids: number[]): HTMLElement | null {
  if (!synced()) return null;
  const missing = ids.filter((id) => countOf(id) === 0);
  if (!missing.length) return null;

  const list = h("ul", { class: "list-unstyled mb-0 album-missing" });
  for (const id of missing) {
    const name = cardName(id, deck);
    const q = name ? encodeURIComponent(name) : "";
    list.append(
      h(
        "li",
        { class: "album-missing-row" },
        h("span", { class: "album-pos" }, `#${id}`),
        h("span", { class: "album-missing-name" }, name ?? "(name unknown)"),
        name
          ? h(
              "span",
              { class: "album-links" },
              link("SW", `https://www.neopets.com/shops/wizard.phtml?string=${q}`),
              link("TP", `https://www.neopets.com/island/tradingpost.phtml?type=browse&criteria=item_exact&search_string=${q}`),
              link("JN", `https://items.jellyneo.net/search/?name=${q}&name_type=3`)
            )
          : null
      )
    );
  }
  return list;
}

function renderGroup(g: number, ids: number[]): HTMLElement {
  const owned = ids.filter((id) => countOf(id) > 0).length;
  const first = ids[0];
  const last = ids[ids.length - 1];
  const pct = Math.round((owned / ids.length) * 100);
  const complete = synced() && owned === ids.length;

  const header = h(
    "button",
    { class: "album-row-header" },
    h("span", { class: "album-name" }, `Cards ${first}-${last}`),
    h(
      "span",
      { class: "album-progress" },
      h("span", { class: "album-bar" }, h("span", { style: `width:${synced() ? pct : 0}%` })),
      h("span", { class: "album-count" }, synced() ? `${owned}/${ids.length}` : `-/${ids.length}`)
    )
  );
  header.addEventListener("click", () => {
    if (expanded.has(g)) expanded.delete(g);
    else expanded.add(g);
    render();
  });

  const row = h("div", { class: `album-row ${complete ? "complete" : ""}` }, header);
  if (expanded.has(g)) {
    const grid = h("div", { class: "deck-grid" }, ...ids.map(renderCard));
    row.append(h("div", { class: "album-detail" }, grid, renderMissing(ids)));
  }
  return row;
}

function render(): void {
  const summary = document.getElementById("deck-summary");
  const sync = document.getElementById("deck-sync");
  const list = document.getElementById("deck-list");
  if (!summary || !sync || !list) return;

  summary.replaceChildren(renderSummary());
  sync.replaceChildren(renderSync());

  const groups: HTMLElement[] = [];
  for (let start = 0; start < CARD_IDS.length; start += CARDS_PER_GROUP) {
    const g = start / CARDS_PER_GROUP;
    const all = CARD_IDS.slice(start, start + CARDS_PER_GROUP);
    const shown = all.filter(matches);
    if (!shown.length) continue;
    const filtering = filter !== "all" || !!search;
    if (filtering) expanded.add(g);
    groups.push(renderGroup(g, filtering ? shown : all));
  }

  list.replaceChildren(
    ...(groups.length ? groups : [h("p", { class: "small text-muted text-center py-3" }, "No cards match.")]),
    h(
      "p",
      { class: "small text-muted text-center mt-2 mb-0" },
      "Card list from the TCG Album Helper userscript; missing names are learned from the site."
    )
  );
}

export function initNeoDeckView(): void {
  const searchEl = document.getElementById("deck-search") as HTMLInputElement | null;
  const filterEl = document.getElementById("deck-filter") as HTMLSelectElement | null;

  searchEl?.addEventListener("input", () => {
    search = normalizeName(searchEl.value).replace(/^#/, "");
    if (!search) expanded.clear();
    render();
  });
  filterEl?.addEventListener("change", () => {
    filter = filterEl.value as Filter;
    if (filter === "all") expanded.clear();
    render();
  });

  if (!listener) {
    listener = (changes, area) => {
      if (area !== "local" || !changes[NEODECK_STORAGE_KEY]) return;
      deck = { ...emptyNeoDeckStore(), ...(changes[NEODECK_STORAGE_KEY].newValue as NeoDeckStore) };
      if (document.getElementById("deck-list")) render();
    };
    chrome.storage.onChanged.addListener(listener);
  }

  chrome.storage.local.get([NEODECK_STORAGE_KEY], (r) => {
    deck = { ...emptyNeoDeckStore(), ...(r[NEODECK_STORAGE_KEY] as NeoDeckStore | undefined) };
    render();
  });
}

/**
 * Album item highlighter (cosmetic, read-only).
 *
 * On shops, user shops, auctions, the Trading Post, Shop Wizard, inventory
 * and SDB, marks any stamp-album item with a badge:
 *   - "Need"        - its album slot is empty
 *   - "In album"    - already in your album
 *   - "Sync page"   - that album page hasn't been synced yet (links to it)
 *
 * Items are matched by data-name attributes, exact item-name text, or the
 * item image filename. Nothing is clicked or fetched.
 */
import {
  STAMP_STORAGE_KEY,
  albumUrl,
  buildAlbumIndex,
  imgKey,
  normalizeName,
  ownershipOf,
} from "../../data/stamps";
import type { AlbumItemInfo, StampAdded, StampAlbumStore } from "../../types/stamps";
import type { NeoDeckStore } from "../../types/neodeck";
import {
  CARD_IDS,
  NEODECK_STORAGE_KEY,
  cardName,
  myCardsUrl,
} from "../../data/neodeck";

const PATHS = [
  /^\/objects\.phtml/, // NPC shops
  /^\/browseshop\.phtml/, // user shops
  /^\/market\.phtml/, // own shop, wizard (legacy)
  /^\/shops\/wizard\.phtml/,
  /^\/auctions\.phtml/,
  /^\/genie\.phtml/,
  /^\/island\/tradingpost\.phtml/,
  /^\/inventory\.phtml/,
  /^\/safetydeposit\.phtml/,
  /^\/hiddentower938\.phtml/,
  /^\/winter\/igloo2?\.phtml/,
  /^\/gallery\/index\.phtml/,
];

const DONE_ATTR = "data-nat-album";
const SKIP_ATTR = "data-nat-album-skip";
const ADDED_PATTERN = /You have added\s+(.+?)\s+into your Stamp Album/i;
const STYLE_ID = "nat-album-style";

/** Elements whose text we consider as a possible item name. */
const NAME_TAGS = new Set(["B", "STRONG", "A", "TD", "P", "SPAN", "DIV", "LI", "FONT", "H3", "H4"]);

let store: StampAlbumStore | undefined;
let index: ReturnType<typeof buildAlbumIndex> | null = null;
let deck: NeoDeckStore | undefined;
let cardsByName = new Map<string, AlbumItemInfo>();
/** Normalised names of every card in the deck (all known after a sync). */
let ownedCardNames = new Set<string>();

/** The Collectable Card Shop: everything sold there is a NeoDeck card. */
function onCardShop(): boolean {
  return (
    location.pathname === "/objects.phtml" &&
    new URLSearchParams(location.search).get("obj_type") === "8"
  );
}

/**
 * A card we can't identify by name (blank in the reference). We still know
 * whether it's owned: every owned card's name is known from the deck sync.
 */
function unnamedCard(name: string): AlbumItemInfo {
  return { kind: "card", pageId: 0, pageName: "NeoDeck", position: 0, name, img: "", rarity: null };
}

/** NeoDeck cards by name (reference + names learned from the site). */
function buildCardIndex(): Map<string, AlbumItemInfo> {
  ownedCardNames = new Set(
    Object.keys(deck?.owned ?? {})
      .map((id) => cardName(Number(id), deck))
      .filter((n): n is string => !!n)
      .map(normalizeName)
  );
  const map = new Map<string, AlbumItemInfo>();
  for (const id of CARD_IDS) {
    const name = cardName(id, deck);
    if (!name) continue;
    const key = normalizeName(name);
    if (!map.has(key)) {
      map.set(key, { kind: "card", pageId: 0, pageName: "NeoDeck", position: id, name, img: "", rarity: null });
    }
  }
  return map;
}

function lookupByName(name: string): AlbumItemInfo | undefined {
  const key = normalizeName(name);
  return index?.byName.get(key) ?? cardsByName.get(key);
}

function stateOf(info: AlbumItemInfo): ReturnType<typeof ownershipOf> {
  if (info.kind !== "card") return ownershipOf(info, store);
  if (info.position === 0) {
    if (ownedCardNames.has(normalizeName(info.name))) return "owned";
    return deck && deck.syncedAt > 0 ? "missing" : "unsynced";
  }
  if (deck?.owned[String(info.position)]) return "owned";
  return deck && deck.syncedAt > 0 ? "missing" : "unsynced";
}
let loading: Promise<void> | null = null;
let scheduled = false;
let watching = false;
const reportedAdds = new Set<string>();

function onSupportedPage(): boolean {
  return PATHS.some((re) => re.test(location.pathname));
}

function load(): Promise<void> {
  loading ??= new Promise((resolve) => {
    chrome.storage.local.get([STAMP_STORAGE_KEY, NEODECK_STORAGE_KEY], (r) => {
      store = r[STAMP_STORAGE_KEY] as StampAlbumStore | undefined;
      deck = r[NEODECK_STORAGE_KEY] as NeoDeckStore | undefined;
      index = buildAlbumIndex(store);
      cardsByName = buildCardIndex();
      resolve();
    });
  });

  // Album changed (e.g. a stamp was just added): refresh badges in place.
  if (!watching) {
    watching = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (!changes[STAMP_STORAGE_KEY] && !changes[NEODECK_STORAGE_KEY]) return;
      if (changes[STAMP_STORAGE_KEY]) {
        store = changes[STAMP_STORAGE_KEY].newValue as StampAlbumStore | undefined;
        index = buildAlbumIndex(store);
      }
      if (changes[NEODECK_STORAGE_KEY]) {
        deck = changes[NEODECK_STORAGE_KEY].newValue as NeoDeckStore | undefined;
        cardsByName = buildCardIndex();
      }
      clearBadges();
      scan();
    });
  }
  return loading;
}

function clearBadges(): void {
  document.querySelectorAll(".nat-album-badge").forEach((b) => b.remove());
  document
    .querySelectorAll(".nat-album-outline-need")
    .forEach((el) => el.classList.remove("nat-album-outline-need"));
  for (const attr of [DONE_ATTR, DONE_ATTR + "-seen"]) {
    document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
  }
}

/** Text of an element without any of our own badges in it. */
function textWithoutBadges(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll(".nat-album-badge").forEach((b) => b.remove());
  return (clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Inventory "Success! You have added X into your Stamp Album!" popup:
 * mark X as owned straight away, and keep badges out of the popup.
 */
function detectAlbumAdd(root: Element): void {
  if (!index) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!/You have added/i.test(node.nodeValue ?? "")) continue;

    // The sentence spans several nodes (<b>Name</b>), so read the
    // smallest ancestor that contains all of it.
    let box: Element | null = node.parentElement;
    for (let i = 0; box && i < 4 && !ADDED_PATTERN.test(textWithoutBadges(box)); i++) {
      box = box.parentElement;
    }
    if (!box) continue;
    const m = textWithoutBadges(box).match(ADDED_PATTERN);
    if (!m) continue;

    // Whole popup (up to the one holding "View Album") is off-limits for badges.
    let popup: Element = box;
    for (let i = 0; i < 6 && popup.parentElement && !/View Album/i.test(popup.textContent ?? ""); i++) {
      popup = popup.parentElement;
    }
    popup.setAttribute(SKIP_ATTR, "1");
    popup.querySelectorAll(".nat-album-badge").forEach((b) => b.remove());
    popup
      .querySelectorAll(".nat-album-outline-need")
      .forEach((el) => el.classList.remove("nat-album-outline-need"));

    const name = m[1].trim();
    const info = index.byName.get(normalizeName(name));
    if (!info || reportedAdds.has(info.name)) continue;
    reportedAdds.add(info.name);

    const added: StampAdded = {
      pageId: info.pageId,
      position: info.position,
      name: info.name,
      img: info.img,
    };
    console.log("[NAT] Stamp added to album", added);
    chrome.runtime.sendMessage({ type: "STAMPS_MARK_OWNED", payload: added });
  }
}

function skipped(el: Element): boolean {
  return !!el.closest(`[${SKIP_ATTR}]`);
}

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .nat-album-badge{display:inline-block;margin:2px 4px;padding:1px 6px;border-radius:999px;
      font:600 10px/1.5 Verdana,Arial,sans-serif;white-space:nowrap;vertical-align:middle;text-decoration:none!important}
    .nat-album-need{background:#7c3aed;color:#fff!important}
    .nat-album-have{background:#e5e7eb;color:#4b5563!important}
    .nat-album-unsynced{background:#dbeafe;color:#1e40af!important}
    .nat-album-outline-need{outline:3px solid #7c3aed;outline-offset:2px;border-radius:4px}
  `;
  document.head.appendChild(style);
}

function makeBadge(info: AlbumItemInfo): HTMLElement {
  const el = buildBadge(info);
  el.dataset.natItem = normalizeName(info.name);
  return el;
}

function buildCardBadge(info: AlbumItemInfo): HTMLElement {
  const state = stateOf(info);
  if (state === "unsynced") {
    const a = document.createElement("a");
    a.className = "nat-album-badge nat-album-unsynced";
    a.href = myCardsUrl();
    a.target = "_blank";
    a.textContent = "NeoDeck: sync cards";
    a.title = `NeoDeck card #${info.position}. Open your NeoDeck cards page once so the extension knows whether you have it.`;
    return a;
  }
  const num = info.position ? ` #${info.position}` : "";
  const span = document.createElement("span");
  span.className = `nat-album-badge nat-album-${state === "missing" ? "need" : "have"}`;
  span.textContent = state === "missing" ? `Need · NeoDeck${num}` : "In NeoDeck";
  span.title =
    state === "missing"
      ? `Missing from your NeoDeck${num ? `: card${num}` : ""}`
      : `Already in your NeoDeck${num ? ` (card${num})` : ""}`;
  return span;
}

function buildBadge(info: AlbumItemInfo): HTMLElement {
  if (info.kind === "card") return buildCardBadge(info);
  const state = ownershipOf(info, store);
  const where = `${info.pageName} #${info.position}`;

  if (state === "unsynced") {
    const a = document.createElement("a");
    a.className = "nat-album-badge nat-album-unsynced";
    a.href = albumUrl(info.pageId);
    a.target = "_blank";
    a.textContent = `Album: sync ${info.pageName}`;
    a.title = `This is a ${where} album item. Open that album page once so the extension knows whether you have it.`;
    return a;
  }

  const span = document.createElement("span");
  span.className = `nat-album-badge nat-album-${state === "missing" ? "need" : "have"}`;
  span.textContent = state === "missing" ? `Need · ${where}` : "In album";
  span.title =
    state === "missing"
      ? `Missing from your stamp album: ${where}`
      : `Already in your stamp album (${where})`;
  return span;
}

/** The "card" an item lives in, so one item only gets one badge. */
function containerOf(el: Element): Element {
  return el.closest(".shop-item, li, td, tr") ?? el.parentElement ?? el;
}

function claim(el: Element): boolean {
  const box = containerOf(el);
  if (box.hasAttribute(DONE_ATTR)) return false;
  box.setAttribute(DONE_ATTR, "1");
  return true;
}

function outlineIfNeeded(info: AlbumItemInfo, el: Element): void {
  if (stateOf(info) === "missing") {
    el.classList.add("nat-album-outline-need");
  }
}

function scan(): void {
  if (!index) return;
  const root = document.querySelector("td.content") ?? document.body;
  detectAlbumAdd(document.body); // popups can live outside td.content
  const { byName, byImg } = index;

  // 1) data-name attributes (new NPC shop layout)
  for (const el of root.querySelectorAll<HTMLElement>("[data-name]")) {
    if (el.hasAttribute(DONE_ATTR + "-seen") || skipped(el)) continue;
    el.setAttribute(DONE_ATTR + "-seen", "1");
    const itemName = (el.dataset.name ?? "").trim();
    const info =
      lookupByName(itemName) ?? (onCardShop() && itemName ? unnamedCard(itemName) : undefined);
    if (!info) continue;
    outlineIfNeeded(info, el);
    if (!claim(el)) continue;
    const card = el.closest(".shop-item");
    const nameEl = card?.querySelector("p.item-name") ?? el;
    nameEl.insertAdjacentElement("afterend", makeBadge(info));
  }

  // 2) exact item-name text
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const hits: [Element, AlbumItemInfo][] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? "";
    if (text.length < 4 || text.length > 80) continue;
    const parent = node.parentElement;
    if (!parent || !NAME_TAGS.has(parent.tagName)) continue;
    if (parent.closest(".nat-album-badge, script, style, select, option") || skipped(parent)) continue;
    const info = lookupByName(text);
    if (info) hits.push([parent, info]);
  }
  for (const [el, info] of hits) {
    if (!claim(el)) continue;
    el.insertAdjacentElement("afterend", makeBadge(info));
  }

  // 3) item images
  for (const img of root.querySelectorAll<HTMLImageElement>('img[src*="/items/"]')) {
    if (img.hasAttribute(DONE_ATTR + "-seen") || skipped(img)) continue;
    img.setAttribute(DONE_ATTR + "-seen", "1");
    const info = byImg.get(imgKey(img.getAttribute("src") ?? ""));
    if (!info) continue;
    outlineIfNeeded(info, img);
    // Same item already badged by name elsewhere in this row (e.g. auctions)?
    const row = img.closest("tr");
    const key = normalizeName(info.name);
    if (row && [...row.querySelectorAll<HTMLElement>(".nat-album-badge")].some((b) => b.dataset.natItem === key)) continue;
    if (!claim(img)) continue; // name badge already added for this card
    img.insertAdjacentElement("afterend", makeBadge(info));
  }
}

/** Called from the observer on every DOM mutation; debounced. */
export function applyStampHighlights(): void {
  if (!onSupportedPage() || scheduled) return;
  scheduled = true;
  setTimeout(async () => {
    await load();
    injectStyles();
    scan();
    scheduled = false;
  }, 250);
}

/**
 * Restock highlight (cosmetic, read-only).
 *
 * In a Neopets NPC shop, items that are on itemdb's "best items to buy" list
 * for that shop get a green ring, with a hover tooltip saying which list and
 * how fresh it is. Lists are learned when the user browses itemdb's restock
 * pages (see src/content/itemdb.ts); sections older than 24h are ignored.
 *
 * No prices are shown or stored.
 */
import { getShopByTypeId } from "../../data/shops";
import { RESTOCK_LIST_FRESH_MS, RESTOCK_LIST_KEY } from "../../types/restock";
import type { RestockList, RestockListStore } from "../../types/restock";
import type { ShopDefinition } from "../../types/restock";

const PROCESSED_ATTR = "data-nat-restock";
const HIT_CLASS = "nat-restock-hit";

interface Hit {
  section: string;
  updatedAt: number;
}

let store: RestockListStore | null = null;
let loading: Promise<void> | null = null;
let watching = false;
let overlayInitialized = false;

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function currentShop(): ShopDefinition | undefined {
  if (!location.pathname.includes("/objects.phtml")) return undefined;
  const params = new URLSearchParams(location.search);
  if (params.get("type") !== "shop") return undefined;
  const typeId = parseInt(params.get("obj_type") ?? "", 10);
  return Number.isNaN(typeId) ? undefined : getShopByTypeId(typeId);
}

function loadStore(): Promise<void> {
  loading ??= new Promise((resolve) => {
    chrome.storage.local.get([RESTOCK_LIST_KEY], (r) => {
      store = (r[RESTOCK_LIST_KEY] as RestockListStore) ?? {};
      resolve();
    });
  });

  // List refreshed in another tab: re-highlight in place.
  if (!watching) {
    watching = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[RESTOCK_LIST_KEY]) return;
      store = (changes[RESTOCK_LIST_KEY].newValue as RestockListStore) ?? {};
      for (const card of document.querySelectorAll(`[${PROCESSED_ATTR}]`)) {
        card.removeAttribute(PROCESSED_ATTR);
        card.classList.remove(HIT_CLASS);
        card.removeAttribute("data-nat-tip");
      }
      applyShopOverlay();
    });
  }
  return loading;
}

/** Fresh names for this shop → which section they came from. */
function freshHits(list: RestockList | undefined): Map<string, Hit> {
  const hits = new Map<string, Hit>();
  const now = Date.now();
  for (const [section, data] of Object.entries(list?.sections ?? {})) {
    if (now - data.updatedAt > RESTOCK_LIST_FRESH_MS) continue;
    for (const name of data.names) {
      hits.set(normalizeName(name), { section, updatedAt: data.updatedAt });
    }
  }
  return hits;
}

function ago(ts: number): string {
  const minutes = Math.floor((Date.now() - ts) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

function injectStyles(): void {
  if (document.getElementById("nat-restock-styles")) return;
  const style = document.createElement("style");
  style.id = "nat-restock-styles";
  style.textContent = `
    .shop-item.${HIT_CLASS} { position: relative; }
    /* Green replaces the album's purple "Need" outline (the Need badge still shows). */
    .shop-item.${HIT_CLASS} .nat-album-outline-need {
      outline: none !important;
    }
    .shop-item.${HIT_CLASS} .item-img.item-img {
      outline: 3px solid #22c55e !important;
      outline-offset: 2px;
      box-shadow: none;
      border-radius: 6px;
    }
    .shop-item.${HIT_CLASS}:hover::after {
      content: attr(data-nat-tip);
      position: absolute;
      left: 50%;
      bottom: calc(100% + 4px);
      transform: translateX(-50%);
      z-index: 50;
      padding: 4px 8px;
      border-radius: 6px;
      background: #14532d;
      color: #fff;
      font: 600 11px/1.4 Verdana, Arial, sans-serif;
      width: max-content;
      max-width: 170px;
      white-space: pre-line;
      text-align: center;
      pointer-events: none;
      box-shadow: 0 2px 6px rgba(0,0,0,.25);
    }
  `;
  document.head.appendChild(style);
}

// Neopets shop layout:
//   <div class="shop-item">
//     <div class="item-img" data-name="Lime Snow Puff" data-price="418" ...></div>
//     <p class="item-name"><b>Lime Snow Puff</b></p> ...
function extractItemName(card: HTMLElement): string | null {
  const imgDiv = card.querySelector<HTMLElement>(".item-img");
  if (imgDiv?.dataset.name) return imgDiv.dataset.name;
  const bold = card.querySelector<HTMLElement>("p.item-name b, p.item-name strong");
  return bold?.textContent?.trim() || null;
}

export async function applyShopOverlay(): Promise<void> {
  const shop = currentShop();
  if (!shop) return;

  await loadStore();
  injectStyles();
  overlayInitialized = true;

  const hits = freshHits(store?.[shop.itemdbSlug]);

  for (const card of document.querySelectorAll<HTMLElement>(".shop-item")) {
    if (card.hasAttribute(PROCESSED_ATTR)) continue;
    card.setAttribute(PROCESSED_ATTR, "1");

    const name = extractItemName(card);
    const hit = name ? hits.get(normalizeName(name)) : undefined;
    if (!hit) continue;

    card.classList.add(HIT_CLASS);
    card.setAttribute(
      "data-nat-tip",
      `On itemdb's best-to-buy list\n${hit.section.replace(/^Rarity\s*/i, "")} · updated ${ago(hit.updatedAt)}`
    );
  }
}

// Lightweight re-apply called on DOM mutations; only works when new cards appear.
export function reapplyShopOverlay(): void {
  if (!overlayInitialized) return;
  if (!document.querySelector(`.shop-item:not([${PROCESSED_ATTR}])`)) return;
  applyShopOverlay();
}

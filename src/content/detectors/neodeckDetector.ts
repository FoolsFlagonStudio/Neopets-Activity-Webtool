/**
 * NeoDeck detector (read-only).
 *
 * - Own "My Cards" page (/games/neodeck/index.phtml?show=cards): records
 *   which cards are in the deck and how many of each.
 * - Any NeoDeck page that shows cards (e.g. All Cards / spoiler.phtml):
 *   learns card names, filling blanks in the bundled reference.
 * - Random event "The Collectable Card 'X' has magically found its way
 *   into your NeoDeck!" anywhere on the site: marks X as owned.
 *
 * Nothing is fetched or clicked.
 */
import {
  CARD_IDS,
  NEODECK_STORAGE_KEY,
  cardName,
} from "../../data/neodeck";
import { normalizeName } from "../../data/stamps";
import type { NeoDeckStore, NeoDeckSync } from "../../types/neodeck";

const CARD_IMG = /tradingcards\/med_(\d+)\.gif/i;
const EVENT_PATTERN =
  /Collectable Card\s+['"‘’](.+?)['"‘’]\s+has magically found its way into your NeoDeck/i;

let syncedThisPage = false;
let eventHandled = false;
let eventScheduled = false;

/* ---------------- helpers ---------------- */

function currentUser(): string | null {
  const link = document.querySelector<HTMLAnchorElement>(
    'td.user a[href*="userlookup.phtml?user="], .nav-profile-dropdown-text a[href*="userlookup.phtml?user="]'
  );
  const m = link?.getAttribute("href")?.match(/user=([^&]+)/);
  return m ? decodeURIComponent(m[1]).toLowerCase() : null;
}

function isOwnDeck(params: URLSearchParams): boolean {
  const owner = (params.get("owner") ?? "").trim().toLowerCase();
  if (!owner) return true;
  const me = currentUser();
  return me !== null && owner === me;
}

interface ParsedCard {
  id: string;
  name: string;
  count: number | null;
}

function parseCards(): ParsedCard[] {
  const root = document.querySelector("td.content") ?? document.body;
  const out: ParsedCard[] = [];
  for (const img of root.querySelectorAll<HTMLImageElement>("img")) {
    const m = (img.getAttribute("src") ?? "").match(CARD_IMG);
    if (!m) continue;

    // Name: the link wrapping the image ("<img><br><b>Name</b>"), else the next <b>.
    const link = img.closest("a");
    let name = (link?.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!name) {
      const b = img.parentElement?.querySelector("b");
      name = (b?.textContent ?? "").trim();
    }

    // Count: second row of the card's own little table ("<b>3</b> | remove one").
    let count: number | null = null;
    const cardTable = img.closest("table");
    const countCell = cardTable?.rows?.[1]?.cells?.[0];
    const n = parseInt(countCell?.textContent ?? "", 10);
    if (Number.isFinite(n)) count = n;

    out.push({ id: m[1], name, count });
  }
  return out;
}

/**
 * All Cards (spoiler.phtml) is a plain table:
 *   <tr><td><b>ID</b></td><td>Name</td><td>Species</td><td>rarity img</td><td>sm_ID.gif</td></tr>
 */
function parseSpoilerTable(): Record<string, string> {
  const names: Record<string, string> = {};
  const root = document.querySelector("td.content") ?? document.body;
  for (const row of root.querySelectorAll<HTMLTableRowElement>("tr")) {
    const cells = row.cells;
    if (cells.length < 5) continue;
    const id = parseInt((cells[0].textContent ?? "").trim(), 10);
    const name = (cells[1].textContent ?? "").replace(/\s+/g, " ").trim();
    // Make sure it's a card row: the picture cell links to showCard(ID).
    const pic = cells[cells.length - 1].querySelector("a")?.getAttribute("href") ?? "";
    if (!Number.isFinite(id) || !name || !new RegExp(`showCard\\s*\\(\\s*${id}\\s*\\)`).test(pic)) continue;
    names[String(id)] = name;
  }
  return names;
}

/** Pagination links on the My Cards page mean we're only seeing part of the deck. */
function isPaginated(): boolean {
  const root = document.querySelector("td.content") ?? document.body;
  return [...root.querySelectorAll<HTMLAnchorElement>("a[href]")].some((a) => {
    const href = a.getAttribute("href") ?? "";
    return /show=cards/.test(href) && /[?&](page|start|offset|p)=\d/.test(href);
  });
}

/* ---------------- deck + names ---------------- */

function syncPage(): void {
  if (syncedThisPage) return;
  if (!location.pathname.startsWith("/games/neodeck/")) return;

  if (location.pathname === "/games/neodeck/spoiler.phtml") {
    const names = parseSpoilerTable();
    if (!Object.keys(names).length) return;
    syncedThisPage = true;
    chrome.runtime.sendMessage({ type: "NEODECK_LEARN_NAMES", payload: names });
    return;
  }

  const cards = parseCards();
  if (!cards.length) return;
  syncedThisPage = true;

  const names: Record<string, string> = {};
  for (const c of cards) if (c.name) names[c.id] = c.name;

  const params = new URLSearchParams(location.search);
  const onMyCards =
    location.pathname === "/games/neodeck/index.phtml" &&
    params.get("show") === "cards" &&
    isOwnDeck(params);

  if (onMyCards) {
    const owned: Record<string, number> = {};
    for (const c of cards) owned[c.id] = c.count ?? 1;
    const payload: NeoDeckSync = { owned, names, complete: !isPaginated() };
    chrome.runtime.sendMessage({ type: "NEODECK_SYNC", payload });
  } else {
    chrome.runtime.sendMessage({ type: "NEODECK_LEARN_NAMES", payload: names });
  }
}

/* ---------------- random event ---------------- */

function handleRandomEvent(): void {
  if (eventHandled || eventScheduled) return;
  eventScheduled = true;
  setTimeout(() => {
    eventScheduled = false;
    if (eventHandled) return;
    const text = document.body?.textContent ?? "";
    if (!/found its way into your NeoDeck/i.test(text)) return;
    const m = text.match(EVENT_PATTERN);
    if (!m) return;
    eventHandled = true;

    const wanted = normalizeName(m[1]);
    chrome.storage.local.get([NEODECK_STORAGE_KEY], (r) => {
      const store = r[NEODECK_STORAGE_KEY] as NeoDeckStore | undefined;
      const id = CARD_IDS.find((cid) => {
        const n = cardName(cid, store);
        return n !== null && normalizeName(n) === wanted;
      });
      if (id === undefined) {
        console.warn("[NAT] NeoDeck event card not recognised:", m[1]);
        return;
      }
      chrome.runtime.sendMessage({ type: "NEODECK_MARK_OWNED", payload: { id, name: m[1] } });
    });
  }, 300);
}

export function detectNeoDeck(): void {
  syncPage();
  handleRandomEvent();
}

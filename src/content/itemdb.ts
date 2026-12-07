/**
 * itemdb restock list reader (passive).
 *
 * When the user browses itemdb.com.br/restock/<shop>, records the item
 * NAMES in each "Rarity ..." section of the "best items to buy" list.
 * Prices are not stored. Nothing is fetched or scrolled: lower-rarity
 * sections are picked up as itemdb lazy-loads them while the user scrolls.
 */
import type { RestockListUpdate } from "../types/restock";

const SEND_DEBOUNCE_MS = 800;

let currentSlug: string | null = null;
let seen = new Map<string, Set<string>>(); // section title → names
let lastSentSignature = "";
let timer: ReturnType<typeof setTimeout> | null = null;

/** "/restock/neopian-fresh-foods" → "neopian-fresh-foods"; other pages → null */
function slugFromPath(): string | null {
  const parts = location.pathname.split("/").filter(Boolean);
  if (parts.length !== 2 || parts[0] !== "restock") return null;
  if (parts[1] === "dashboard") return null;
  return parts[1];
}

function collect(): boolean {
  let changed = false;
  for (const heading of document.querySelectorAll("h2")) {
    const title = (heading.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!/^Rarity\b/i.test(title)) continue;

    const section = heading.parentElement;
    if (!section) continue;
    for (const link of section.querySelectorAll<HTMLAnchorElement>('a[href^="/item/"]')) {
      const name = (link.querySelector("p")?.textContent ?? "").replace(/\s+/g, " ").trim();
      if (!name) continue;
      let set = seen.get(title);
      if (!set) seen.set(title, (set = new Set()));
      if (!set.has(name)) {
        set.add(name);
        changed = true;
      }
    }
  }
  return changed;
}

function send(): void {
  if (!currentSlug || !seen.size) return;
  const sections: Record<string, string[]> = {};
  for (const [title, names] of seen) sections[title] = [...names];
  const signature = JSON.stringify([currentSlug, sections]);
  if (signature === lastSentSignature) return;
  lastSentSignature = signature;

  const payload: RestockListUpdate = { slug: currentSlug, sections };
  chrome.runtime.sendMessage({ type: "RESTOCK_LIST_UPDATE", payload });
}

function run(): void {
  const slug = slugFromPath();
  if (slug !== currentSlug) {
    // itemdb navigates between shops without a page reload.
    currentSlug = slug;
    seen = new Map();
    lastSentSignature = "";
  }
  if (!slug) return;
  if (collect()) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(send, SEND_DEBOUNCE_MS);
  }
}

run();
new MutationObserver(run).observe(document.body, { childList: true, subtree: true });

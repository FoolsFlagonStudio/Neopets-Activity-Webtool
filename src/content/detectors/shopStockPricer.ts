/**
 * Shop Stock price fill (market.phtml?type=your).
 *
 * Shows a small bar above the stock table. When the user clicks "Fill prices",
 * the price boxes on this page are filled from the Jellyneo price checker
 * results they've opened. Nothing is submitted: the user reviews the prices
 * and presses the site's own Update button.
 */
import {
  JN_PRICES_KEY,
  JN_PRICE_MAX_AGE_MS,
  normalizeItemName,
} from "../../types/jnPrices";
import type { JnPriceEntry, JnPriceStore } from "../../types/jnPrices";

const PANEL_ID = "nat-jn-pricer";
const FILLED_CLASS = "nat-jn-filled";
const MAX_PRICE = 999_999;
const CHECKER_URL = "https://items.jellyneo.net/tools/shop-stock-price-checker/";

let store: JnPriceStore | null = null;
let loading = false;
let lastSignature = "";

function onShopStockPage(): boolean {
  if (!location.pathname.startsWith("/market.phtml")) return false;
  return new URLSearchParams(location.search).get("type") === "your";
}

interface StockRow {
  input: HTMLInputElement;
  name: string;
}

function stockRows(): StockRow[] {
  const rows: StockRow[] = [];
  const form = document.getElementById("market-your-form");
  if (!form) return rows;
  for (const input of form.querySelectorAll<HTMLInputElement>('input[data-money][name^="cost_"]')) {
    let el: Element | null = input.parentElement;
    let nameEl: Element | null = null;
    while (el && el !== form && !(nameEl = el.querySelector(".market-your-item__name"))) {
      el = el.parentElement;
    }
    const name = (nameEl?.textContent ?? "").replace(/\s+/g, " ").trim();
    if (name) rows.push({ input, name });
  }
  return rows;
}

function freshEntry(name: string): JnPriceEntry | undefined {
  const e = store?.[normalizeItemName(name)];
  if (!e || Date.now() - e.seenAt > JN_PRICE_MAX_AGE_MS) return undefined;
  return e;
}

function ago(ts: number): string {
  const m = Math.floor((Date.now() - ts) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

function currentPrice(input: HTMLInputElement): number {
  return parseInt(input.value.replace(/\D/g, ""), 10) || 0;
}

function injectStyles(): void {
  if (document.getElementById("nat-jn-styles")) return;
  const style = document.createElement("style");
  style.id = "nat-jn-styles";
  style.textContent = `
    #${PANEL_ID} {
      display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px;
      margin: 10px auto; padding: 8px 12px; max-width: 900px;
      border: 2px solid #22c55e; border-radius: 10px; background: #f0fdf4;
      font: 13px/1.4 Verdana, Arial, sans-serif; color: #14532d; text-align: left;
    }
    #${PANEL_ID} .nat-jn-msg { flex: 1 1 260px; }
    #${PANEL_ID} button {
      padding: 4px 12px; border: 0; border-radius: 6px; cursor: pointer;
      background: #16a34a; color: #fff; font-weight: 700;
    }
    #${PANEL_ID} button:disabled { background: #9ca3af; cursor: default; }
    #${PANEL_ID} label { font-size: 12px; white-space: nowrap; }
    #${PANEL_ID} .nat-jn-result { flex-basis: 100%; font-size: 12px; }
    input.${FILLED_CLASS} { background: #dcfce7 !important; outline: 2px solid #22c55e; }
  `;
  document.head.appendChild(style);
}

function ensurePanel(): HTMLElement | null {
  let panel = document.getElementById(PANEL_ID);
  if (panel) return panel;
  const form = document.getElementById("market-your-form");
  if (!form?.parentElement) return null;

  panel = document.createElement("div");
  panel.id = PANEL_ID;
  panel.innerHTML = `
    <span class="nat-jn-msg"></span>
    <label><input type="checkbox" class="nat-jn-overwrite"> Replace prices already set</label>
    <button type="button" class="nat-jn-fill">Fill prices</button>
    <span class="nat-jn-result"></span>`;
  form.parentElement.insertBefore(panel, form);
  panel.querySelector(".nat-jn-fill")!.addEventListener("click", fill);
  return panel;
}

function render(): void {
  const panel = ensurePanel();
  if (!panel) return;
  const rows = stockRows();
  const priced = rows.filter((r) => freshEntry(r.name)?.price != null);
  const newest = Math.max(0, ...rows.map((r) => freshEntry(r.name)?.seenAt ?? 0));

  const signature = `${rows.length}|${priced.length}|${Math.floor((Date.now() - newest) / 60_000)}`;
  if (signature === lastSignature) return;
  lastSignature = signature;

  const msg = panel.querySelector<HTMLElement>(".nat-jn-msg")!;
  const btn = panel.querySelector<HTMLButtonElement>(".nat-jn-fill")!;
  btn.disabled = priced.length === 0;
  msg.textContent = "";

  if (priced.length) {
    msg.append(
      `Jellyneo prices for ${priced.length} of ${rows.length} items on this page (checked ${ago(newest)}). Re-run the `
    );
  } else {
    msg.append("No Jellyneo prices for this page yet. Copy this page into the ");
  }
  const link = document.createElement("a");
  link.href = CHECKER_URL;
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = "Shop Stock Price Checker";
  msg.append(link);
  msg.append(priced.length ? " to refresh." : ", then come back here.");
}

function fill(): void {
  const panel = document.getElementById(PANEL_ID);
  if (!panel) return;
  const overwrite = panel.querySelector<HTMLInputElement>(".nat-jn-overwrite")?.checked ?? false;

  let filled = 0;
  let keptOwn = 0;
  let unpriced = 0;
  let tooHigh = 0;
  let missing = 0;

  for (const { input, name } of stockRows()) {
    const entry = freshEntry(name);
    if (!entry) { missing++; continue; }
    if (entry.price == null) { unpriced++; continue; }
    if (entry.price > MAX_PRICE) { tooHigh++; continue; }
    if (currentPrice(input) > 0 && !overwrite) { keptOwn++; continue; }

    input.value = String(entry.price);
    // Lets the page re-add its commas and enable its Update button.
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.classList.add(FILLED_CLASS);
    input.title = `Jellyneo: ${entry.price.toLocaleString("en-US")} NP · checked ${ago(entry.seenAt)}`;
    filled++;
  }

  const parts = [`Filled ${filled} price${filled === 1 ? "" : "s"}.`];
  if (keptOwn) parts.push(`Kept ${keptOwn} you'd already set.`);
  if (unpriced) parts.push(`${unpriced} unpriced on Jellyneo.`);
  if (tooHigh) parts.push(`${tooHigh} over the 999,999 NP shop max.`);
  if (missing) parts.push(`${missing} not in your Jellyneo results.`);
  if (filled) parts.push("Check them, then press Update.");
  panel.querySelector<HTMLElement>(".nat-jn-result")!.textContent = parts.join(" ");
}

export function applyShopStockPricer(): void {
  if (!onShopStockPage()) return;
  if (store === null) {
    if (loading) return;
    loading = true;
    chrome.storage.local.get([JN_PRICES_KEY], (r) => {
      store = (r[JN_PRICES_KEY] as JnPriceStore) ?? {};
      injectStyles();
      render();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[JN_PRICES_KEY]) return;
      store = (changes[JN_PRICES_KEY].newValue as JnPriceStore) ?? {};
      lastSignature = "";
      render();
    });
    return;
  }
  render();
}

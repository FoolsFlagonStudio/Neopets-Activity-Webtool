import { groupedShops } from "../data/shops";
import { RESTOCK_LIST_FRESH_MS, RESTOCK_LIST_KEY } from "../types/restock";
import type { RestockList, RestockListStore } from "../types/restock";
import type { ShopDefinition } from "../types/restock";

function loadStore(): Promise<RestockListStore> {
  return new Promise((resolve) =>
    chrome.storage.local.get([RESTOCK_LIST_KEY], (r) =>
      resolve((r[RESTOCK_LIST_KEY] as RestockListStore) ?? {})
    )
  );
}

function ago(ms: number): string {
  const minutes = Math.floor((Date.now() - ms) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

interface ListState {
  kind: "none" | "fresh" | "stale";
  freshCount: number;
  newest: number;
}

function stateOf(list: RestockList | undefined): ListState {
  const sections = Object.values(list?.sections ?? {});
  if (!sections.length) return { kind: "none", freshCount: 0, newest: 0 };
  const now = Date.now();
  let freshCount = 0;
  let newest = 0;
  for (const s of sections) {
    newest = Math.max(newest, s.updatedAt);
    if (now - s.updatedAt <= RESTOCK_LIST_FRESH_MS) freshCount += s.names.length;
  }
  return { kind: freshCount ? "fresh" : "stale", freshCount, newest };
}

function shopRow(shop: ShopDefinition, list: RestockList | undefined): HTMLElement {
  const st = stateOf(list);
  const row = document.createElement("div");
  row.className = `rs-row rs-${st.kind}`;

  const name = document.createElement("a");
  name.className = "rs-name";
  name.href = `https://itemdb.com.br/restock/${shop.itemdbSlug}`;
  name.target = "_blank";
  name.rel = "noopener";
  name.textContent = shop.name;
  name.title = "Open this shop's list on itemdb";

  const status = document.createElement("span");
  status.className = "rs-status";
  if (st.kind === "fresh") {
    status.textContent = `${st.freshCount} item${st.freshCount === 1 ? "" : "s"} · ${ago(st.newest)}`;
  } else if (st.kind === "stale") {
    status.textContent = `stale · ${ago(st.newest)}`;
    status.title = "Open it on itemdb to refresh";
  } else {
    status.textContent = "no list";
  }

  const shopLink = document.createElement("a");
  shopLink.className = "rs-go";
  shopLink.href = `https://www.neopets.com/objects.phtml?type=shop&obj_type=${shop.neopetsTypeId}`;
  shopLink.target = "_blank";
  shopLink.rel = "noopener";
  shopLink.textContent = "Shop ↗";
  shopLink.title = "Open the Neopets shop";

  row.append(name, status, shopLink);
  return row;
}

function render(store: RestockListStore): void {
  const container = document.getElementById("restock-shops");
  const summary = document.getElementById("restock-summary");
  if (!container) return;
  container.innerHTML = "";

  let fresh = 0;
  let stale = 0;

  for (const [category, shops] of Object.entries(groupedShops())) {
    const details = document.createElement("details");
    details.className = "mb-2 shop-group";
    const head = document.createElement("summary");
    head.textContent = category;
    details.appendChild(head);

    let anyListed = false;
    for (const shop of shops) {
      const list = store[shop.itemdbSlug];
      const k = stateOf(list).kind;
      if (k === "fresh") fresh++;
      if (k === "stale") stale++;
      if (k !== "none") anyListed = true;
      details.appendChild(shopRow(shop, list));
    }
    details.open = anyListed; // expand categories you actually use
    container.appendChild(details);
  }

  if (summary) {
    summary.textContent =
      fresh || stale
        ? `${fresh} shop${fresh === 1 ? "" : "s"} highlighting` +
          (stale ? ` · ${stale} stale (open on itemdb to refresh)` : "")
        : "No lists yet. Pick a shop below to open it on itemdb.";
  }
}

let listening = false;

export async function initRestockPage(): Promise<void> {
  render(await loadStore());
  if (listening) return;
  listening = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[RESTOCK_LIST_KEY]) loadStore().then(render);
  });
}

import { getShopBySlug } from "../data/shops";
import { RESTOCK_LIST_KEY } from "../types/restock";
import type { RestockListStore, RestockListUpdate } from "../types/restock";

function load(): Promise<RestockListStore> {
  return new Promise((resolve) =>
    chrome.storage.local.get([RESTOCK_LIST_KEY], (r) =>
      resolve((r[RESTOCK_LIST_KEY] as RestockListStore) ?? {})
    )
  );
}

function save(store: RestockListStore): Promise<void> {
  return new Promise((resolve) =>
    chrome.storage.local.set({ [RESTOCK_LIST_KEY]: store }, () => resolve())
  );
}

let queue: Promise<unknown> = Promise.resolve();

/** Replace only the sections seen on this visit; other sections keep their data. */
export function updateRestockSections(update: RestockListUpdate): Promise<void> {
  const slug = String(update?.slug ?? "");
  if (!getShopBySlug(slug)) return Promise.resolve(); // unknown shop

  const next = queue.then(async () => {
    const store = await load();
    const list = (store[slug] ??= { sections: {} });
    const now = Date.now();
    for (const [title, names] of Object.entries(update.sections ?? {})) {
      const clean = [...new Set(
        (Array.isArray(names) ? names : [])
          .map((n) => String(n).replace(/\s+/g, " ").trim().slice(0, 100))
          .filter(Boolean)
      )].slice(0, 500);
      if (!clean.length) continue;
      list.sections[String(title).slice(0, 60)] = { names: clean, updatedAt: now };
    }
    await save(store);
  });
  queue = next.catch(() => undefined);
  return next;
}

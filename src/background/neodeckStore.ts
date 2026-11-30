import { NEODECK_STORAGE_KEY, emptyNeoDeckStore } from "../data/neodeck";
import type { NeoDeckStore, NeoDeckSync } from "../types/neodeck";

export async function loadNeoDeckStore(): Promise<NeoDeckStore> {
  return new Promise((resolve) => {
    chrome.storage.local.get([NEODECK_STORAGE_KEY], (r) => {
      resolve({ ...emptyNeoDeckStore(), ...(r[NEODECK_STORAGE_KEY] as NeoDeckStore | undefined) });
    });
  });
}

function save(store: NeoDeckStore): Promise<void> {
  return new Promise((resolve) =>
    chrome.storage.local.set({ [NEODECK_STORAGE_KEY]: store }, () => resolve())
  );
}

let queue: Promise<unknown> = Promise.resolve();

function mutate(fn: (s: NeoDeckStore) => void): Promise<void> {
  const next = queue.then(async () => {
    const store = await loadNeoDeckStore();
    fn(store);
    await save(store);
  });
  queue = next.catch(() => undefined);
  return next;
}

const validId = (k: string) => {
  const n = Number(k);
  return Number.isInteger(n) && n >= 1 && n <= 2000;
};

function mergeNames(store: NeoDeckStore, names: Record<string, string> | undefined): void {
  for (const [id, name] of Object.entries(names ?? {})) {
    const clean = String(name).replace(/\s+/g, " ").trim().slice(0, 100);
    if (validId(id) && clean) store.names[id] = clean;
  }
}

/** Own "My Cards" page. A complete page replaces the deck; a partial one merges. */
export function syncNeoDeck(payload: NeoDeckSync): Promise<void> {
  return mutate((store) => {
    const owned: Record<string, number> = {};
    for (const [id, count] of Object.entries(payload?.owned ?? {})) {
      const c = Math.floor(Number(count));
      if (validId(id) && c > 0) owned[id] = Math.min(c, 999);
    }
    store.owned = payload?.complete ? owned : { ...store.owned, ...owned };
    if (payload?.complete) store.syncedAt = Date.now();
    mergeNames(store, payload?.names);
  });
}

/** Names seen on any page that lists cards (e.g. All Cards). */
export function learnCardNames(names: Record<string, string>): Promise<void> {
  return mutate((store) => mergeNames(store, names));
}

/** A single card just added to the deck (e.g. the random event). */
export function markCardOwned(id: number, name?: string): Promise<void> {
  if (!validId(String(id))) return Promise.resolve();
  return mutate((store) => {
    const key = String(id);
    store.owned[key] = (store.owned[key] ?? 0) + 1;
    if (name) mergeNames(store, { [key]: name });
  });
}

import { JN_PRICES_KEY, normalizeItemName } from "../types/jnPrices";
import type { JnPriceStore } from "../types/jnPrices";

let queue: Promise<unknown> = Promise.resolve();

export function saveJnPrices(rows: unknown): Promise<void> {
  const list = Array.isArray(rows) ? rows.slice(0, 2000) : [];
  const next = queue.then(async () => {
    const store = await new Promise<JnPriceStore>((resolve) =>
      chrome.storage.local.get([JN_PRICES_KEY], (r) =>
        resolve((r[JN_PRICES_KEY] as JnPriceStore) ?? {})
      )
    );
    const now = Date.now();
    for (const row of list) {
      const name = String(row?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
      if (!name) continue;
      const price =
        typeof row?.price === "number" && Number.isFinite(row.price) && row.price >= 0
          ? Math.floor(row.price)
          : null;
      store[normalizeItemName(name)] = { name, price, seenAt: now };
    }
    await new Promise<void>((resolve) =>
      chrome.storage.local.set({ [JN_PRICES_KEY]: store }, () => resolve())
    );
  });
  queue = next.catch(() => undefined);
  return next;
}

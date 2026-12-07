export interface ShopDefinition {
  id: string;
  name: string;
  category: string;
  neopetsTypeId: number;
  itemdbSlug: string;
}

/* ── itemdb "best items to buy" lists ─────────────────────────────────────
 * Learned when the user browses itemdb.com.br/restock/<slug>. Only item
 * names are kept (no prices), per rarity section of the page, so a visit
 * that only loaded some sections doesn't wipe the others. */

export interface RestockListSection {
  names: string[];
  updatedAt: number;
}

export interface RestockList {
  sections: Record<string, RestockListSection>;
}

/** itemdb slug → list */
export type RestockListStore = Record<string, RestockList>;

export interface RestockListUpdate {
  slug: string;
  /** section title (e.g. "Rarity r95-r99") → item names seen this visit */
  sections: Record<string, string[]>;
}

export const RESTOCK_LIST_KEY = "itemdbRestockLists";

/** Sections older than this don't highlight anything. */
export const RESTOCK_LIST_FRESH_MS = 24 * 60 * 60 * 1000;

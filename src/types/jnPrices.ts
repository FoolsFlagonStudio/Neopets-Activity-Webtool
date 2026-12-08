/* Prices from Jellyneo's price checker results pages the user opens.
 * Used only to fill the price boxes on the user's own Shop Stock page
 * when they click "Fill prices". */

export interface JnPriceEntry {
  name: string;
  /** null = Jellyneo lists it as unpriced */
  price: number | null;
  seenAt: number;
}

/** normalized item name → entry */
export type JnPriceStore = Record<string, JnPriceEntry>;

export const JN_PRICES_KEY = "jellyneoPrices";

/** Prices older than this aren't used to fill. */
export const JN_PRICE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function normalizeItemName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * NeoDeck (collectable card) tracking.
 *
 * Reference: src/data/neodeckCards.json - id → [name, rarity colour].
 * Some names are blank there; those are learned from the user's own
 * NeoDeck / All Cards pages and stored in NeoDeckStore.names.
 */

export type CardRarity =
  | "yellow"
  | "blue"
  | "red"
  | "pink"
  | "green"
  | "purple"
  | "black"
  | "holo";

export interface CardReference {
  _source: string;
  cards: Record<string, [string, CardRarity]>;
}

export interface NeoDeckStore {
  /** 0 = cards page never synced (only individually found cards known). */
  syncedAt: number;
  /** card id → number held in the NeoDeck */
  owned: Record<string, number>;
  /** card id → name learned from the site (fills blanks in the reference) */
  names: Record<string, string>;
}

export interface NeoDeckSync {
  /** card id → count, as listed on the page */
  owned: Record<string, number>;
  names: Record<string, string>;
  /** true when the page shows the whole deck (no pagination) */
  complete: boolean;
}

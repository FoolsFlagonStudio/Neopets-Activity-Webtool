import reference from "./neodeckCards.json";
import type { CardRarity, CardReference, NeoDeckStore } from "../types/neodeck";

export const CARD_REF = reference as unknown as CardReference;
export const NEODECK_STORAGE_KEY = "neodeck";
export const CARDS_PER_GROUP = 20;

export const CARD_IDS: number[] = Object.keys(CARD_REF.cards)
  .map(Number)
  .sort((a, b) => a - b);

export const TOTAL_CARDS = CARD_IDS.length;

export const RARITY_COLORS: Record<CardRarity, string> = {
  yellow: "#facc15",
  blue: "#3b82f6",
  red: "#ef4444",
  pink: "#ec4899",
  green: "#22c55e",
  purple: "#8b5cf6",
  black: "#111827",
  holo: "linear-gradient(135deg,#f472b6,#60a5fa,#34d399,#facc15)",
};

export function emptyNeoDeckStore(): NeoDeckStore {
  return { syncedAt: 0, owned: {}, names: {} };
}

export function cardName(id: number, store?: NeoDeckStore): string | null {
  const ref = CARD_REF.cards[String(id)]?.[0];
  return ref || store?.names[String(id)] || null;
}

export function cardRarity(id: number): CardRarity | null {
  return CARD_REF.cards[String(id)]?.[1] ?? null;
}

export function cardImageUrl(id: number): string {
  return `https://images.neopets.com/games/tradingcards/med_${id}.gif`;
}

export function myCardsUrl(user?: string | null): string {
  const owner = user ? `owner=${encodeURIComponent(user)}&` : "";
  return `https://www.neopets.com/games/neodeck/index.phtml?${owner}show=cards`;
}

export const ALL_CARDS_URL = "https://www.neopets.com/games/neodeck/spoiler.phtml";

export function unknownNameCount(store?: NeoDeckStore): number {
  return CARD_IDS.filter((id) => !cardName(id, store)).length;
}

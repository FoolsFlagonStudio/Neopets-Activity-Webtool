/**
 * Jellyneo price checker results reader (passive).
 *
 * When the user opens a results page from one of Jellyneo's price checkers
 * (items.jellyneo.net/tools/price-results/), records each item's name and
 * listed price so they can be filled into the user's Shop Stock page later.
 */

interface Row {
  name: string;
  price: number | null;
}

function parseRows(): Row[] {
  const rows: Row[] = [];
  for (const row of document.querySelectorAll(".table .table-row")) {
    const name = (row.querySelector("p a[href^='/item/']")?.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (!name) continue;
    const priceText = row.querySelector(".price-history-link")?.textContent ?? "";
    const m = priceText.replace(/,/g, "").match(/(\d+)\s*NP/i);
    rows.push({ name, price: m ? parseInt(m[1], 10) : null });
  }
  return rows;
}

const rows = parseRows();
if (rows.length) {
  chrome.runtime.sendMessage({ type: "JN_PRICES", rows });
}

# Neopets Activity Tracker

A browser extension that helps track Neopets activities, cooldowns, and daily resets,
and notifies you when activities are available again.

## What this does
- Tracks activity availability (daily resets, cooldown timers)
- Provides quick links to activities
- Sends optional notifications
- Reward trackers (just for fun), logged automatically from result pages:
  - NeoCola Machine - tokens used, NP won, prize/transmog breakdown, stats per token/flavor/presses
  - Alien Aisha Vending Machine - Nerkmids used, NP won, Gross Food / Nerkmid / Faerie / Paint Brush
    rates vs published odds, stats per Nerkmid type
- Optional form prefill for both machines (NeoCola: first token, Dehydrated H20, 3 presses;
  Vending: first option in each dropdown) - you still press submit yourself
- Stamp album tracking: records your own album pages as you view them (nothing is
  loaded in the background), shows progress, missing stamps with Shop Wizard / Trading
  Post / Jellyneo links, and a checklist of pages still to sync
- NeoDeck card tracking: syncs your NeoDeck cards page (with duplicate counts), shows all
  366 cards by rarity with what you're missing, learns card names from the All Cards pages,
  and catches the "found its way into your NeoDeck" random event
- Album item badges on shops, user shops, auctions, Trading Post, Shop Wizard, inventory
  and SDB: "Need" (empty slot), "In album", or a link to sync that page
- Restock highlights: when you open a shop's restock page on [itemdb](https://itemdb.com.br/restock),
  the item names on its "best items to buy" list are saved (names only, no prices). In that
  Neopets shop, those items get a green ring with a tooltip. Lists older than 24h stop
  highlighting until you open the itemdb page again. Nothing is fetched in the background.
- Shop Stock price fill: run a page of your shop through Jellyneo's
  [Shop Stock Price Checker](https://items.jellyneo.net/tools/shop-stock-price-checker/); the results
  are saved. On that Shop Stock page, click "Fill prices" to put Jellyneo's prices in the price boxes,
  then check them and press Update yourself. Prices older than 7 days aren't used.
- Does NOT automate gameplay or perform actions

## Disclaimer
This project is not affiliated with Neopets.
It does not automate gameplay or bypass site mechanics.
All actions are performed manually by the user.

## License
MIT

## Credits

Stamp album slot data for pages 1-48 comes from the
[Stamp Album Helper](https://github.com/tvdh/neo_userscripts) userscript
(EatWooloos / Hert123 and contributors), which is based on the
[Jellyneo item database](https://items.jellyneo.net/).

NeoDeck card ids, names and rarities come from the TCG Album Helper userscript
([themagicteeth/newneo](https://github.com/themagicteeth/newneo)); missing names are learned
from the site as you browse.

Restock lists come from [itemdb.com.br](https://itemdb.com.br/), and shop prices from
[Jellyneo](https://items.jellyneo.net/), read from pages you open yourself.

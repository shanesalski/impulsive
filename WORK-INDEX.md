# Impulsive Tech work index

Date: 2026-12-31
Repo: `/Users/shanesalski/Slip/ai-storage/impulsive-cup-design`
GitHub: `shanesalski/impulsive`
Branch: `sync/cup-product-pages-20261231`

## Current status

- **Cup dispenser:** live in the store as `cups`, stock 1. Price is **$33.05 item + $8.95 shipping = $42.00**. The free six-STL ZIP is linked from the specs page.
- **Cup flow:** `/3d-prints` → `/cup-dispenser/mockup/` → Details → All details → Specs/Download → Transparency. The old `/cup-dispenser.html` still has the gallery/carousel; the mockup is the separate flow.
- **Wheel:** `/wheel/` and `/3d-prints` card are coming soon; price soon; no checkout.
- **Risers:** the risers item was **removed from the store**. `/risers/` remains as a standalone page with a back link to `/3d-prints` and a notice that the item is no longer in the store. It uses an SVG illustration, not the wrong cup photo. No risers 3D image/model is available.
- **Catalog:** `/3d-prints` shows wheel, cup, tape rack, and bench caddy. The risers card is gone.
- **Images:** cup photos and 3D previews are WebP with original-format fallbacks. The red cup build photo is on the cup page. The risers page no longer uses the cup photo.
- **Live site:** `https://impulsive.tech`; Worker `impulsive-store`.

## Commits that matter

- `fa64077` — cup dispenser in-progress print; PR #10.
- `5e6b2e8` — cup photo gallery; PR #11.
- `58f835e` — cup listing live with Buy CTA.
- `b5c9706` — cup status/carousel/free ZIP fixes.
- `81d097a` — cup mockup flow, specs/download, transparency, AI routes.
- `a71c12e` — dedicated wheel/risers/cup pages.
- `834d0f6` — point 3D-print cup card to the mockup flow.
- `070525f` — WebP fallbacks and product-page image flow.
- `b606988` — use risers photo with WebP fallback (later removed; see below).
- `1924dd0` — WebP fallbacks on 3D-print cards.
- `c73e5fb` — remove cup photo from risers and add red cup build photo.
- `b3963d8` — remove risers item from store and link back to 3D prints.
- `2392ac6` — add `WORK-INDEX.md` and `walkthrough.html`; update README/ROUTES.

## Files worth opening first

- `walkthrough.html` — click-through guide for the live catalog/product flow.
- `WORK-INDEX.md` — this file.
- `README.md` — build overview and current cup note.
- `ROUTES.md` — product routes and owner facts.
- `research.md` — product-page pattern research.
- `site/public/items.js` — catalog cards and routes.
- `site/public/3d-prints.html` — map page and flow links.
- `site/public/cup-dispenser/mockup/` — live cup flow, specs, transparency, AI pages.
- `site/public/cup-dispenser/` — cup images, 3D previews, free STL ZIP.
- `site/public/wheel/` — wheel page and assets.
- `site/public/risers/` — standalone risers page and assets.
- `site/wrangler.jsonc` — Worker config.
- `../TASK-416-cup-dispenser-shop.md` — task record in the Slip hub (stale sections; current status is in the task's 2026-12-31 section).
- `../../SITE_AND_DOMAINS.md` — domain/product-page inventory.

## Ownership/pairing prototype

- `ownership/` contains the builder prototype: design, task/agent templates, read-only recommender, audit helper, config, and tests.
- Runtime values are in `ownership/config.toml`; no queue URL/repo path is hardcoded in the scripts.
- The recommender is shadow-only. It does not dispatch or write to Cockpit.
- `docs/IMAGES.md` indexes cup images/3D previews/depth-map evidence. `CLOSEOUT.md` is the chat closeout.

## Open risks

- No paid Stripe end-to-end/webhook test has been run.
- True 390px phone interaction test is still outstanding.
- Automatic Cloudflare DNS sync still returns HTTP 403; the domain entry is manual.
- The older TASK-416 text is a historical record; the 2026-12-31 section is current.
- No risers 3D image/model is available; do not substitute the cup photo or a cartoon.

## Next for Claude

1. Update or close TASK-416 using the 2026-12-31 current status.
2. Re-run the live page checks: `/3d-prints`, `/cup-dispenser/mockup/`, `/wheel/`, `/risers/`.
3. Test the 390px mobile flow and the free ZIP download.
4. Do not add a risers item or a risers image until a real risers image/model exists.
5. Keep the cup price/stock/checkout state unchanged unless Shane approves a change.
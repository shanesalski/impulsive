# 3D print product routes

The product cards on `/3d-prints.html` link to a dedicated product route. Each route uses the light product layout in the existing cup mockup stylesheet and links to details, all details, specs/status, transparency, and AI guidance.

| Product | Product page | Specs / status | Special action |
|---|---|---|---|
| Snap-on driving wheel, printed | `/wheel/` | `/wheel/specs.html` | Coming soon; source and CC BY 4.0 credit |
| Two-color thumbstick risers | `/risers/` | `/risers/specs.html` | Removed from the store; standalone page with a back link; SVG illustration; no image/model available |
| Universal Multi-Size Hydration Sleeve Dispenser | `/cup-dispenser.html` | `/cup-dispenser/mockup/specs.html` | Existing Buy link and free STL ZIP |

For wheel and risers, the flow is product → details → all details → specs/status → transparency. Cup retains its existing product URL and mockup subroutes; the product and detail page lead to all details, then specs/download and transparency. Product cards and page navigation use ordinary links. Product-level `product.json` and `llms.txt` files support discovery. The existing root `/llms.txt` points to all product routes.

## Verified owner facts and limits

- Address shown on each transparency route: exactly `Chicago/Ohare`.
- Legal seller/entity, return, and privacy details remain `[To be confirmed]`.
- Cup: one owner-confirmed working kit in stock; independent full-kit testing is not recorded; current listed amount is $33.05 item + $8.95 shipping = $42.00; free STL zip is linked on specs.
- Wheel: printed in about two hours, assembled and working; price soon; no checkout.
- Risers: two printed and both passed owner’s check; price soon; no checkout.
- No reviews or shipping/return promises are added.

## Browser verification checklist

Open each product card. Follow product → details → all details → specs → transparency. For cups, download the ZIP, return to product, and confirm the existing Buy link still reaches checkout. Check each JSON and `llms.txt` URL. Resize to a narrow viewport and check that navigation wraps, content stays readable, and focus is visible. Static inspection does not establish full WCAG conformance.

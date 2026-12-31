# Cup dispenser mockup routes

The static mockup lives under `site/public/cup-dispenser/mockup/`.

| Page | Path | Purpose |
|---|---|---|
| Product listing | `/cup-dispenser/mockup/` | One product card and entry point |
| Details | `/cup-dispenser/mockup/details.html` | Short description, fit, status, draft quote, ask action |
| All details | `/cup-dispenser/mockup/all.html` | Full specs, status, license, and transparency summary |
| Specs/download | `/cup-dispenser/mockup/specs.html` | Build details and prominent free STL link |
| Transparency | `/cup-dispenser/mockup/transparency.html` | Seller and product facts, with unknowns marked |
| AI guide | `/cup-dispenser/mockup/ai.html` | Plain-language route and claims guide |
| Product data | `/cup-dispenser/mockup/product.json` | Machine-readable product facts |
| Local discovery | `/cup-dispenser/mockup/llms.txt` | Product-specific AI discovery hints |
| Root discovery | `/llms.txt` | Points to the product and its supporting pages |
| STL archive | `/cup-dispenser/cup-dispenser-kit-stl.zip` | Existing free archive |

## Click flow

1. Product card image, title, and “See details” are ordinary links to `details.html`.
2. Details links to `all.html`; its primary action is “All details.”
3. `all.html` links to `specs.html`, where “Download free STL pack” points to `/cup-dispenser/cup-dispenser-kit-stl.zip`.
4. Every page has consistent product navigation and breadcrumb links. The ask action uses a `mailto:` link. There is no checkout in this mockup; the live page has Buy.

## Accessibility and responsive notes

- Each page sets English as its language and has a unique title and description.
- Headings follow a page-level `h1`; navigation landmarks have labels; the listing card uses a real anchor.
- Links have visible focus outlines, underlines, and readable names. The download is a text link styled as a button.
- Layout uses a narrow mobile-first single column, then wider card and content grids. Navigation wraps on small screens.
- No autoplay or JavaScript is used. Reduced-motion preferences disable smooth scrolling.
- Verify contrast, keyboard operation, zoom/reflow, and screen-reader output in a browser before production use.

## Product status caveat

The owner-confirmed kit is in stock; independent full-kit testing is not recorded. This mockup has no checkout and is design-only, but it reflects the live kit status.

# Product-page and discovery research

Research checked on 2026-12-30. The sources below are published guidance or research from the named organizations. The recommendations are applied to a static mockup; they do not establish that the underlying product is ready for sale.

## Product page information

Baymard’s product-page research finds that shoppers need product information organized around their questions, including clear costs and relevant details close to purchase decisions. Its research reports that many product pages omit a total order-cost estimate near the purchase action. This mockup shows the supplied $33.05 item amount and $8.95 shipping together as the $42.00 approved sale price; the mockup has no checkout, while the live page has Buy. Details are progressively disclosed across the short details page and the full details/specs pages, with links between them.

Source: [Baymard Institute, Product Page UX Research](https://baymard.com/research/product-page)

## Accessibility

WCAG 2.2 covers keyboard access, focus visibility, contrast, text alternatives, and target size. The pages use semantic landmarks, a logical heading structure, descriptive image alt text, ordinary anchors, visible focus, and responsive layout. A full WCAG conformance claim would require manual checks of contrast, screen-reader output, zoom, and keyboard navigation beyond static source inspection.

Source: [W3C, Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/WCAG22/)

## Transparent commerce

The FTC’s online disclosure guidance says that necessary disclosures should be clear and conspicuous and close to the claim they qualify. The FTC’s fee guidance emphasizes presenting required total prices clearly. Here, the quote is labeled as inactive beside the amount, and missing seller identity, address, return, and privacy terms are marked `[To be confirmed]`. No testimonial, scarcity, completed-kit, or performance claim is invented.

Sources: [FTC, .com Disclosures](https://www.ftc.gov/system/files/documents/plain-language/bus41-dot-com-disclosures-information-about-online-advertising.pdf#page=3); [FTC, Rule on Unfair or Deceptive Fees: FAQs](https://www.ftc.gov/business-guidance/resources/rule-unfair-deceptive-fees-frequently-asked-questions)

## Search and AI discovery

Google documents product structured data for product snippets and merchant listings, with eligibility and requirements depending on the page and whether the product can be purchased. Since this mockup has no active offer and no stock, it does not add an `Offer` or imply a purchasable item. Google also documents sharing product data for its commerce surfaces. For direct agent discovery, the mockup supplies crawlable HTML routes, a JSON product record, and root and product-level `llms.txt` files. These files are supplementary navigation aids, not a guarantee of indexing or model behavior.

Sources: [Google Search Central, Product structured data](https://developers.google.com/search/docs/appearance/structured-data/product); [Google Search Central, Share your product data](https://developers.google.com/search/docs/specialty/ecommerce/share-your-product-data)

## Application summary

- The listing has one clear product card and a real link to details.
- The details page gives a short explanation and status, then leads to full specifications.
- The specs page makes the free archive link prominent and identifies its exact URL.
- Status and quote language stays next to the relevant details to avoid implying stock or checkout.
- The transparency and AI guide pages link to the same underlying product facts.
- Unknown company and policy information remains visibly unresolved rather than being filled with guesses.

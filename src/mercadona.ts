import { chromium } from "playwright";

const MERCADONA_BASE = "https://www.mercadona.es";
const SEARCH_TIMEOUT_MS = 15000;

export interface MercadonaProduct {
  name: string;
  price?: string;
  link?: string;
}

/**
 * Search Mercadona products by query. Uses Playwright to load the site and extract
 * results. Experimental: site structure may change; use defensively.
 */
export async function searchProducts(query: string): Promise<MercadonaProduct[]> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(SEARCH_TIMEOUT_MS);

    await page.goto(MERCADONA_BASE, { waitUntil: "domcontentloaded" });

    // Accept cookies if a banner appears (common on first load)
    const acceptBtn = page.locator(
      'button:has-text("Aceptar"), button:has-text("Accept"), [data-testid="accept-cookies"], .cookie-accept'
    ).first();
    if (await acceptBtn.isVisible().catch(() => false)) {
      await acceptBtn.click().catch(() => {});
      await page.waitForTimeout(500);
    }

    // Find search input (multiple possible selectors)
    const searchSelectors = [
      'input[type="search"]',
      'input[name="search"]',
      'input[placeholder*="Buscar"]',
      'input[placeholder*="Search"]',
      '[data-testid="search-input"]',
      ".search-input",
      "#search",
    ];
    let searchInput = null;
    for (const sel of searchSelectors) {
      searchInput = page.locator(sel).first();
      if (await searchInput.isVisible().catch(() => false)) break;
    }
    if (!searchInput || !(await searchInput.isVisible().catch(() => false))) {
      return [
        {
          name: "Search box not found. Mercadona site structure may have changed.",
          price: undefined,
          link: MERCADONA_BASE,
        },
      ];
    }

    await searchInput.fill(query);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(2000);

    // Try to get product cards (selectors may vary)
    const productCards = page.locator(
      '[data-testid="product-card"], .product-card, .product-item, article.product, .ProductCard, [class*="product"]'
    );
    const count = await productCards.count();
    const results: MercadonaProduct[] = [];

    for (let i = 0; i < Math.min(count, 15); i++) {
      const card = productCards.nth(i);
      const nameEl = card.locator(
        'h2, h3, [class*="title"], [class*="name"], a[href*="/product"]'
      ).first();
      const priceEl = card.locator(
        '[class*="price"], [data-testid="price"], .price'
      ).first();
      const linkEl = card.locator('a[href*="/product"], a[href*="/catalog"]').first();

      const name = (await nameEl.textContent().catch(() => null))?.trim() ?? "";
      const price = (await priceEl.textContent().catch(() => null))?.trim() ?? undefined;
      const href = await linkEl.getAttribute("href").catch(() => null);
      let link: string | undefined;
      if (href) {
        link = href.startsWith("http") ? href : new URL(href, MERCADONA_BASE).href;
      } else {
        link = undefined;
      }

      if (name) results.push({ name, price, link });
    }

    if (results.length === 0) {
      results.push({
        name: `No products found for "${query}". Selectors may need updating.`,
        price: undefined,
        link: MERCADONA_BASE,
      });
    }

    return results;
  } finally {
    await browser.close();
  }
}

import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
const baseUrl = process.env.PORTFOLIO_URL ?? "http://localhost:3000";

async function main() {
  const takeScreenshots = process.env.PORTFOLIO_SCREENSHOTS === "1";
  if (takeScreenshots) await mkdir("artifacts/ui", { recursive: true });
  const browser = await chromium.launch();
  const results = [];

  try {
    for (const [w, h, name] of [
      [1440, 900, "desktop"],
      [390, 844, "mobile"],
    ]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      const consoleErrors = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => consoleErrors.push(err.message));

      const response = await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
      if (!response?.ok()) throw new Error(`Unexpected response for ${name}: ${response?.status() ?? "no response"}`);
      await page.waitForTimeout(500);

      // Scroll through to trigger all IntersectionObservers
      await page.evaluate(async () => {
        const distance = 400;
        const delay = 100;
        const scroller = document.scrollingElement;
        if (!scroller) return;
        const maxSteps = Math.min(120, Math.ceil(scroller.scrollHeight / distance));
        for (let step = 0; step < maxSteps && scroller.scrollTop + innerHeight + 1 < scroller.scrollHeight; step++) {
          scroller.scrollBy({ top: distance, behavior: "instant" });
          await new Promise((r) => setTimeout(r, delay));
        }
        scroller.scrollTo({ top: scroller.scrollHeight, behavior: "instant" });
        await new Promise((r) => setTimeout(r, 400));
        window.scrollTo(0, 0);
        await new Promise((r) => setTimeout(r, 400));
      });

      const isNoOverflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth === window.innerWidth;
      });

      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      const innerWidth = await page.evaluate(() => window.innerWidth);

      if (takeScreenshots) {
        await page.screenshot({ path: `artifacts/ui/${name}.png`, fullPage: true });
      }

      results.push({
        name,
        viewport: `${w}x${h}`,
        scrollWidth,
        innerWidth,
        isNoOverflow,
        consoleErrors,
      });
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(results, null, 2));
  if (results.some(({ isNoOverflow, consoleErrors }) => !isNoOverflow || consoleErrors.length)) {
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

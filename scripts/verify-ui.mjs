import assert from "node:assert/strict";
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
    await verifyAccessibleFallbacks(browser);
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(results, null, 2));
  if (results.some(({ isNoOverflow, consoleErrors }) => !isNoOverflow || consoleErrors.length)) {
    process.exitCode = 1;
  }
}

async function verifyAccessibleFallbacks(browser) {
  const desktop = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  try {
    await desktop.goto(baseUrl);
    await desktop.locator("html.reveal-ready").waitFor();
    const intro = desktop.locator("video.hero-video");
    assert.equal(await intro.evaluate((video) => video.muted), true);
    await desktop.locator(".hero-title").dispatchEvent("click");
    assert.equal(await intro.evaluate((video) => video.muted), true);
    assert.equal(await desktop.getByRole("button", { name: "Unmute intro video" }).count(), 1);
    const lanyard = desktop.locator(".lanyard-assembly");
    await desktop.mouse.move(200, 200);
    assert.equal(await lanyard.evaluate((el) => el.style.transform), "");
    await desktop.emulateMedia({ reducedMotion: "no-preference" });
    await desktop.waitForFunction(() => document.querySelector(".lanyard-assembly")?.style.transform.startsWith("rotate"));
    await desktop.emulateMedia({ reducedMotion: "reduce" });
    await desktop.waitForFunction(() => document.querySelector(".lanyard-assembly")?.style.transform === "");
    await desktop.keyboard.press("Tab");
    assert.equal(await desktop.locator(":focus").textContent(), "Skip to main content");
    await desktop.keyboard.press("Enter");
    assert.equal(new URL(desktop.url()).hash, "#main-content");
    assert.equal(await desktop.locator(":focus").getAttribute("id"), "main-content");
    const idCard = desktop.getByRole("button", { name: /Interactive Developer ID Card/ });
    await idCard.focus();
    assert.equal(await idCard.getAttribute("aria-pressed"), "false");
    await desktop.keyboard.press("Enter");
    assert.equal(await idCard.getAttribute("aria-pressed"), "true");
    await idCard.dispatchEvent("keydown", { key: "Enter", repeat: true });
    assert.equal(await idCard.getAttribute("aria-pressed"), "true");
    await desktop.keyboard.press("Space");
    assert.equal(await idCard.getAttribute("aria-pressed"), "false");

    assert.equal(await desktop.locator(".panel-ui-card").getByText("Example scan result — not a security guarantee.").count(), 1);
    assert.equal(await desktop.getByText("Code Safety: 100%").count(), 0);
    const closed = desktop.locator(".work-panel.is-closed").first();
    assert.equal(await closed.locator(".panel-content").getAttribute("inert"), "");
    const projectLink = closed.locator(".panel-content a");
    assert.equal(await projectLink.evaluate((link) => {
      link.focus();
      return document.activeElement === link;
    }), false);
    const panelId = await closed.getAttribute("aria-label");
    await closed.focus();
    const opened = desktop.getByRole("region", { name: panelId, exact: true });
    assert.equal(await opened.locator(".panel-content").getAttribute("inert"), null);
    await opened.getByRole("link").focus();
    assert.equal(await desktop.locator(":focus").getAttribute("target"), "_blank");

    const skills = desktop.getByRole("group", { name: "Skills periodic table" });
    await skills.getByRole("button").nth(1).focus();
    assert.equal(await skills.getByRole("button", { pressed: true }).count(), 1);
    assert.equal(await skills.getByRole("button").nth(1).getAttribute("aria-pressed"), "true");
    const filter = desktop.locator(".skills-filters button").last();
    const family = await filter.textContent();
    await filter.click();
    const selected = skills.getByRole("button", { pressed: true });
    assert.equal(await selected.count(), 1);
    assert.ok((await selected.getAttribute("aria-label")).endsWith(", " + family));
    assert.ok(await skills.locator("button:disabled").count() > 0);
    assert.equal(await selected.isEnabled(), true);
    assert.equal(await desktop.getByRole("heading", { level: 2, name: "Let's build something together." }).count(), 1);
  } finally {
    await desktop.close();
  }

  const mobileMenu = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  try {
    await mobileMenu.goto(baseUrl);
    const toggle = mobileMenu.getByRole("button", { name: "Menu", exact: true });
    await toggle.click();
    const menuLinks = mobileMenu.locator("#site-menu a");
    await menuLinks.first().focus();
    await mobileMenu.keyboard.press("Shift+Tab");
    assert.equal(await mobileMenu.locator(":focus").textContent(), "Close");
    await mobileMenu.keyboard.press("Tab");
    assert.equal(await menuLinks.first().evaluate((el) => el === document.activeElement), true);
    await mobileMenu.keyboard.press("Escape");
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await toggle.evaluate((el) => el === document.activeElement), true);
  } finally {
    await mobileMenu.close();
  }

  const withoutObserver = await browser.newPage();
  try {
    await withoutObserver.addInitScript(() => { window.IntersectionObserver = undefined; });
    const errors = [];
    withoutObserver.on("pageerror", (error) => errors.push(error.message));
    await withoutObserver.goto(baseUrl);
    await withoutObserver.getByRole("button", { name: /intro video/ }).waitFor();
    assert.equal(await withoutObserver.locator(".hero-title > span").evaluate((element) => getComputedStyle(element).transform), "none");
    assert.equal(await withoutObserver.locator(".hero-summary").evaluate((element) => getComputedStyle(element).opacity), "1");
    assert.deepEqual(errors, []);
  } finally {
    await withoutObserver.close();
  }

  const withoutScripts = await browser.newPage({ javaScriptEnabled: false });
  try {
    await withoutScripts.goto(baseUrl);
    const explore = withoutScripts.getByRole("link", { name: "Explore work" });
    await explore.click();
    assert.equal(new URL(withoutScripts.url()).hash, "#work");
    await withoutScripts.getByRole("link", { name: "Let's talk" }).click();
    assert.equal(new URL(withoutScripts.url()).hash, "#contact");
    const backToTop = withoutScripts.getByRole("link", { name: "Back to top ↑" });
    assert.equal(await backToTop.getAttribute("href"), "#top");
    await backToTop.click();
    assert.equal(new URL(withoutScripts.url()).hash, "#top");
    assert.equal(await withoutScripts.locator(".hero-title > span").evaluate((element) => getComputedStyle(element).transform), "none");
    assert.equal(await withoutScripts.locator(".hero-summary").evaluate((element) => getComputedStyle(element).opacity), "1");
  } finally {
    await withoutScripts.close();
  }
  console.log("Accessibility checks passed: keyboard skip, project and skill controls, contact heading, no-observer and no-JavaScript content.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

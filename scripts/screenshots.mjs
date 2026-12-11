/**
 * Walks the real UI in a headless browser and saves screenshots.
 * Assumes the app is running on BASE_URL (default http://127.0.0.1:3000).
 *
 *   SHOTS=07,08 node scripts/screenshots.mjs    # only the matching shots
 */
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const OUT = process.env.SHOT_DIR ?? "/downloads/lendloop-shots";
const only = process.env.SHOTS ? process.env.SHOTS.split(",") : null;
const want = (name) => !only || only.some((prefix) => name.startsWith(prefix));

mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  protocolTimeout: 90000,
});

async function open(userId) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultNavigationTimeout(90000);
  await page.setViewport({ width: 1100, height: 900 });
  if (userId) {
    await page.goto(`${BASE}/preview-signin?as=${userId}`, { waitUntil: "load" });
  }
  return page;
}

async function shot(page, path, name) {
  if (!want(name)) return;
  await page.goto(BASE + path, { waitUntil: "load" });
  await page.waitForSelector(".wrap", { timeout: 30000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  console.log("saved", name);
}

// 1. public board, signed out
const anonPage = await open(null);
await shot(anonPage, "/", "01-public-board");

// 2. signed in as a lender
const lenderPage = await open("u_amina");
await shot(lenderPage, "/app", "02-board");
await shot(lenderPage, "/app/listings", "03-my-listings");
await shot(lenderPage, "/app/requests", "04-my-requests");

// 3. the tool owner approves a pending request — a real click, then a screenshot
const ownerPage = await open("u_omar");
await shot(ownerPage, "/app/incoming", "05-incoming-before");
if (want("06")) {
  await ownerPage.goto(`${BASE}/app/incoming`, { waitUntil: "load" });
  await ownerPage.waitForSelector('input[name="next"][value="approved"]', { timeout: 30000 });
  await ownerPage.evaluate(() => {
    const input = document.querySelector('input[name="next"][value="approved"]');
    input?.closest("form")?.requestSubmit();
  });
  await ownerPage.waitForFunction(
    () => [...document.querySelectorAll("article.row")].some((r) => r.textContent?.includes("approved")),
    { timeout: 30000 },
  ).catch(() => {});
  await new Promise((r) => setTimeout(r, 400));
  await ownerPage.screenshot({ path: `${OUT}/06-incoming-after-approve.png`, fullPage: true });
  console.log("saved 06-incoming-after-approve");
}

// 4. admin view
const adminPage = await open("u_layla");
await shot(adminPage, "/app/admin", "07-admin");

// 5. sign-in chooser (preview mode)
await shot(anonPage, "/sign-in", "08-sign-in");

await browser.close();
console.log(`done -> ${OUT}`);

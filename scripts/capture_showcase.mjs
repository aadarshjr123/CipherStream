import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const require = createRequire(path.join(root, "cipher_ui", "package.json"));
const { chromium } = require("playwright");
const screenshotsDir = path.join(root, "screenshots");
const demoVideo = path.join(root, "demo-media", "cipherstream-demo.mp4");
const appUrl = process.env.APP_URL || "http://localhost:3000";

await fs.mkdir(screenshotsDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();

async function shot(name) {
  await page.screenshot({
    path: path.join(screenshotsDir, name),
    fullPage: true,
  });
}

async function waitForDashboard() {
  await page.getByRole("button", { name: "Logout" }).waitFor({ timeout: 15000 });
}

await page.goto(appUrl, { waitUntil: "networkidle" });
await shot("01-login.png");

await page.getByPlaceholder("admin").fill("admin");
await page.getByPlaceholder("password").fill("password");
await page.getByRole("button", { name: "Continue" }).click();
await waitForDashboard();
await shot("02-admin-dashboard.png");

await page.setInputFiles("#fileUpload", demoVideo);
await shot("03-upload-selected.png");
await page.getByRole("button", { name: /Upload/i }).click();
await page.waitForSelector("text=Ready", { timeout: 180000 });
await shot("04-upload-processing-ready.png");

await page.reload({ waitUntil: "networkidle" });
await waitForDashboard();
await shot("05-video-grid.png");

await page.getByRole("button", { name: "Play" }).first().click();
await page.waitForSelector("video", { timeout: 30000 });
await page.locator("video").evaluate((video) => {
  video.muted = true;
  return video.play().catch(() => {});
});
await page.waitForTimeout(5000);
await shot("06-player-subtitles.png");

await page.locator("video").evaluate((video) => {
  video.currentTime = Math.max(video.currentTime, 6);
});
await page.waitForTimeout(5500);
await page.getByRole("button", { name: "Close player" }).click();
await page.reload({ waitUntil: "networkidle" });
await waitForDashboard();
await shot("07-continue-watching.png");

await page.getByRole("button", { name: "Logout" }).click();
await page.getByPlaceholder("admin").fill("guest");
await page.getByPlaceholder("password").fill("guest");
await page.getByRole("button", { name: "Continue" }).click();
await waitForDashboard();
await shot("08-guest-dashboard.png");

await browser.close();

console.log(`Saved showcase screenshots to ${screenshotsDir}`);

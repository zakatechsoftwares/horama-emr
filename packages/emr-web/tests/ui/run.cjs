// Review P4 and S7 (second recheck): keyboard focus in the Change password window, and honest new-tab
// detection, in a real Chromium. Needs esbuild and playwright (CI installs them to a temp folder and passes
// their folder in TOOLS). Usage: node run.cjs <tools-node_modules>
const assert = require("node:assert/strict");
const path = require("node:path");
const tools = process.argv[2] || process.env.TOOLS;
const esbuild = require(path.join(tools, "esbuild"));
const { chromium } = require(path.join(tools, "playwright"));
const web = path.resolve(__dirname, "../..");
const hasNewTab = require("node:fs").existsSync(path.join(web, "src/lib/newTab.ts"));

(async () => {
  const out = await esbuild.build({
    entryPoints: [path.join(__dirname, "harness.tsx")], bundle: true, write: false, format: "iife", jsx: "automatic",
    loader: { ".module.css": "local-css", ".css": "css" }, define: { "process.env.NODE_ENV": '"production"' }, outdir: "out",
    nodePaths: [path.join(web, "node_modules"), path.resolve(web, "../../node_modules")],
    plugins: [{ name: "alias", setup(b) {
      b.onResolve({ filter: /^@\/lib\/api$/ }, () => ({ path: path.join(__dirname, "stub-api.ts") }));
      b.onResolve({ filter: /^@\/store\/authStore$/ }, () => ({ path: path.join(__dirname, "stub-auth.ts") }));
      // Codebases without the new-tab helper (it is part of the sample's Paystack screens) skip those checks.
      if (!hasNewTab) b.onResolve({ filter: /^@\/lib\/newTab$/ }, () => ({ path: path.join(__dirname, "stub-newtab.ts") }));
      b.onResolve({ filter: /^@\// }, async (a) => b.resolve("./" + a.path.slice(2), { resolveDir: path.join(web, "src"), kind: a.kind }));
    } }],
  });
  const js = out.outputFiles.find(f => f.path.endsWith(".js")).text;
  const css = (out.outputFiles.find(f => f.path.endsWith(".css")) || { text: "" }).text;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`);
  const active = () => page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.getAttribute("aria-label") || document.activeElement.textContent.trim()));
  const inDialog = () => page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('[role="dialog"]'));
  const ok = (name) => console.log("PASS", name);

  // Opening from a button: focus starts in the window.
  await page.focus("#launcher"); await page.keyboard.press("Enter");
  await page.waitForSelector('[role="dialog"]');
  assert.equal(await inDialog(), true, "focus went into the window"); ok("P4 focus moves into the window");

  // Tab and Shift+Tab stay inside.
  const count = await page.evaluate(() => document.querySelectorAll('[role="dialog"] button:not([disabled]), [role="dialog"] input:not([disabled])').length);
  for (let i = 0; i < count + 2; i++) { await page.keyboard.press("Tab"); assert.equal(await inDialog(), true, "Tab left the window at step " + i); }
  for (let i = 0; i < count + 2; i++) { await page.keyboard.press("Shift+Tab"); assert.equal(await inDialog(), true, "Shift+Tab left the window at step " + i); }
  ok("P4 Tab and Shift+Tab stay inside the window");

  // A failed attempt keeps focus inside and moves it to where the fix is.
  const fields = await page.$$('[role="dialog"] input');
  await fields[0].fill("wrong-current"); await fields[1].fill("Fictional-new-1"); await fields[2].fill("Fictional-new-1");
  await page.evaluate(() => { window.__answer = { status: 400, error: "Incorrect current password" }; });
  await page.click('[role="dialog"] button[type="submit"]');
  await page.waitForSelector('[role="dialog"] [role="alert"]');
  assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('[role="dialog"] input')), true, "focus on the current password after a wrong one");
  await page.evaluate(() => { window.__answer = { status: 500, error: "Server could not save it" }; });
  await page.click('[role="dialog"] button[type="submit"]');
  await page.waitForFunction(() => /could not save/.test(document.querySelector('[role="dialog"] [role="alert"]')?.textContent || ""));
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "alert", "focus on the message after another failure");
  await page.keyboard.press("Tab"); assert.equal(await inDialog(), true, "Tab after a failure stays inside");
  ok("P4 failed submissions keep focus inside and on the fix");

  // Escape closes and focus returns to the launcher (not to a field that no longer exists).
  await page.keyboard.press("Escape");
  await page.waitForSelector('[role="dialog"]', { state: "detached" });
  assert.equal(await active(), "launcher"); ok("P4 Escape returns focus to the launcher");

  // Opened from a menu that closes: focus goes to the visible menu button instead of the removed item.
  await page.click("#menu-button"); await page.focus("#menu-item"); await page.keyboard.press("Enter");
  await page.waitForSelector('[role="dialog"]');
  await page.keyboard.press("Escape");
  await page.waitForSelector('[role="dialog"]', { state: "detached" });
  assert.equal(await active(), "menu-button"); ok("P4 a launcher that disappeared hands focus to a visible control");

  if (!hasNewTab) { await browser.close(); console.log("All browser checks passed (no new-tab helper in this codebase)"); return; }
  // S7: window.open with "noopener" gives null even when the tab opens; openNewTab tells the truth.
  const ctx = page.context();
  const pages0 = ctx.pages().length;
  const raw = await page.evaluate(() => window.open("about:blank#raw", "_blank", "noopener") === null);
  await page.waitForTimeout(300);
  assert.equal(raw, true, "the browser returns null for noopener");
  assert.ok(ctx.pages().length > pages0, "yet the tab opened — so null cannot mean blocked");
  const opened = await page.evaluate(() => window.openNewTab("about:blank#helper"));
  assert.equal(opened, true, "helper reports the tab that opened");
  const blocked = await page.evaluate(() => window.openNewTab("about:blank#x", { open: () => null }));
  assert.equal(blocked, false, "helper reports a blocked tab");
  const opener = await page.evaluate(() => { let w; const fake = { open: () => (w = { opener: window }) }; window.openNewTab("about:blank", fake); return w.opener; });
  assert.equal(opener, null, "the new tab gets no handle on the EMR");
  ok("S7 new-tab success and block are reported truthfully");

  await browser.close();
  console.log("All browser checks passed");
})().catch(e => { console.error(e); process.exit(1); });

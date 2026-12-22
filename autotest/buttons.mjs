// Button tester: opens the app in a phone-size browser and taps every visible control, again and again.
// After each tap it looks for: JavaScript errors, a broken page, sideways scrolling, a button that cannot be tapped.
// It uses a fake server (no AI quota used). env: APP (path to index.html), OUT, MAX (taps per run, default 140), ADMIN_KEY + API_URL (to save the report)
import fs from "node:fs"; import path from "node:path";
import { chromium } from "playwright";
const APP = path.resolve(process.env.APP || "testlab/app/index.html"), OUT = process.env.OUT || "out", MAX = +process.env.MAX || 140;
const API = String(process.env.API_URL || "").replace(/\/+$/, ""), KEY = process.env.ADMIN_KEY || "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ist = new Date(Date.now() + 5.5 * 3600e3), day = ist.toISOString().slice(0, 10) + " " + String(ist.getUTCHours()).padStart(2, "0") + "h ui";
const SKIP = /delete|logout|log out|sign out|clear all|reset|remove account|sign-out|exit/i;   // never press destructive buttons
const issues = [], tapped = [], seen = new Set();
const add = (sev, control, what, detail = "") => issues.push({ sev, control, what, detail: String(detail).slice(0, 160) });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const p = await ctx.newPage();
let errs = [];
p.on("pageerror", (e) => errs.push("js error: " + String(e.message || e).slice(0, 150)));
p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|favicon|net::ERR/i.test(m.text())) errs.push("console: " + m.text().slice(0, 130)); });
p.on("crash", () => errs.push("page crashed"));
const HOST = (() => { try { return new URL(API).host; } catch { return "none.invalid"; } })();
await p.route((u) => u.host === HOST, (r) => {
  if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
  r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ ok: true, reply: "Namaste! Main AliMindAI Pro hoon.", voices: [], items: [], steps: [] }) });
});
await p.addInitScript(() => { document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = "#al-auth,#splash-screen{display:none!important}"; document.head.appendChild(s); }); });
async function open() {
  await p.goto("file://" + APP, { timeout: 60000 }); await p.waitForTimeout(1500);
  await p.evaluate(() => { try { localStorage.setItem("alimind_token", "test.token.value"); } catch (e) {} });
}
// every visible, enabled, tappable control right now, with a stable name
const LIST = () => [...document.querySelectorAll("button,[onclick],[role=button],summary,.menu-item,.glass-circle-btn,input[type=checkbox],input[type=radio],.chip,.tab")].filter((e) => {
  const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
  return r.width > 8 && r.height > 8 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && cs.visibility !== "hidden" && cs.display !== "none" && !e.disabled && cs.pointerEvents !== "none" && cs.opacity !== "0";
}).map((e, i) => { const t = (e.getAttribute("aria-label") || e.title || e.innerText || e.id || "").replace(/\s+/g, " ").trim().slice(0, 30); return { i, key: e.tagName + "#" + (e.id || "") + "." + String(e.className || "").toString().split(" ").slice(0, 2).join(".") + "|" + t, name: (e.id ? "#" + e.id : e.tagName.toLowerCase()) + (t ? ' "' + t + '"' : "") }; });
async function closeThings() {
  await p.keyboard.press("Escape").catch(() => {});
  await p.evaluate(() => { for (const s of [".tool-panel-close", ".panel-close", "[aria-label=Close]", ".close-btn", ".viewer-close", ".al-close", "#menu-backdrop", ".modal-backdrop"]) { const b = document.querySelector(s); if (b && b.getBoundingClientRect().width) try { b.click(); } catch (e) {} } }).catch(() => {});
}
await open();
const t0 = Date.now(); let n = 0, rounds = 0, idle = 0; const cnt = new Map();
while (n < MAX && Date.now() - t0 < (+process.env.MAX_MS || 60000) && rounds < MAX * 3) {
  rounds++;
  let list; try { list = await p.evaluate(LIST) ; } catch { await open(); continue; }
  const okc = (c) => !SKIP.test(c.name);
  const pick = list.find((c) => okc(c) && !seen.has(c.key)) || list.find((c) => okc(c) && (cnt.get(c.key) || 0) < 2 && idle >= 2);   // new controls first; a second pass re-opens menus
  if (!pick) { idle++; await closeThings(); await sleep(200); if (idle % 3 === 0) await open(); if (idle > 9) break; continue; }
  idle = 0; cnt.set(pick.key, (cnt.get(pick.key) || 0) + 1);
  seen.add(pick.key); errs = [];
  const url0 = p.url();
  try {
    await p.evaluate(([i]) => { const arr = [...document.querySelectorAll("button,[onclick],[role=button],summary,.menu-item,.glass-circle-btn,input[type=checkbox],input[type=radio],.chip,.tab")].filter((e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 8 && r.height > 8 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && cs.visibility !== "hidden" && cs.display !== "none" && !e.disabled && cs.pointerEvents !== "none" && cs.opacity !== "0"; }); window.__tapEl = arr[i]; window.__before = document.body.innerHTML.length; }, [pick.i]);
    const box = await p.evaluate(() => { const r = window.__tapEl && window.__tapEl.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; });
    if (!box) continue;
    await p.mouse.click(box.x, box.y); n++; tapped.push(pick.name);
    await p.waitForTimeout(350);
    if (p.url() !== url0 && !/^file:/.test(p.url())) { add("info", pick.name, "left the app (opened a link)"); await open(); continue; }
    if (p.url() !== url0) await open();
    for (const e of errs) add("bug", pick.name, e);
    const geo = await p.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) > innerWidth + 1).catch(() => false);
    if (geo) add("bug", pick.name, "page scrolls sideways after this tap");
    const alive = await p.evaluate(() => !!document.body && document.body.innerHTML.length > 500).catch(() => false);
    if (!alive) { add("bug", pick.name, "page went blank"); await open(); }
  } catch (e) { add("warn", pick.name, "could not be tapped", e.message); }
  if (n % 6 === 0) await closeThings();
}
await browser.close();
const bugs = issues.filter((x) => x.sev === "bug"), uniq = [...new Map(bugs.map((x) => [x.control + x.what, x])).values()];
const md = `# AliMindAI Pro - button test ${day}\n\n- Taps: **${n}** (different controls: ${seen.size})  |  Problems: **${uniq.length}**  |  Warnings: ${issues.filter((x) => x.sev === "warn").length}\n- Phone size 390x780. Destructive buttons (delete, log out, reset) are skipped on purpose.\n\n## Problems\n` + (uniq.length ? uniq.map((x) => `- ${x.control}: ${x.what}${x.detail ? " (" + x.detail + ")" : ""}`).join("\n") : "None found.") + `\n\n## Warnings\n` + (issues.filter((x) => x.sev !== "bug").map((x) => `- ${x.control}: ${x.what}`).slice(0, 30).join("\n") || "None.") + "\n";
fs.mkdirSync(OUT, { recursive: true });
const fname = day.replace(/ /g, "-");
fs.writeFileSync(`${OUT}/buttons-${fname}.md`, md); fs.writeFileSync(`${OUT}/buttons-${fname}.json`, JSON.stringify({ taps: n, controls: seen.size, issues: uniq }, null, 1));
console.log(md.split("\n").slice(0, 6).join("\n"));
if (KEY) try { const r = await fetch(API + "/admin/autotest", { method: "POST", headers: { "content-type": "application/json", "x-admin-key": KEY }, body: JSON.stringify({ save: { day, summary: { day, total: n, pass: n - uniq.length, fail: uniq.length, errors: 0, kind: "buttons" }, results: uniq } }), signal: AbortSignal.timeout(30000) }); console.log("saved to database:", r.status); } catch (e) { console.log("could not save:", String(e.message).slice(0, 60)); }
process.exit(0);

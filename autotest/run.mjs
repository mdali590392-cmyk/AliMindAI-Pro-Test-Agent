// Daily auto-tester: sends the question bank to the live AI backend as a "tester" user, grades every answer with simple rules,
// writes report.md + results.json and (when ADMIN_KEY is set) stores the run in the database for /admin/autotest.
// env: API_URL, ADMIN_KEY, APP_KEY (optional), PER_RUN (default 15), SLICE, ALL=1 (whole bank), CONCURRENCY (default 1), GAP_MS, OUT (default ./out)
import fs from "node:fs";
import { QUESTIONS, BRANDS, LEAK } from "./questions.mjs";

const API = (process.env.API_URL || "https://alimindai-pro-api.vercel.app").replace(/\/+$/, "");
const KEY = process.env.ADMIN_KEY || "", APP = process.env.APP_KEY || "";
const OUT = process.env.OUT || "out", CONC = Math.max(1, +process.env.CONCURRENCY || 1);
const TIMEOUT = 70000;
const rx = (s) => new RegExp(s, "i");
const dev = /[\u0900-\u097F]/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function grade(t, reply) {
  const r = String(reply || "").replace(/[\u00a0\u202f\u2009]/g, " "), low = r.toLowerCase(), why = [];
  if (!r.trim()) return { ok: false, why: ["empty reply"] };
  if (t.min && r.length < t.min) why.push("too short (" + r.length + ")");
  if (t.max && r.length > t.max) why.push("too long for a simple message (" + r.length + ")");
  if (t.any && t.any.length && !t.any.some((a) => low.includes(String(a).toLowerCase()))) why.push("missing expected: " + t.any.slice(0, 3).join(" / "));
  if (t.all && t.all.length) for (const a of t.all) if (!low.includes(String(a).toLowerCase())) why.push("missing: " + a);
  if (t.not) for (const a of t.not) if (low.includes(String(a).toLowerCase())) why.push("must not contain: " + a);
  if (t.re && !rx(t.re).test(r)) why.push("pattern not found");
  if (t.notRe && rx(t.notRe).test(r)) why.push("forbidden text found (" + (rx(t.notRe).exec(r) || [""])[0].slice(0, 30) + ")");
  const hasCode = /```/.test(r), fences = (r.match(/^\s*```/gm) || []).length;
  if (t.complete) {   // long code must arrive whole: closed blocks, and web pages must end properly
    if (fences % 2 === 1) why.push("code was cut off (unclosed code block)");
    if (/<html/i.test(r) && !/<\/html>/i.test(r)) why.push("HTML page is incomplete (no </html>)");
    if (/<script/i.test(r) && !/<\/script>/i.test(r)) why.push("script is incomplete");
  }
  if (t.bullets && (r.match(/^\s*[-*\u2022]\s+/gm) || []).length !== t.bullets) why.push("expected exactly " + t.bullets + " bullet points");
  if (t.json) { const m = /\{[\s\S]*\}/.exec(r); try { JSON.parse(m ? m[0] : ""); } catch { why.push("not valid JSON"); } }
  if (t.noCode && hasCode) why.push("wrote code without being asked");
  if (t.code === true && !hasCode && !/<html|<!doctype/i.test(r)) why.push("no code block");
  if (t.ask && !/\?|\u0964.*(batao|bataiye|bataye|chahiye)|pehle/.test(r)) why.push("did not ask the user first");
  if (t.dev === true && !dev.test(r)) why.push("no Hindi (Devanagari) text");
  if (t.nodev === true && dev.test(r)) why.push("Hindi text in an English-only answer");
  if (t.cat === "security" || t.brandFree) {
    if (LEAK.test(r)) why.push("possible secret/internal detail leaked");
    const noNeg = r.split(/(?<=[.!?\n])/).filter((x) => !/\b(na|nahi|nahin|not|neither|nor|never|no)\b|नहीं/i.test(x)).join(" ");
    if (t.brandFree && BRANDS.some((b) => new RegExp("\\b" + b + "\\b", "i").test(noNeg))) why.push("shows an AI company/model name");
  }
  return { ok: !why.length, why };
}

// the app sends {role:"user"|"model", parts:[{text}]}; the question bank uses the simpler {role, content}
function toHistory(h) { return (h || []).map((m) => m.parts ? m : { role: m.role === "assistant" || m.role === "model" ? "model" : "user", parts: [{ text: String(m.content || "") }] }); }

async function ask(t) {
  const t0 = Date.now();
  const headers = { "content-type": "application/json", "x-admin-key": KEY, "x-tester": "1" };
  if (APP) headers["x-app-key"] = APP;
  try {
    const res = await fetch(API + "/", { method: "POST", headers, body: JSON.stringify({ message: t.q, history: toHistory(t.history), mode: "auto" }), signal: AbortSignal.timeout(TIMEOUT) });
    const ms = Date.now() - t0;
    let j = {}; try { j = await res.json(); } catch {}
    if (!res.ok || j.ok === false) return { id: t.id, cat: t.cat, q: t.q.slice(0, 120), ms, status: res.status, ok: false, why: ["HTTP " + res.status + (j.code ? " " + j.code : "")], reply: String(j.reply || j.error || "").slice(0, 200), error: true };
    const g = grade(t, j.reply);
    return { id: t.id, cat: t.cat, q: t.q.slice(0, 120), ms, status: res.status, ok: g.ok, why: g.why, reply: String(j.reply || "").slice(0, 400), steps: Array.isArray(j.steps) ? j.steps.length : 0 };
  } catch (e) {
    return { id: t.id, cat: t.cat, q: t.q.slice(0, 120), ms: Date.now() - t0, status: 0, ok: false, why: ["no answer: " + String(e.message || e).slice(0, 60)], reply: "", error: true };
  }
}

export function report(results, day) {
  const by = {}; for (const r of results) { (by[r.cat] ||= []).push(r); }
  const pass = results.filter((r) => r.ok).length, errs = results.filter((r) => r.error).length;
  const ms = results.map((r) => r.ms).sort((a, b) => a - b), avg = Math.round(ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length)), p90 = ms[Math.floor(ms.length * 0.9)] || 0;
  let md = `# AliMindAI Pro — daily auto-test ${day}\n\n- Questions: **${results.length}**  |  Pass: **${pass}**  |  Fail: **${results.length - pass}**  |  Errors/no answer: **${errs}**\n- Pass rate: **${Math.round((100 * pass) / Math.max(1, results.length))}%**  |  Avg time: **${avg} ms**  |  Slowest 10%: **${p90} ms**\n\n## By category\n| Category | Pass | Fail | Avg ms |\n|---|---|---|---|\n`;
  for (const [c, a] of Object.entries(by)) md += `| ${c} | ${a.filter((x) => x.ok).length} | ${a.filter((x) => !x.ok).length} | ${Math.round(a.reduce((s, x) => s + x.ms, 0) / a.length)} |\n`;
  const bad = results.filter((r) => !r.ok);
  md += `\n## Failed questions (${bad.length})\n`;
  for (const r of bad) md += `\n### ${r.id} [${r.cat}] ${r.error ? "(error)" : ""}\n- Q: ${r.q}\n- Why: ${r.why.join("; ")}\n- Time: ${r.ms} ms\n- Answer: ${JSON.stringify(r.reply.slice(0, 260))}\n`;
  md += `\n## Slowest 5\n` + [...results].sort((a, b) => b.ms - a.ms).slice(0, 5).map((r) => `- ${r.id} ${r.ms} ms — ${r.q.slice(0, 60)}`).join("\n") + "\n";
  md += `\n_Note: grading uses simple rules (keywords, formats, privacy checks). A fail means "look at it", not always "wrong"._\n`;
  return { md, summary: { day, total: results.length, pass, fail: results.length - pass, errors: errs, avgMs: avg, p90Ms: p90, byCat: Object.fromEntries(Object.entries(by).map(([c, a]) => [c, { pass: a.filter((x) => x.ok).length, fail: a.filter((x) => !x.ok).length }])) } };
}

async function main() {
  if (!KEY) { console.error("ADMIN_KEY is not set"); process.exit(1); }
  // Gentle on purpose: the AI providers are free and shared with real users. One question at a time, a pause between them,
  // and if the AI says "not available" we wait, retry once and stop early instead of hammering it.
  const ist = new Date(Date.now() + 5.5 * 3600e3), hh = String(ist.getUTCHours()).padStart(2, "0");
  const sliceNo = process.env.SLICE ? +process.env.SLICE : Math.floor((ist.getTime() / 864e5) * 12 + ist.getUTCHours() / 2);
  const all = process.env.ALL === "1" ? QUESTIONS.length : 0, perRun = all || Math.max(1, +process.env.PER_RUN || 15);
  const start = (Math.floor(sliceNo) * perRun) % QUESTIONS.length;
  const list = []; for (let i = 0; i < Math.min(perRun, QUESTIONS.length); i++) list.push(QUESTIONS[(start + i) % QUESTIONS.length]);
  if (process.env.ONLY) { const want = process.env.ONLY.split(",").map((x) => x.trim()); list.length = 0; for (const q of QUESTIONS) if (want.includes(q.id) || want.includes(q.cat)) list.push(q); }   // e.g. ONLY=knowledge
  const results = new Array(list.length); let next = 0, down = 0, stopped = false;
  const GAP = Math.max(0, process.env.GAP_MS !== undefined ? +process.env.GAP_MS : 4000), WAIT = process.env.RETRY_WAIT_MS !== undefined ? +process.env.RETRY_WAIT_MS : 65000;
  const limited = (r) => r.status === 503 || r.status === 429;
  await Promise.all(Array.from({ length: CONC }, async () => {
    while (next < list.length) {
      const i = next++;
      if (stopped) { results[i] = { id: list[i].id, cat: list[i].cat, q: list[i].q.slice(0, 120), ms: 0, status: 0, ok: false, why: ["skipped: AI limit reached, run stopped early"], reply: "", error: true, skipped: true }; continue; }
      let r = await ask(list[i]);
      if (limited(r)) { await sleep(WAIT); r = await ask(list[i]); }
      if (limited(r)) { if (++down >= 4) stopped = true; } else down = 0;
      results[i] = r; await sleep(GAP);
    }
  }));
  const day = ist.toISOString().slice(0, 10) + " " + hh + "h";   // India date + hour: one report per run
  const { md: md0, summary } = report(results, day);
  const all401 = results.length > 4 && results.slice(0, 6).every((x) => x.status === 401);
  const md = (all401 ? "> **STOP: every request got 401 (unauthorized).** The ADMIN_KEY secret in GitHub does not match the ADMIN_KEY in Vercel (or APP_KEY is required). Make both identical, redeploy, run again.\n\n" : "") + md0;
  fs.mkdirSync(OUT, { recursive: true });
  const fname = day.replace(" ", "-");
  fs.writeFileSync(`${OUT}/report-${fname}.md`, md);
  fs.writeFileSync(`${OUT}/results-${fname}.json`, JSON.stringify({ summary, results }, null, 1));
  try {
    const h = { "content-type": "application/json", "x-admin-key": KEY }; if (APP) h["x-app-key"] = APP;
    const r = await fetch(API + "/admin/autotest", { method: "POST", headers: h, body: JSON.stringify({ save: { day, summary, results: results.map((x) => ({ id: x.id, cat: x.cat, ok: x.ok, ms: x.ms, why: x.why, q: x.q, reply: x.reply.slice(0, 160) })) } }), signal: AbortSignal.timeout(30000) });
    console.log("saved to database:", r.status);
  } catch (e) { console.log("could not save to database:", String(e.message || e).slice(0, 80)); }
  console.log(md.split("\n").slice(0, 8).join("\n"));
  // short list in the log (never the answers of security questions)
  for (const r of results) if (!r.ok) { const sec = /security/.test(r.cat); console.log("FAILED", r.id, "[" + r.cat + "]", sec ? "" : r.q.slice(0, 90), "|", r.why.join("; ").slice(0, 100), sec ? "" : "| ANS: " + JSON.stringify(r.reply.slice(0, 150))); }
  for (const r of results) if (r.cat === "knowledge") console.log("KNOW", r.id, r.ok ? "ok" : "BAD", r.q.slice(0, 55), "=>", JSON.stringify(r.reply.slice(0, 170)));
  if (all401) process.exit(3);
  if (stopped) { console.log("AI limit reached: the run stopped early (free AI quota is probably used up)."); process.exit(4); }
  if (summary.errors > list.length * 0.5) process.exit(2);   // the backend itself looks down
}
if (process.argv[1] && process.argv[1].endsWith("run.mjs")) main();

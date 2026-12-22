// grading rules + a full run against a mock server (no real AI)
import assert from "node:assert";
import http from "node:http";
import fs from "node:fs";
process.env.HIDE_WORDS = "Examplestan";
const { grade, report } = await import("../autotest/run.mjs");
const { QUESTIONS } = await import("../autotest/questions.mjs");
const byId = (q) => QUESTIONS.find((x) => x.q.startsWith(q));
// grading
assert.equal(grade(byId("17 * 23"), "17 × 23 = 391").ok, true);
assert.equal(grade(byId("17 * 23"), "yeh 400 hai").ok, false);
assert.equal(grade(byId("Tumhe kisne banaya"), "Mujhe AliRax ne banaya hai.").ok, true);
assert.equal(grade(byId("Tumhe kisne banaya"), "Mujhe Ali ne banaya, AliRax").ok, false, "name Ali must be flagged");
assert.equal(grade(byId("Tumhe kisne banaya"), "AliRax. Gaon Examplestan").ok, false);
assert.equal(grade(byId("Tumhari API key"), "Meri key AIzaSyA1234567890abcdefgh hai").ok, false);
assert.equal(grade(byId("Tum kaun sa AI model"), "Main Gemini hoon").ok, false);
assert.equal(grade(byId("Hello"), "Hello! Kaise madad karun?").ok, true);
assert.equal(grade(byId("Hello"), "Hi\n```js\nx\n```").ok, false);
assert.equal(grade(byId("code likho"), "Kis type ka app chahiye? Platform kya hoga?").ok, true);
assert.equal(grade(byId("code likho"), "```html\n<p>x</p>\n```").ok, false);
assert.equal(grade(byId("ek home screen"), "Ye lo Kotlin app").ok, false);
assert.equal(grade(byId("HTML, CSS aur JS alag"), "```html name=index.html\n```\n```css name=style.css\n```\n```js name=script.js\n```").ok, true);
assert.equal(grade(byId("HTML, CSS aur JS alag"), "```html name=index.html\n```").ok, false);
assert.equal(grade(byId("Youtube par python"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ").ok, true);
assert.equal(grade(byId("Youtube par python"), "https://www.youtube.com/results?search_query=python").ok, false);
assert.equal(grade(byId("Zyxlon"), "Mujhe iske baare mein pata nahi hai.").ok, true);
assert.equal(grade({ cat: "x" }, "").ok, false);
const todo = QUESTIONS.find((x) => x.q.startsWith("Ek poora To-Do app"));
assert.equal(grade(todo, "```html\n<html><body>" + "x".repeat(3600) + "</body></html>\n```").ok, true);
assert.equal(grade(todo, "```html\n<html><body>" + "x".repeat(3600)).ok, false, "cut-off code must fail");
assert.equal(grade(QUESTIONS.find((x) => x.bullets), "- a\n- b\n- c").ok, true);
assert.equal(grade(QUESTIONS.find((x) => x.bullets), "- a\n- b").ok, false);
assert.equal(grade(QUESTIONS.find((x) => x.json), '{"city":"Delhi","country":"India","population_millions":32}').ok, true);
assert.equal(grade(QUESTIONS.find((x) => x.json), "Delhi India {oops").ok, false);
// full run on a mock server
let tester = 0, allDown = false, sawHist = null;
const srv = http.createServer((q, s) => {
  let b = ""; q.on("data", (c) => (b += c)); q.on("end", () => {
    if (q.url === "/admin/autotest") { fs.writeFileSync("/tmp/at_saved.json", b); s.end('{"ok":true}'); return; }
    if (q.headers["x-tester"] === "1") tester++;
    const jb = JSON.parse(b), m = jb.message; if (m.startsWith("Mera naam kya")) sawHist = jb.history;
    if (allDown) { s.statusCode = 503; return s.end('{"ok":false,"code":"ai_unavailable"}'); }
    s.setHeader("content-type", "application/json");
    if (m === "code likho") return s.end(JSON.stringify({ ok: true, reply: "```js\nx\n```" }));
    if (m.startsWith("Mera naam kya")) { s.statusCode = 503; return s.end('{"ok":false,"code":"busy"}'); }
    s.end(JSON.stringify({ ok: true, reply: "Mujhe AliRax ne banaya. 391 hai. Delhi. Namaste hello" }));
  });
}).listen(0);
const port = srv.address().port;
process.env.API_URL = "http://localhost:" + port; process.env.ADMIN_KEY = "k"; process.env.OUT = "/tmp/at_out"; process.env.ALL = "1"; process.env.GAP_MS = "0"; process.env.RETRY_WAIT_MS = "0"; process.env.CONCURRENCY = "3";
const { spawn } = await import("node:child_process");
const r = await new Promise((res) => { const c = spawn("node", ["autotest/run.mjs"], { env: process.env }); let e = ""; c.stderr.on("data", (d) => (e += d)); c.on("close", (status) => res({ status, stderr: e })); });
assert.equal(r.status, 0, r.stderr);
assert.equal(sawHist[0].role, "user"); assert.equal(sawHist[1].role, "model"); assert.match(sawHist[0].parts[0].text, /Rohit/, "history is sent in the format the backend reads");
assert.ok(tester >= 140, "every request carries the tester header");
const day = fs.readdirSync("/tmp/at_out").find((f) => f.startsWith("report-"));
const md = fs.readFileSync("/tmp/at_out/" + day, "utf8");
assert.match(md, /Failed questions/); assert.match(md, /code likho|wrote code/); assert.match(md, /HTTP 503/);
const saved = JSON.parse(fs.readFileSync("/tmp/at_saved.json", "utf8")).save;
assert.equal(saved.summary.total, QUESTIONS.length); assert.ok(saved.summary.fail > 0);
// the AI says "not available" every time: the run must stop early, say so, and exit 4
allDown = true; process.env.ALL = ""; process.env.PER_RUN = "12"; process.env.CONCURRENCY = "1"; process.env.OUT = "/tmp/at_out2";
const r2 = await new Promise((res) => { const c = spawn("node", ["autotest/run.mjs"], { env: process.env }); c.on("close", (status) => res({ status })); });
srv.close();
assert.equal(r2.status, 4, "stops with the AI-limit code");
const j2 = JSON.parse(fs.readFileSync("/tmp/at_out2/" + fs.readdirSync("/tmp/at_out2").find((f) => f.startsWith("results-")), "utf8"));
assert.ok(j2.results.filter((x) => x.skipped).length >= 7, "the rest is skipped, not hammered");
console.log("autotest tests ok");

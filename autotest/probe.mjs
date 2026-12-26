// asks ONLY the AIs named in PROBE (default gemini,deepseek), one request each, and prints whether each one answered.
// uses the same tester headers as the question runner; prints no keys.
const API = (process.env.API_URL || "").replace(/\/$/, ""), KEY = process.env.ADMIN_KEY || "";
const list = (process.env.PROBE || "gemini,deepseek").split(",").map((x) => x.trim()).filter(Boolean);
for (const p of list) {
  try {
    const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", "x-tester": "1", "x-admin-key": KEY }, body: JSON.stringify({ mode: "text", message: "Say OK in one word.", provider: p, probe: true }), signal: AbortSignal.timeout(60000) });
    const j = await r.json().catch(() => ({}));
    console.log("PROBE", p, "HTTP", r.status, "| ok:", j.ok, "| key present:", j.keyPresent, "| key length:", j.keyLength, "| breaker open:", j.breakerOpen, "| ms:", j.ms, "| reply:", JSON.stringify(j.replyStart || ""), "| error:", JSON.stringify(j.error || j.message || ""));
  } catch (e) { console.log("PROBE", p, "failed:", String(e && e.message).slice(0, 100)); }
}

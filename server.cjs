const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const state = {
  title: "ALL TOKEN FISH IT & REBAY",
  ob: 5, kb: 1, bin: 100, duration: 60,
  status: "idle", remaining: 0, endsAt: null,
  highestBid: null, bids: [], rules: "Bid harus lebih tinggi dari harga tertinggi dan mengikuti kelipatan KB."
};
let tick = null;

function snapshot() {
  return { ...state, bids: state.bids.slice(0, 50) };
}
function publish() { io.emit("state", snapshot()); }
function stopTimer() { if (tick) clearInterval(tick); tick = null; }
function finish() {
  stopTimer();
  state.status = "closed";
  state.remaining = 0;
  state.endsAt = null;
  publish();
}
function startTimer() {
  stopTimer();
  state.status = "live";
  state.remaining = state.duration;
  state.endsAt = Date.now() + state.duration * 1000;
  tick = setInterval(() => {
    state.remaining = Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000));
    if (state.remaining <= 0) finish();
    else publish();
  }, 250);
  publish();
}
function validBid(amount) {
  if (!Number.isFinite(amount) || amount <= 0) return false;
  const base = state.highestBid ? state.highestBid.amount : state.ob;
  return amount > base && amount % state.kb === 0 && amount >= state.ob;
}
app.get("/api/state", (_req, res) => res.json(snapshot()));
app.post("/api/settings", (req, res) => {
  if (state.status === "live") return res.status(409).json({ error: "Tutup atau selesaikan lelang sebelum mengubah pengaturan." });
  const { ob, kb, bin, duration, rules } = req.body;
  for (const [key, val] of Object.entries({ ob, kb, bin, duration })) {
    if (!Number.isFinite(Number(val)) || Number(val) <= 0) return res.status(400).json({ error: `Nilai ${key} tidak valid.` });
  }
  state.ob = Number(ob); state.kb = Number(kb); state.bin = Number(bin);
  state.duration = Math.floor(Number(duration));
  state.rules = String(rules || "");
  publish(); res.json(snapshot());
});
app.post("/api/start", (_req, res) => {
  if (state.status === "live") return res.status(409).json({ error: "Lelang sedang berjalan." });
  state.bids = []; state.highestBid = null;
  startTimer(); res.json(snapshot());
});
app.post("/api/pause", (_req, res) => {
  if (state.status !== "live") return res.status(409).json({ error: "Lelang tidak sedang berjalan." });
  state.remaining = Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000));
  stopTimer(); state.status = "paused"; state.endsAt = null; publish(); res.json(snapshot());
});
app.post("/api/resume", (_req, res) => {
  if (state.status !== "paused") return res.status(409).json({ error: "Timer tidak sedang dijeda." });
  state.endsAt = Date.now() + state.remaining * 1000;
  state.status = "live";
  tick = setInterval(() => {
    state.remaining = Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000));
    if (state.remaining <= 0) finish(); else publish();
  }, 250);
  publish(); res.json(snapshot());
});
app.post("/api/close", (_req, res) => { finish(); res.json(snapshot()); });
app.post("/api/reset", (_req, res) => {
  stopTimer(); state.status = "idle"; state.remaining = 0; state.endsAt = null;
  state.highestBid = null; state.bids = []; publish(); res.json(snapshot());
});
// Demo/test endpoint. Production TikTok connector should call this server-side after validating a real LIVE comment.
app.post("/api/bid", (req, res) => {
  if (state.status !== "live") return res.status(409).json({ error: "Lelang belum aktif atau sudah ditutup." });
  const amount = Number(req.body.amount);
  const user = String(req.body.username || "Guest").trim().slice(0, 40);
  const avatar = String(req.body.avatar || "").slice(0, 500);
  if (!validBid(amount)) return res.status(400).json({ error: `Bid harus lebih tinggi dan kelipatan ${state.kb}.` });
  if (amount >= state.bin) {
    const bid = { username: user, avatar, amount: state.bin, at: Date.now(), bin: true };
    state.bids.unshift(bid); state.highestBid = bid; publish(); finish();
    return res.json({ ok: true, bid, bin: true });
  }
  const bid = { username: user, avatar, amount, at: Date.now() };
  state.bids.unshift(bid); state.highestBid = bid; publish();
  res.json({ ok: true, bid });
});
io.on("connection", socket => socket.emit("state", snapshot()));
app.get("/overlay", (_req, res) => res.sendFile(path.join(__dirname, "public", "overlay.html")));
app.get("/healthz", (_req, res) => res.json({ ok: true }));
const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`ALL TOKEN server listening on ${port}`));

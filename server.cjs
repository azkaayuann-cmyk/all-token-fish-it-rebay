
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL belum dipasang di Render.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const rooms = new Map();
const timers = new Map();
const connections = new Map();

const makeId = () => crypto.randomBytes(4).toString("hex").toUpperCase();
const hashToken = token =>
  crypto.createHash("sha256").update(token).digest("hex");

function newState() {
  return {
    title: "ALL TOKEN FISH IT & REBAY",
    ob: 5,
    kb: 1,
    bin: 100,
    duration: 60,
    status: "idle",
    remaining: 0,
    endsAt: null,
    highestBid: null,
    bids: [],
    chats: [],
    rules: "Bid harus lebih tinggi dan mengikuti kelipatan KB."
  };
}

function publicState(state) {
  return { ...state };
}

async function saveRoom(room) {
  await pool.query(
    "UPDATE auction_rooms SET state = $1 WHERE id = $2",
    [JSON.stringify(room.state), room.id]
  );
}

function publish(room) {
  io.to("room:" + room.id).emit("state", publicState(room.state));
}

function stopTimer(id) {
  if (timers.has(id)) clearInterval(timers.get(id));
  timers.delete(id);
}

function finish(room) {
  stopTimer(room.id);
  room.state.status = "closed";
  room.state.remaining = 0;
  room.state.endsAt = null;
  publish(room);
  saveRoom(room).catch(console.error);
}

function startTimer(room) {
  stopTimer(room.id);
  room.state.status = "live";
  room.state.remaining = room.state.duration;
  room.state.endsAt = Date.now() + room.state.duration * 1000;

  const tick = setInterval(async () => {
    room.state.remaining = Math.max(
      0,
      Math.ceil((room.state.endsAt - Date.now()) / 1000)
    );

    if (room.state.remaining <= 0) {
      finish(room);
      return;
    }

    publish(room);
    try {
      await saveRoom(room);
    } catch (error) {
      console.error("Gagal menyimpan timer:", error.message);
    }
  }, 1000);

  timers.set(room.id, tick);
  publish(room);
  saveRoom(room).catch(console.error);
}

function validBid(state, amount) {
  if (!Number.isFinite(amount) || amount <= 0) return false;

  const first = !state.highestBid;
  const base = first ? state.ob : state.highestBid.amount;

  if (amount < state.ob) return false;
  if (!first && amount <= base) return false;

  // BIN bisa dibeli langsung jika nilainya mencapai harga BIN.
  if (amount >= state.bin) return true;

  return (amount - base) % state.kb === 0;
}

function addBid(room, username, amount) {
  const state = room.state;

  if (state.status !== "live") {
    return { error: "Lelang belum aktif atau sudah ditutup." };
  }

  if (!validBid(state, amount)) {
    return { error: `Bid tidak valid. Ikuti kelipatan KB ${state.kb}.` };
  }

  const isBin = amount >= state.bin;
  const bid = {
    username: String(username || "Guest").slice(0, 40),
    amount: isBin ? state.bin : amount,
    at: Date.now(),
    bin: isBin
  };

  state.bids.unshift(bid);
  state.bids = state.bids.slice(0, 100);
  state.highestBid = bid;

  publish(room);
  saveRoom(room).catch(console.error);

  if (isBin) finish(room);

  return { ok: true, bid, bin: isBin };
}

function getRoom(id) {
  return rooms.get(String(id || "").toUpperCase());
}

function authenticate(req, room) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  return !!token &&
    hashToken(token) === room.ownerHash;
}

function requireHost(req, res, room) {
  if (!room || !authenticate(req, room)) {
    res.status(401).json({ error: "Room tidak ditemukan atau token host salah." });
    return false;
  }
  return true;
}

app.get("/overlay/:id", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "overlay.html"));
});

app.get("/healthz", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

app.post("/api/rooms", async (_req, res) => {
  try {
    let id;
    do {
      id = makeId();
    } while (rooms.has(id));

    const token = crypto.randomBytes(32).toString("hex");
    const room = {
      id,
      ownerHash: hashToken(token),
      state: newState()
    };

    await pool.query(
      "INSERT INTO auction_rooms (id, owner_hash, state) VALUES ($1, $2, $3)",
      [id, room.ownerHash, JSON.stringify(room.state)]
    );

    rooms.set(id, room);

    res.json({
      ok: true,
      roomId: id,
      hostToken: token,
      state: publicState(room.state)
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Gagal membuat room." });
  }
});

app.get("/api/rooms/:id/state", (req, res) => {
  const room = getRoom(req.params.id);
  if (!room) return res.status(404).json({ error: "Room tidak ditemukan." });
  res.json(publicState(room.state));
});

app.post("/api/rooms/:id/settings", async (req, res) => {
  const room = getRoom(req.params.id);
  if (!requireHost(req, res, room)) return;

  if (room.state.status === "live") {
    return res.status(409).json({ error: "Selesaikan lelang sebelum mengubah pengaturan." });
  }

  const { ob, kb, bin, duration, rules, title } = req.body;
  const values = [ob, kb, bin, duration].map(Number);

  if (values.some(v => !Number.isFinite(v) || v <= 0)) {
    return res.status(400).json({ error: "Pengaturan angka tidak valid." });
  }

  if (values[2] <= values[0]) {
    return res.status(400).json({ error: "BIN harus lebih besar dari OB." });
  }

  room.state.ob = values[0];
  room.state.kb = values[1];
  room.state.bin = values[2];
  room.state.duration = Math.floor(values[3]);
  room.state.rules = String(rules || "").slice(0, 1000);
  room.state.title = String(title || room.state.title).slice(0, 100);

  await saveRoom(room);
  publish(room);
  res.json(publicState(room.state));
});

app.post("/api/rooms/:id/start", async (req, res) => {
  const room = getRoom(req.params.id);
  if (!requireHost(req, res, room)) return;

  if (room.state.status === "live") {
    return res.status(409).json({ error: "Lelang sedang berjalan." });
  }

  room.state.bids = [];
  room.state.highestBid = null;
  startTimer(room);
  res.json(publicState(room.state));
});

app.post("/api/rooms/:id/pause", async (req, res) => {
  const room = getRoom(req.params.id);
  if (!requireHost(req, res, room)) return;

  if (room.state.status !== "live") {
    return res.status(409).json({ error: "Lelang tidak sedang berjalan." });
  }

  room.state.remaining = Math.max(
    0,
    Math.ceil((room.state.endsAt - Date.now()) / 1000)
  );

  stopTimer(room.id);
  room.state.status = "paused";
  room.state.endsAt = null;

  await saveRoom(room);
  publish(room);
  res.json(publicState(room.state));
});

app.post("/api/rooms/:id/resume", (req, res) => {
  const room = getRoom(req.params.id);
  if (!requireHost(req, res, room)) return;

  if (room.state.status !== "paused") {
    return res.status(409).json({ error: "Timer tidak sedang dijeda." });
  }

  room.state.status = "live";
  room.state.endsAt = Date.now() + room.state.remaining * 1000;

  const tick = setInterval(() => {
    room.state.remaining = Math.max(
      0,
      Math.ceil((room.state.endsAt - Date.now()) / 1000)
    );
    if (room.state.remaining <= 0) finish(room);
    else publish(room);
  }, 1000);

  timers.set(room.id, tick);
  publish(room);
  saveRoom(room).catch(console.error);
  res.json(publicState(room.state));
});

app.post("/api/rooms/:id/close", async (req, res) => {
  const room = getRoom(req.params.id);
  if (!requireHost(req, res, room)) return;

  finish(room);
  res.json(publicState(room.state));
});

app.post("/api/rooms/:id/reset", async (req, res) => {
  const room = getRoom(req.params.id);
  if (!requireHost(req, res, room)) return;

  stopTimer(room.id);
  room.state.status = "idle";
  room.state.remaining = 0;
  room.state.endsAt = null;
  room.state.highestBid = null;
  room.state.bids = [];
  room.state.chats = [];

  await saveRoom(room);
  publish(room);
  res.json(publicState(room.state));
});

// Demo bid endpoint. Host token wajib disertakan.
app.post("/api/rooms/:id/bid", async (req, res) => {
  const room = getRoom(req.params.id);
  if (!requireHost(req, res, room)) return;

  const result = addBid(room, req.body.username, Number(req.body.amount));
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

// Connect ke LIVE publik menggunakan username streamer.
// Tidak meminta password atau login TikTok.
app.post("/api/rooms/:id/connect-tiktok", async (req, res) => {
  const room = getRoom(req.params.id);
  if (!requireHost(req, res, room)) return;

  const username = String(req.body.username || "")
    .trim()
    .replace(/^@/, "");

  if (!/^[a-zA-Z0-9._]{2,30}$/.test(username)) {
    return res.status(400).json({ error: "Username TikTok tidak valid." });
  }

  try {
    const old = connections.get(room.id);
    if (old) {
      try { await old.disconnect(); } catch (_) {}
      connections.delete(room.id);
    }

    const { TikTokLiveConnection, WebcastEvent } =
      await import("tiktok-live-connector");

    const connection = new TikTokLiveConnection(username);

    connection.on(WebcastEvent.CHAT, event => {
      const chat = {
        username: String(event.user?.displayId || "Viewer").slice(0, 40),
        text: String(event.content || "").slice(0, 300),
        at: Date.now()
      };

      room.state.chats.unshift(chat);
      room.state.chats = room.state.chats.slice(0, 50);

      io.to("room:" + room.id).emit("chat", chat);

      // Hanya komentar berupa angka yang diproses sebagai bid.
      if (/^\d+$/.test(chat.text.trim())) {
        const result = addBid(room, chat.username, Number(chat.text.trim()));
        if (result.error) {
          io.to("room:" + room.id).emit("bidError", {
            username: chat.username,
            message: result.error
          });
        }
      }
    });

    connection.on("disconnected", () => {
      io.to("room:" + room.id).emit("tiktokStatus", {
        connected: false,
        username
      });
      connections.delete(room.id);
    });

    await connection.connect();
    connections.set(room.id, connection);

    io.to("room:" + room.id).emit("tiktokStatus", {
      connected: true,
      username
    });

    res.json({ ok: true, username, message: "Koneksi LIVE berhasil dimulai." });
  } catch (error) {
    console.error("TikTok connection error:", error);
    res.status(500).json({
      error: "Gagal terhubung. Pastikan akun sedang LIVE dan username benar."
    });
  }
});

app.post("/api/rooms/:id/disconnect-tiktok", async (req, res) => {
  const room = getRoom(req.params.id);
  if (!requireHost(req, res, room)) return;

  const connection = connections.get(room.id);
  if (connection) {
    try { await connection.disconnect(); } catch (_) {}
    connections.delete(room.id);
  }

  io.to("room:" + room.id).emit("tiktokStatus", { connected: false });
  res.json({ ok: true });
});

io.on("connection", socket => {
  socket.on("joinRoom", id => {
    const room = getRoom(id);
    if (!room) return socket.emit("roomError", "Room tidak ditemukan.");

    for (const joined of socket.rooms) {
      if (joined.startsWith("room:")) socket.leave(joined);
    }

    socket.join("room:" + room.id);
    socket.emit("state", publicState(room.state));
  });
});

async function boot() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auction_rooms (
      id TEXT PRIMARY KEY,
      owner_hash TEXT NOT NULL,
      state JSONB NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  const result = await pool.query(
    "SELECT id, owner_hash, state FROM auction_rooms"
  );

  for (const row of result.rows) {
    const room = {
      id: row.id,
      ownerHash: row.owner_hash,
      state: row.state
    };

    rooms.set(room.id, room);

    // Pulihkan timer yang masih berjalan setelah server restart.
    if (room.state.status === "live" && room.state.endsAt) {
      room.state.remaining = Math.max(
        0,
        Math.ceil((room.state.endsAt - Date.now()) / 1000)
      );

      if (room.state.remaining <= 0) finish(room);
      else {
        const tick = setInterval(() => {
          room.state.remaining = Math.max(
            0,
            Math.ceil((room.state.endsAt - Date.now()) / 1000)
          );
          if (room.state.remaining <= 0) finish(room);
          else publish(room);
        }, 1000);

        timers.set(room.id, tick);
      }
    }
  }

  const port = process.env.PORT || 3000;
  server.listen(port, () => {
    console.log("ALL TOKEN MULTI-ROOM server listening on " + port);
    console.log("Rooms loaded:", rooms.size);
  });
}

boot().catch(error => {
  console.error("Server startup failed:", error);
  process.exit(1);
});

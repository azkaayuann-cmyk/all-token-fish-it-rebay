const socket = io();
const $ = id => document.getElementById(id);

let roomId = "";
let hostToken = "";
let isHost = false;
let currentState = null;

const money = n => Number(n || 0).toLocaleString("id-ID");

const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[c]));

function toast(message) {
  $("toast").textContent = message;
  $("toast").style.display = "block";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $("toast").style.display = "none", 2500);
}

function authHeaders() {
  return {
    "Content-Type": "application/json",
    "Authorization": "Bearer " + hostToken
  };
}

async function request(url, body = {}, auth = true) {
  const response = await fetch(url, {
    method: "POST",
    headers: auth ? authHeaders() : {"Content-Type":"application/json"},
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Permintaan gagal.");
  return data;
}

function showRoom(id, token = "") {
  roomId = id.toUpperCase();
  hostToken = token;
  isHost = Boolean(token);

  $("lobby").classList.add("hidden");
  $("dashboard").classList.remove("hidden");
  $("roomLabel").textContent = roomId;
  $("roleLabel").textContent = isHost ? "HOST / ADMIN" : "PENONTON";
  $("hostActions").classList.toggle("hidden", !isHost);
  $("hostOnly").classList.toggle("hidden", !isHost);
  $("viewerInfo").classList.toggle("hidden", isHost);
  $("hostPanel").classList.toggle("hidden", !isHost);

  $("overlayLink").textContent =
    location.origin + "/overlay/" + roomId;

  socket.emit("joinRoom", roomId);
}

async function createRoom() {
  try {
    const result = await request("/api/rooms", {}, false);
    const id = result.roomId;
    const token = result.hostToken;

    localStorage.setItem("azka_host_" + id, token);
    showRoom(id, token);
    toast("Room berhasil dibuat: " + id);
  } catch (error) {
    toast(error.message);
  }
}

function joinRoom() {
  const id = $("roomCode").value.trim().toUpperCase();
  if (!id) return toast("Masukkan kode room.");

  const token = localStorage.getItem("azka_host_" + id) || "";

  fetch("/api/rooms/" + encodeURIComponent(id) + "/state")
    .then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Room tidak ditemukan.");
      showRoom(id, token);
      render(data);
      toast("Berhasil masuk room.");
    })
    .catch(error => toast(error.message));
}

function render(state) {
  if (!state) return;
  currentState = state;

  $("status").textContent = ({
    idle: "BELUM DIMULAI",
    live: "LELANG BERJALAN",
    paused: "TIMER DIJEDA",
    closed: "LELANG SELESAI"
  })[state.status] || state.status;

  $("price").textContent = state.highestBid
    ? money(state.highestBid.amount)
    : "BELUM ADA BID";

  $("leader").textContent = state.highestBid
    ? "👑 @" + state.highestBid.username + " — BID TERTINGGI"
    : "Menunggu bid pertama...";

  $("obView").textContent = money(state.ob);
  $("kbView").textContent = money(state.kb);
  $("binView").textContent = money(state.bin);

  const seconds = Math.max(0, Number(state.remaining || 0));
  $("timer").textContent =
    String(Math.floor(seconds / 60)).padStart(2, "0") + ":" +
    String(seconds % 60).padStart(2, "0");

  $("timerHint").textContent = state.status === "live"
    ? "Timer sedang berjalan"
    : state.status === "closed"
      ? "Bid terkunci"
      : "Timer tidak berjalan";

  $("bids").innerHTML = state.bids?.length
    ? state.bids.map(b => `
      <div class="bid">
        <span>@${escapeHTML(b.username)} ${b.bin ? " • BIN" : ""}</span>
        <strong>${money(b.amount)}</strong>
      </div>`).join("")
    : "Belum ada bid.";

  if (isHost && $("settings")) {
    $("settings").elements.ob.value = state.ob;
    $("settings").elements.kb.value = state.kb;
    $("settings").elements.bin.value = state.bin;
    $("settings").elements.duration.value = state.duration;
    $("settings").elements.rules.value = state.rules || "";
  }

  $("chats").innerHTML = state.chats?.length
    ? state.chats.map(c => `
      <div class="chat">
        <b>@${escapeHTML(c.username)}</b>
        <span>${escapeHTML(c.text)}</span>
      </div>`).join("")
    : "Belum ada chat.";
}

socket.on("state", render);

socket.on("chat", chat => {
  if (!currentState) return;
  currentState.chats = currentState.chats || [];
  currentState.chats.unshift(chat);
  currentState.chats = currentState.chats.slice(0, 50);

  $("chats").innerHTML = currentState.chats.map(c => `
    <div class="chat">
      <b>@${escapeHTML(c.username)}</b>
      <span>${escapeHTML(c.text)}</span>
    </div>`).join("");
});

socket.on("tiktokStatus", data => {
  $("tiktokStatus").textContent = data.connected
    ? "Terhubung ke @" + data.username
    : "Tidak terhubung";
});

socket.on("bidError", data => {
  toast("Bid @" + data.username + ": " + data.message);
});

socket.on("roomError", message => toast(message));

async function hostAction(action, body = {}) {
  if (!roomId || !isHost) return toast("Akses host diperlukan.");

  try {
    await request("/api/rooms/" + roomId + "/" + action, body);
    toast("Berhasil.");
  } catch (error) {
    toast(error.message);
  }
}

$("createRoom").addEventListener("click", createRoom);
$("joinRoom").addEventListener("click", joinRoom);

$("copyRoom").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(roomId);
    toast("Kode room disalin.");
  } catch (_) {
    toast("Kode room: " + roomId);
  }
});

$("leaveRoom").addEventListener("click", () => {
  socket.disconnect();
  location.reload();
});

$("start").addEventListener("click", () => hostAction("start"));
$("pause").addEventListener("click", () => hostAction("pause"));
$("resume").addEventListener("click", () => hostAction("resume"));
$("close").addEventListener("click", () => hostAction("close"));

$("reset").addEventListener("click", () => {
  if (confirm("Yakin ingin reset lelang room ini?")) hostAction("reset");
});

$("settings").addEventListener("submit", async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.target));

  for (const key of ["ob", "kb", "bin", "duration"]) {
    data[key] = Number(data[key]);
  }

  await hostAction("settings", data);
});

$("connectTikTok").addEventListener("click", async () => {
  const username = $("tiktokUsername").value.trim();
  if (!username) return toast("Masukkan username TikTok.");

  try {
    const result = await request(
      "/api/rooms/" + roomId + "/connect-tiktok",
      { username }
    );
    $("tiktokStatus").textContent = result.message;
    toast(result.message);
  } catch (error) {
    toast(error.message);
  }
});

$("disconnectTikTok").addEventListener("click", async () => {
  try {
    await request("/api/rooms/" + roomId + "/disconnect-tiktok");
    $("tiktokStatus").textContent = "Tidak terhubung";
    toast("Koneksi diputus.");
  } catch (error) {
    toast(error.message);
  }
});

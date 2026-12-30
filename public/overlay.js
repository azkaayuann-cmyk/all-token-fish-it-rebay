const socket = io();
const roomId = decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() || "").toUpperCase();
const el = id => document.getElementById(id);
const money = value => Number(value || 0).toLocaleString("id-ID");

if (!roomId) {
  el("status").textContent = "KODE ROOM TIDAK ADA";
} else {
  socket.on("connect", () => socket.emit("joinRoom", roomId));
}

socket.on("state", state => {
  el("status").textContent = ({
    idle: "BELUM DIMULAI",
    live: "LELANG BERJALAN",
    paused: "TIMER DIJEDA",
    closed: "LELANG SELESAI"
  })[state.status] || state.status;

  el("status").className = "pill" + (state.status === "live" ? " live" : "");
  el("price").textContent = state.highestBid
    ? money(state.highestBid.amount)
    : "BELUM ADA PENAWARAN";
  el("leader").textContent = state.highestBid
    ? "👑 @" + state.highestBid.username + " — BID TERTINGGI"
    : "Menunggu bid pertama…";

  const seconds = Math.max(0, Number(state.remaining || 0));
  el("timer").textContent =
    String(Math.floor(seconds / 60)).padStart(2, "0") + ":" +
    String(seconds % 60).padStart(2, "0");
});

socket.on("roomError", message => {
  el("status").textContent = message || "ROOM TIDAK DITEMUKAN";
});

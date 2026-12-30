const socket=io();
const el=id=>document.getElementById(id);
const fmt=n=>`${Number(n).toLocaleString("id-ID")}K`;
function render(s){
 el("status").textContent=({idle:"BELUM DIMULAI",live:"LELANG BERJALAN",paused:"TIMER DIJEDA",closed:"LELANG SELESAI"})[s.status]||s.status;
 el("status").className="pill "+(s.status==="live"?"live":"");
 el("price").textContent=s.highestBid?fmt(s.highestBid.amount):"BELUM ADA PENAWARAN";
 el("leader").textContent=s.highestBid?`👑 @${s.highestBid.username} — BID TERTINGGI`:"Menunggu bid pertama…";
 el("obView").textContent=fmt(s.ob);el("kbView").textContent=fmt(s.kb);el("binView").textContent=fmt(s.bin);
 el("timer").textContent=`${String(Math.floor(s.remaining/60)).padStart(2,"0")}:${String(s.remaining%60).padStart(2,"0")}`;
 el("timerHint").textContent=s.status==="live"?"Timer terus berjalan — tidak reset saat ada bid":s.status==="closed"?"Bid terkunci":"Timer belum berjalan";
 el("bidCount").textContent=`${s.bids.length} BID`;
 el("bids").innerHTML=s.bids.length?s.bids.map(b=>`<div class="bidrow"><div class="avatar">${b.avatar?`<img src="${escapeHtml(b.avatar)}">`:escapeHtml((b.username||"?").slice(0,1).toUpperCase())}</div><div class="biduser">@${escapeHtml(b.username)}<small>${new Date(b.at).toLocaleTimeString("id-ID")}</small></div><div class="bidamount">${fmt(b.amount)}</div></div>`).join(""):'<div class="empty">Belum ada penawaran.</div>';
}
function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
socket.on("state",render);
async function action(url){try{const r=await fetch(url,{method:"POST"});const d=await r.json();if(!r.ok)throw Error(d.error||"Gagal");toast("Berhasil");}catch(e){toast(e.message)}}
function toast(t){el("toast").textContent=t;el("toast").classList.add("show");setTimeout(()=>el("toast").classList.remove("show"),2200)}
el("settings").addEventListener("submit",async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));for(const k of ["ob","kb","bin","duration"])data[k]=Number(data[k]);try{const r=await fetch("/api/settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});const d=await r.json();if(!r.ok)throw Error(d.error);toast("Pengaturan tersimpan");}catch(x){toast(x.message)}});
el("overlayUrl").textContent=location.origin+"/overlay";
function copyOverlay(){navigator.clipboard.writeText(location.origin+"/overlay").then(()=>toast("Link overlay disalin")).catch(()=>toast("Salin link secara manual"))}
fetch("/api/state").then(r=>r.json()).then(render);
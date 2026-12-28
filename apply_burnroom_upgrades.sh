#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="${1:-.}"
cd "$REPO_DIR"
mkdir -p public

cat <<'SERVER_EOF' > server.js
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const WebSocket = require("ws");

const PORT = process.env.PORT || 3000;
const GATE_CODE = (process.env.BURNROOM_GATE_CODE || "BURN-2026").trim();
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const COOKIE_NAME = "br_ephemeral_session";

const allowedOrigins = [
  "https://pdc-5-burn-room.vercel.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000"
];

const staticFiles = {
  "/": { file: "login.html", type: "text/html; charset=utf-8" },
  "/login.html": { file: "login.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/join.html": { file: "join.html", type: "text/html; charset=utf-8" },
  "/room.html": { file: "room.html", type: "text/html; charset=utf-8" },
  "/about.html": { file: "about.html", type: "text/html; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
  "/style-bg.js": { file: "style-bg.js", type: "application/javascript; charset=utf-8" },
  "/auth-guard.js": { file: "auth-guard.js", type: "application/javascript; charset=utf-8" },
  "/crypto.js": { file: "crypto.js", type: "application/javascript; charset=utf-8" },
  "/create.js": { file: "create.js", type: "application/javascript; charset=utf-8" },
  "/join.js": { file: "join.js", type: "application/javascript; charset=utf-8" },
  "/room.js": { file: "room.js", type: "application/javascript; charset=utf-8" }
};

const rooms = new Map();

function signToken(alias) {
  const payload = Buffer.from(JSON.stringify({ alias, exp: Date.now() + 1000 * 60 * 60 * 12 })).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return payload + "." + sig;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  if (sig !== expected) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function getCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(name + "=")) return decodeURIComponent(trimmed.slice(name.length + 1));
  }
  return null;
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

function broadcast(room, data, skipSocket) {
  const message = JSON.stringify(data);
  for (const client of room.users) {
    if (client !== skipSocket && client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

function destroyRoom(roomId, reason) {
  const room = rooms.get(roomId);
  if (!room) return;
  clearTimeout(room.timer);
  rooms.delete(roomId);
  const payload = JSON.stringify({ type: "roomClosed", reason });
  for (const client of room.users) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
      client.close();
    }
  }
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const cleanPath = (req.url || "/").split("?")[0];
  if (cleanPath === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET" && cleanPath === "/health") {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && cleanPath === "/api/rtc-config") {
    const turnUrl = process.env.TURN_URL || "";
    const turnUser = process.env.TURN_USERNAME || "";
    const turnPass = process.env.TURN_CREDENTIAL || "";
    const iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
    if (turnUrl) {
      iceServers.push(turnUser ? { urls: turnUrl, username: turnUser, credential: turnPass } : { urls: turnUrl });
    }
    return sendJson(res, 200, { iceServers });
  }

  if (req.method === "POST" && cleanPath === "/api/auth/login") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const parsed = JSON.parse(body || "{}");
        const code = String(parsed.code || "").trim();
        const alias = String(parsed.alias || "Ghost").trim().slice(0, 18) || "Ghost";
        if (code !== GATE_CODE) {
          return sendJson(res, 401, { ok: false, message: "Invalid ephemeral gate code." });
        }
        const token = signToken(alias);
        res.setHeader("Set-Cookie", `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=43200`);
        sendJson(res, 200, { ok: true, alias });
      } catch {
        sendJson(res, 400, { ok: false, message: "Bad request." });
      }
    });
    return;
  }

  if (req.method === "POST" && cleanPath === "/api/auth/logout") {
    res.setHeader("Set-Cookie", `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && cleanPath === "/api/auth/me") {
    const session = verifyToken(getCookie(req, COOKIE_NAME));
    return sendJson(res, 200, { authenticated: Boolean(session), alias: session ? session.alias : null });
  }

  if (req.method === "POST" && cleanPath === "/api/rooms") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const data = JSON.parse(body || "{}");
        const roomId = String(data.roomId || "").toLowerCase().trim();
        const minutes = Number(data.minutes);
        if (!/^[a-z0-9]{4,16}$/.test(roomId)) return sendJson(res, 400, { error: "Invalid room id." });
        if (![5, 10, 15, 30, 60].includes(minutes)) return sendJson(res, 400, { error: "Invalid timer." });
        if (rooms.has(roomId)) return sendJson(res, 409, { error: "Room already exists." });

        const expiresAt = Date.now() + minutes * 60 * 1000;
        const timer = setTimeout(() => destroyRoom(roomId, "expired"), expiresAt - Date.now());
        rooms.set(roomId, { id: roomId, expiresAt, users: [], timer });
        sendJson(res, 201, { ok: true, roomId, expiresAt });
      } catch {
        sendJson(res, 400, { error: "Bad request." });
      }
    });
    return;
  }

  const fileInfo = staticFiles[cleanPath];
  if (!fileInfo) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const filePath = path.join(__dirname, "public", fileInfo.file);
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Server error");
      return;
    }
    res.writeHead(200, { "Content-Type": fileInfo.type });
    res.end(content);
  });
});

const wss = new WebSocket.Server({ server, maxPayload: 262144 });

wss.on("connection", (ws, req) => {
  const url = new URL(req.url || "", "http://localhost");
  const roomId = (url.searchParams.get("room") || "").toLowerCase().trim();
  const room = rooms.get(roomId);
  if (!room || Date.now() >= room.expiresAt) {
    ws.close(1008, "Room unavailable");
    return;
  }

  room.users.push(ws);
  broadcast(room, { type: "peerJoined", count: room.users.length });

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || typeof msg.type !== "string") return;

    if (msg.type === "chat" || msg.type === "voice" || msg.type === "webrtc") {
      broadcast(room, msg, ws);
    } else if (msg.type === "burn") {
      destroyRoom(roomId, "burned");
    }
  });

  ws.on("close", () => {
    room.users = room.users.filter((u) => u !== ws);
    if (room.users.length === 0) {
      destroyRoom(roomId, "empty");
    } else {
      broadcast(room, { type: "peerLeft", count: room.users.length });
    }
  });
});

server.listen(PORT, () => {
  console.log(`BurnRoom running on http://localhost:${PORT} (Gate code: ${GATE_CODE})`);
});
SERVER_EOF

cat <<'BG_EOF' > public/style-bg.js
(function () {
  const canvas = document.getElementById("ambientCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let w, h;
  function resize() {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener("resize", resize);
  const orbs = Array.from({ length: 5 }, (_, i) => ({
    x: Math.random() * w, y: Math.random() * h,
    r: 180 + i * 55, dx: (Math.random() - 0.5) * 0.45, dy: (Math.random() - 0.5) * 0.45
  }));
  function draw() {
    ctx.clearRect(0, 0, w, h);
    for (const o of orbs) {
      o.x += o.dx; o.y += o.dy;
      if (o.x < -o.r) o.x = w + o.r; if (o.x > w + o.r) o.x = -o.r;
      if (o.y < -o.r) o.y = h + o.r; if (o.y > h + o.r) o.y = -o.r;
      const g = ctx.createRadialGradient(o.x, o.y, 10, o.x, o.y, o.r);
      g.addColorStop(0, "rgba(245, 158, 11, 0.11)");
      g.addColorStop(1, "rgba(245, 158, 11, 0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2); ctx.fill();
    }
    requestAnimationFrame(draw);
  }
  draw();
})();
BG_EOF

cat <<'GUARD_EOF' > public/auth-guard.js
(async function () {
  try {
    const res = await fetch("/api/auth/me");
    const data = await res.json();
    if (!data.authenticated) {
      window.location.replace("/login.html");
      return;
    }
    if (data.alias) sessionStorage.setItem("br_alias", data.alias);
  } catch {
    window.location.replace("/login.html");
  }
  const logoutBtn = document.getElementById("logoutBtn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      sessionStorage.clear();
      await fetch("/api/auth/logout", { method: "POST" });
      window.location.href = "/login.html";
    });
  }
})();
GUARD_EOF

cat <<'LOGIN_EOF' > public/login.html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Gate Login — BurnRoom</title>
  <link rel="stylesheet" href="/style.css" />
</head>
<body class="br-body">
  <canvas id="ambientCanvas" class="br-canvas"></canvas>
  <header class="br-nav">
    <a href="/login.html" class="br-brand"><span class="br-dot"></span>BurnRoom</a>
    <nav class="br-links"><a href="/about.html">Zero-Store Proof</a></nav>
  </header>
  <main class="br-gate-wrap">
    <section class="br-editorial-hero">
      <p class="br-kicker">CONFIDENTIAL SESSION GATE</p>
      <h1>Enter a room that <em>never existed</em> on disk.</h1>
      <p class="br-lead">Zero chat logs, zero voice recordings, and zero account history stored anywhere.</p>
      <div class="br-metrics">
        <div><strong>0 B</strong><span>DB Storage</span></div>
        <div><strong>AES-GCM</strong><span>Payload Crypto</span></div>
        <div><strong>P2P</strong><span>Anon Video</span></div>
      </div>
    </section>
    <form id="gateForm" class="br-gate-panel">
      <h2>Ephemeral Gate Login</h2>
      <p class="br-muted">Default code: <code>BURN-2026</code></p>
      <label class="br-label" for="aliasInput">Temporary Alias</label>
      <input id="aliasInput" class="br-input" type="text" placeholder="e.g. Ghost-07" maxlength="18" />
      <label class="br-label" for="gateCodeInput">Gate Passcode</label>
      <input id="gateCodeInput" class="br-input" type="password" required placeholder="BURN-2026" />
      <div id="gateErr" class="br-error"></div>
      <button class="br-primary-btn" type="submit">Unlock Workspace -></button>
    </form>
  </main>
  <footer class="br-footer">
    <span>PDC5 BurnRoom · RAM-only relay · Zero DB</span>
    <span>Ctrl+Shift+B Panic Burn · Privacy Veil</span>
  </footer>
  <script src="/style-bg.js"></script>
  <script>
    document.getElementById("gateForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = document.getElementById("gateErr");
      err.textContent = "";
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          alias: document.getElementById("aliasInput").value,
          code: document.getElementById("gateCodeInput").value
        })
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        sessionStorage.setItem("br_alias", data.alias);
        window.location.href = "/index.html";
      } else {
        err.textContent = data.message || "Access denied.";
      }
    });
  </script>
</body>
</html>
LOGIN_EOF

cat <<'ABOUT_EOF' > public/about.html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Zero-Store Proof — BurnRoom</title>
  <link rel="stylesheet" href="/style.css" />
</head>
<body class="br-body">
  <canvas id="ambientCanvas" class="br-canvas"></canvas>
  <header class="br-nav">
    <a href="/index.html" class="br-brand"><span class="br-dot"></span>BurnRoom</a>
    <nav class="br-links">
      <a href="/index.html">Rooms</a>
      <a href="/about.html">Zero-Store Proof</a>
      <button id="logoutBtn" class="br-ghost-btn" type="button">Logout</button>
    </nav>
  </header>
  <main class="br-page">
    <p class="br-kicker">ARCHITECTURE &amp; PRIVACY</p>
    <h1 class="br-page-title">How BurnRoom stays <em>confidential</em>.</h1>
    <div class="br-prose-grid">
      <article><h3>No Database</h3><p>Rooms live in RAM with auto-burn timers and instant wipe on <code>Ctrl+Shift+B</code> or Burn.</p></article>
      <article><h3>Encrypted Voice &amp; Text</h3><p>Messages and WebM voice notes are encrypted client-side with AES-GCM before relay.</p></article>
      <article><h3>Anonymous Video Call</h3><p>WebRTC peer connections negotiate directly between browsers with optional privacy blur.</p></article>
    </div>
  </main>
  <footer class="br-footer">
    <span>PDC5 BurnRoom · RAM-only relay · Zero DB</span>
    <span>WebRTC P2P Anonymous Video · AES-GCM Voice &amp; Text</span>
  </footer>
  <script src="/style-bg.js"></script>
  <script src="/auth-guard.js"></script>
</body>
</html>
ABOUT_EOF

cat <<'ROOM_HTML_EOF' > public/room.html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>BurnRoom — Live Ephemeral Stage</title>
  <link rel="stylesheet" href="/style.css" />
</head>
<body class="br-body">
  <canvas id="ambientCanvas" class="br-canvas"></canvas>
  <div id="privacyVeil" class="br-veil" hidden>Session veiled — click or focus to resume</div>
  <header class="br-nav">
    <a href="/index.html" class="br-brand"><span class="br-dot"></span>BurnRoom</a>
    <nav class="br-links">
      <a href="/index.html">Rooms</a>
      <a href="/about.html">Zero-Store Proof</a>
      <button id="logoutBtn" class="br-ghost-btn" type="button">Logout</button>
    </nav>
  </header>
  <main class="br-room-layout">
    <section class="br-video-stage">
      <div class="br-stage-top">
        <span id="roomMeta">Room: ---</span>
        <span id="peerStatus" class="br-pill">Waiting for peer</span>
        <button id="burnBtn" class="br-danger-btn" type="button">Burn Room (Ctrl+Shift+B)</button>
      </div>
      <div class="br-videos">
        <video id="remoteVideo" autoplay playsinline class="br-video-main"></video>
        <video id="localVideo" autoplay muted playsinline class="br-video-pip"></video>
      </div>
      <div class="br-call-bar">
        <button id="startCallBtn" class="br-primary-btn" type="button">Start Anon Video</button>
        <button id="toggleBlurBtn" class="br-ghost-btn" type="button">Privacy Mask</button>
        <button id="hangupBtn" class="br-ghost-btn" type="button">End Call</button>
      </div>
    </section>
    <section class="br-chat-stream">
      <div id="messages" class="br-messages"></div>
      <form id="chatForm" class="br-composer">
        <input id="msgInput" class="br-input" type="text" placeholder="Type encrypted message..." autocomplete="off" />
        <button id="voiceBtn" class="br-ghost-btn" type="button">Voice Note</button>
        <button class="br-primary-btn" type="submit">Send</button>
      </form>
    </section>
  </main>
  <script src="/style-bg.js"></script>
  <script src="/auth-guard.js"></script>
  <script src="/crypto.js"></script>
  <script src="/room.js"></script>
</body>
</html>
ROOM_HTML_EOF

cat <<'ROOM_JS_EOF' > public/room.js
(async function () {
  const params = new URLSearchParams(window.location.search);
  const roomId = (params.get("room") || params.get("id") || "").toLowerCase();
  const keyText = location.hash.replace(/^#/, "");
  if (!roomId || !keyText) return;

  const roomKey = await importRoomKey(keyText);
  const safetyCode = await getSafetyCode(keyText);
  document.getElementById("roomMeta").textContent = `Room ${roomId} · Safety ${safetyCode}`;

  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${location.host}/?room=${encodeURIComponent(roomId)}`);
  const messagesEl = document.getElementById("messages");
  const peerStatus = document.getElementById("peerStatus");
  const veil = document.getElementById("privacyVeil");

  let rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
  try {
    const cfgRes = await fetch("/api/rtc-config");
    if (cfgRes.ok) rtcConfig = await cfgRes.json();
  } catch {}

  function appendText(sender, text) {
    const div = document.createElement("div");
    div.className = "br-msg";
    div.innerHTML = `<strong>${escapeHtml(sender)}:</strong> <span></span>`;
    div.querySelector("span").textContent = text;
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  function appendVoice(sender, base64Audio) {
    const div = document.createElement("div");
    div.className = "br-msg";
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.src = "data:audio/webm;base64," + base64Audio;
    div.innerHTML = `<strong>${escapeHtml(sender)} (Voice):</strong> `;
    div.appendChild(audio);
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  let pc = null;
  let localStream = null;

  async function ensurePeerConnection() {
    if (pc) return pc;
    pc = new RTCPeerConnection(rtcConfig);
    pc.onicecandidate = (ev) => {
      if (ev.candidate && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "webrtc", signal: { candidate: ev.candidate } }));
      }
    };
    pc.ontrack = (ev) => {
      document.getElementById("remoteVideo").srcObject = ev.streams[0];
    };
    if (!localStream) {
      localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      document.getElementById("localVideo").srcObject = localStream;
    }
    localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
    return pc;
  }

  function hangup() {
    if (pc) { pc.close(); pc = null; }
    if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
    document.getElementById("localVideo").srcObject = null;
    document.getElementById("remoteVideo").srcObject = null;
    peerStatus.textContent = "Call ended";
  }

  document.getElementById("startCallBtn").addEventListener("click", async () => {
    const conn = await ensurePeerConnection();
    const offer = await conn.createOffer();
    await conn.setLocalDescription(offer);
    ws.send(JSON.stringify({ type: "webrtc", signal: { sdp: conn.localDescription } }));
    peerStatus.textContent = "Calling peer...";
  });

  document.getElementById("toggleBlurBtn").addEventListener("click", () => {
    document.getElementById("localVideo").classList.toggle("br-blur");
    document.getElementById("remoteVideo").classList.toggle("br-blur");
  });

  document.getElementById("hangupBtn").addEventListener("click", () => {
    hangup();
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "webrtc", signal: { hangup: true } }));
  });

  function triggerPanicBurn() {
    messagesEl.innerHTML = "";
    sessionStorage.clear();
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "burn" }));
    hangup();
    window.location.replace("/login.html");
  }

  document.getElementById("burnBtn").addEventListener("click", triggerPanicBurn);

  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "b") {
      e.preventDefault();
      triggerPanicBurn();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (veil) veil.hidden = !document.hidden;
  });
  if (veil) veil.addEventListener("click", () => { veil.hidden = true; });

  ws.onmessage = async (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === "peerJoined") {
      peerStatus.textContent = `${msg.count} in room`;
    } else if (msg.type === "chat") {
      const plain = await decryptMessage(roomKey, msg.iv, msg.data);
      appendText(plain.alias || "Peer", plain.text);
    } else if (msg.type === "voice") {
      const plain = await decryptMessage(roomKey, msg.iv, msg.data);
      appendVoice(plain.alias || "Peer", plain.audioBase64);
    } else if (msg.type === "webrtc") {
      const s = msg.signal || {};
      if (s.hangup) { hangup(); return; }
      const conn = await ensurePeerConnection();
      if (s.sdp) {
        await conn.setRemoteDescription(new RTCSessionDescription(s.sdp));
        if (s.sdp.type === "offer") {
          const answer = await conn.createAnswer();
          await conn.setLocalDescription(answer);
          ws.send(JSON.stringify({ type: "webrtc", signal: { sdp: conn.localDescription } }));
        }
        peerStatus.textContent = "Connected (P2P)";
      } else if (s.candidate) {
        await conn.addIceCandidate(new RTCIceCandidate(s.candidate)).catch(() => {});
      }
    } else if (msg.type === "roomClosed") {
      messagesEl.innerHTML = "";
      hangup();
      appendText("System", `Room wiped (${msg.reason}). Zero data retained.`);
    }
  };

  document.getElementById("chatForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("msgInput");
    const text = input.value.trim();
    if (!text || ws.readyState !== WebSocket.OPEN) return;
    const alias = sessionStorage.getItem("br_alias") || "Anon";
    const enc = await encryptMessage(roomKey, { alias, text });
    ws.send(JSON.stringify({ type: "chat", iv: enc.iv, data: enc.data }));
    appendText(alias, text);
    input.value = "";
  });

  let recorder = null, chunks = [];
  const voiceBtn = document.getElementById("voiceBtn");
  voiceBtn.addEventListener("click", async () => {
    if (!recorder || recorder.state === "inactive") {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: "audio/webm" });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const alias = sessionStorage.getItem("br_alias") || "Anon";
        const enc = await encryptMessage(roomKey, { alias, audioBase64: btoa(bin) });
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "voice", iv: enc.iv, data: enc.data }));
        appendVoice(alias, btoa(bin));
        voiceBtn.textContent = "Voice Note";
      };
      recorder.start();
      voiceBtn.textContent = "Stop & Send";
    } else {
      recorder.stop();
    }
  });
})();
ROOM_JS_EOF

cat <<'CSS_EOF' >> public/style.css
.br-body { margin: 0; font-family: "Inter", system-ui, sans-serif; background: #090b10; color: #f3f4f6; min-height: 100vh; overflow-x: hidden; }
.br-canvas { position: fixed; inset: 0; z-index: -1; pointer-events: none; }
.br-veil { position: fixed; inset: 0; z-index: 999; backdrop-filter: blur(22px); background: rgba(9, 11, 16, 0.88); display: grid; place-items: center; color: #fbbf24; font-weight: 700; cursor: pointer; }
.br-nav { display: flex; justify-content: space-between; align-items: center; padding: 18px 6vw; border-bottom: 1px solid rgba(255,255,255,0.08); backdrop-filter: blur(12px); position: sticky; top: 0; z-index: 20; }
.br-brand { font-weight: 700; letter-spacing: 0.04em; color: #fbbf24; text-decoration: none; display: flex; gap: 10px; align-items: center; }
.br-dot { width: 9px; height: 9px; border-radius: 50%; background: #f59e0b; box-shadow: 0 0 14px #f59e0b; }
.br-links { display: flex; gap: 22px; align-items: center; }
.br-links a { color: #cbd5e1; text-decoration: none; font-size: 0.92rem; }
.br-gate-wrap { display: grid; grid-template-columns: 1.2fr 0.8fr; gap: 48px; padding: 72px 6vw; align-items: center; }
.br-editorial-hero h1 { font-size: clamp(2.4rem, 4.5vw, 4rem); line-height: 1.05; margin: 12px 0 18px; }
.br-editorial-hero em { color: #fbbf24; font-style: italic; }
.br-kicker { color: #fbbf24; font-size: 0.78rem; letter-spacing: 0.18em; text-transform: uppercase; }
.br-metrics { display: flex; gap: 36px; margin-top: 28px; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 20px; }
.br-metrics strong { display: block; font-size: 1.4rem; color: #fbbf24; }
.br-gate-panel { padding: 28px 0 28px 32px; border-left: 1px solid rgba(245,158,11,0.35); display: flex; flex-direction: column; gap: 12px; }
.br-input { width: 100%; padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: rgba(15,23,42,0.7); color: #fff; }
.br-primary-btn { padding: 12px 18px; border-radius: 10px; border: none; background: linear-gradient(135deg, #f59e0b, #d97706); color: #090b10; font-weight: 700; cursor: pointer; }
.br-ghost-btn { padding: 10px 14px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.18); background: transparent; color: #e2e8f0; cursor: pointer; }
.br-danger-btn { padding: 8px 14px; border-radius: 8px; border: 1px solid rgba(248,113,113,0.45); background: rgba(239,68,68,0.15); color: #fca5a5; cursor: pointer; }
.br-room-layout { display: grid; grid-template-columns: 1.3fr 0.7fr; gap: 28px; padding: 28px 6vw 64px; min-height: 75vh; }
.br-videos { position: relative; border-radius: 18px; overflow: hidden; background: #05070c; aspect-ratio: 16/9; border: 1px solid rgba(255,255,255,0.1); }
.br-video-main { width: 100%; height: 100%; object-fit: cover; }
.br-video-pip { position: absolute; right: 16px; bottom: 16px; width: 28%; border-radius: 12px; border: 1px solid rgba(251,191,36,0.5); }
.br-blur { filter: blur(18px); }
.br-call-bar { display: flex; gap: 12px; margin-top: 14px; flex-wrap: wrap; }
.br-chat-stream { display: flex; flex-direction: column; border-left: 1px solid rgba(255,255,255,0.1); padding-left: 24px; }
.br-messages { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; max-height: 56vh; }
.br-composer { display: flex; gap: 8px; margin-top: 12px; }
.br-prose-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px; margin-top: 28px; }
.br-page { padding: 56px 6vw; }
.br-footer { display: flex; justify-content: space-between; padding: 22px 6vw; border-top: 1px solid rgba(255,255,255,0.08); color: #94a3b8; font-size: 0.85rem; }
.br-error { color: #f87171; min-height: 20px; font-size: 0.9rem; }
@media (max-width: 900px) { .br-gate-wrap, .br-room-layout, .br-prose-grid { grid-template-columns: 1fr; } }
CSS_EOF

echo "BurnRoom upgrades applied."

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
    div.className = "br-msg br-msg-voice";
    const head = document.createElement("div");
    head.className = "br-voice-head";
    head.innerHTML = `<span class="br-voice-tag">VOICE</span><strong>${escapeHtml(sender)}</strong>`;
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.preload = "metadata";
    audio.className = "br-voice-audio";
    audio.src = "data:audio/webm;base64," + base64Audio;
    div.appendChild(head);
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

  function hideVeil() { if (veil) { veil.hidden = true; veil.style.display = "none"; } }
  function showVeil() { if (veil) { veil.hidden = false; veil.style.display = "grid"; } }
  hideVeil();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) showVeil();
    else hideVeil();
  });
  window.addEventListener("focus", hideVeil);
  if (veil) {
    veil.addEventListener("click", hideVeil);
    veil.addEventListener("pointerdown", hideVeil);
  }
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

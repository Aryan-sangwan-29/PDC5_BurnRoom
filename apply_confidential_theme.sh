#!/usr/bin/env bash
set -euo pipefail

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
  const orbs = [
    { x: 0.18, y: 0.22, r: 260, dx: 0.00018, dy: 0.00012, c: "rgba(16, 185, 129, 0.075)" },
    { x: 0.82, y: 0.30, r: 300, dx: -0.00014, dy: 0.00015, c: "rgba(56, 189, 248, 0.055)" },
    { x: 0.52, y: 0.82, r: 280, dx: 0.00011, dy: -0.00013, c: "rgba(148, 163, 184, 0.05)" }
  ];
  function draw() {
    ctx.clearRect(0, 0, w, h);
    for (const o of orbs) {
      o.x += o.dx; o.y += o.dy;
      if (o.x < -0.2 || o.x > 1.2) o.dx *= -1;
      if (o.y < -0.2 || o.y > 1.2) o.dy *= -1;
      const cx = o.x * w, cy = o.y * h;
      const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, o.r);
      g.addColorStop(0, o.c);
      g.addColorStop(1, "rgba(7, 10, 15, 0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, o.r, 0, Math.PI * 2); ctx.fill();
    }
    requestAnimationFrame(draw);
  }
  draw();
})();
BG_EOF

node -e '
const fs = require("fs");
let js = fs.readFileSync("public/room.js", "utf8");
js = js.replace(
`  function appendVoice(sender, base64Audio) {
    const div = document.createElement("div");
    div.className = "br-msg";
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.src = "data:audio/webm;base64," + base64Audio;
    div.innerHTML = \`<strong>\${escapeHtml(sender)} (Voice):</strong> \`;
    div.appendChild(audio);
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }`,
`  function appendVoice(sender, base64Audio) {
    const div = document.createElement("div");
    div.className = "br-msg br-msg-voice";
    const head = document.createElement("div");
    head.className = "br-voice-head";
    head.innerHTML = \`<span class="br-voice-tag">VOICE</span><strong>\${escapeHtml(sender)}</strong>\`;
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.preload = "metadata";
    audio.className = "br-voice-audio";
    audio.src = "data:audio/webm;base64," + base64Audio;
    div.appendChild(head);
    div.appendChild(audio);
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }`
);
fs.writeFileSync("public/room.js", js, "utf8");
'

cat <<'CSS_EOF' > public/style.css
:root {
  --bg-obsidian: #070a0f;
  --bg-panel: rgba(13, 19, 28, 0.84);
  --line-subtle: rgba(148, 163, 184, 0.16);
  --line-accent: rgba(45, 212, 191, 0.34);
  --ink-primary: #e6edf5;
  --ink-muted: #8fa1b5;
  --accent-emerald: #2dd4bf;
  --accent-cyan: #38bdf8;
  --danger-soft: #fb7185;
}

* { box-sizing: border-box; margin: 0; padding: 0; }
.br-body { font-family: "Inter", system-ui, sans-serif; background: var(--bg-obsidian); color: var(--ink-primary); min-height: 100vh; overflow-x: hidden; }
.br-canvas { position: fixed; inset: 0; z-index: -1; pointer-events: none; }
.br-veil { position: fixed; inset: 0; z-index: 999; backdrop-filter: blur(22px); background: rgba(7, 10, 15, 0.9); display: grid; place-items: center; color: var(--accent-emerald); font-weight: 600; cursor: pointer; }

.br-nav { display: flex; justify-content: space-between; align-items: center; padding: 18px 6vw; border-bottom: 1px solid var(--line-subtle); background: rgba(7, 10, 15, 0.72); backdrop-filter: blur(14px); position: sticky; top: 0; z-index: 20; }
.br-brand { font-weight: 700; letter-spacing: 0.06em; color: var(--ink-primary); text-decoration: none; display: flex; gap: 10px; align-items: center; }
.br-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent-emerald); box-shadow: 0 0 12px rgba(45, 212, 191, 0.75); }
.br-links { display: flex; gap: 22px; align-items: center; }
.br-links a { color: var(--ink-muted); text-decoration: none; font-size: 0.92rem; transition: color 0.2s ease; }
.br-links a.br-active, .br-links a:hover { color: var(--accent-emerald); }

.br-gate-wrap, .br-stage-grid { display: grid; grid-template-columns: 1.2fr 0.8fr; gap: 48px; padding: 72px 6vw; align-items: center; }
.br-editorial-hero h1, .br-page-title { font-size: clamp(2.3rem, 4.4vw, 3.8rem); line-height: 1.06; margin: 12px 0 18px; font-weight: 600; letter-spacing: -0.02em; }
.br-editorial-hero em, .br-page-title em { color: var(--accent-emerald); font-style: italic; }
.br-kicker { color: var(--accent-emerald); font-size: 0.76rem; letter-spacing: 0.2em; text-transform: uppercase; }
.br-lead { color: var(--ink-muted); max-width: 56ch; line-height: 1.65; }
.br-flow-strip, .br-metrics { display: flex; gap: 28px; margin-top: 28px; border-top: 1px solid var(--line-subtle); padding-top: 18px; color: var(--ink-muted); font-size: 0.9rem; }
.br-metrics strong { display: block; font-size: 1.35rem; color: var(--accent-cyan); }

.br-gate-panel, .br-sheet-form { padding: 28px; border-radius: 16px; background: var(--bg-panel); border: 1px solid var(--line-accent); display: flex; flex-direction: column; gap: 12px; }
.br-label { font-size: 0.82rem; color: var(--ink-muted); margin-top: 4px; }
.br-input { width: 100%; padding: 12px 14px; border-radius: 10px; border: 1px solid var(--line-subtle); background: rgba(7, 10, 15, 0.78); color: var(--ink-primary); outline: none; }
.br-input:focus { border-color: var(--accent-emerald); }

.br-chip-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.br-chip { padding: 10px; border-radius: 10px; border: 1px solid var(--line-subtle); background: transparent; color: var(--ink-muted); cursor: pointer; }
.br-chip-on { border-color: var(--line-accent); background: rgba(45, 212, 191, 0.12); color: var(--accent-emerald); font-weight: 600; }

.br-primary-btn { padding: 11px 18px; border-radius: 10px; border: 1px solid rgba(45, 212, 191, 0.45); background: linear-gradient(135deg, #14b8a6, #0284c7); color: #051017; font-weight: 700; cursor: pointer; }
.br-ghost-btn { padding: 10px 14px; border-radius: 10px; border: 1px solid var(--line-subtle); background: rgba(15, 23, 42, 0.45); color: var(--ink-primary); cursor: pointer; }
.br-ghost-btn:hover { border-color: var(--line-accent); }
.br-danger-btn { padding: 8px 14px; border-radius: 8px; border: 1px solid rgba(251, 113, 133, 0.4); background: rgba(244, 63, 94, 0.12); color: #fecdd3; cursor: pointer; }

.br-room-layout { display: grid; grid-template-columns: 1.3fr 0.7fr; gap: 28px; padding: 28px 6vw 64px; min-height: 75vh; }
.br-stage-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; color: var(--ink-muted); }
.br-pill { padding: 4px 12px; border-radius: 999px; border: 1px solid var(--line-accent); background: rgba(45, 212, 191, 0.08); color: var(--accent-emerald); font-size: 0.82rem; }
.br-videos { position: relative; border-radius: 18px; overflow: hidden; background: #04060a; aspect-ratio: 16/9; border: 1px solid var(--line-subtle); }
.br-video-main { width: 100%; height: 100%; object-fit: cover; }
.br-video-pip { position: absolute; right: 16px; bottom: 16px; width: 28%; border-radius: 12px; border: 1px solid var(--line-accent); }
.br-blur { filter: blur(18px); }
.br-call-bar { display: flex; gap: 12px; margin-top: 14px; flex-wrap: wrap; }

.br-chat-stream { display: flex; flex-direction: column; border-left: 1px solid var(--line-subtle); padding-left: 24px; }
.br-messages { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; max-height: 58vh; padding-right: 4px; }
.br-msg { padding: 11px 14px; border-radius: 12px; background: var(--bg-panel); border: 1px solid var(--line-subtle); font-size: 0.94rem; }
.br-msg-voice { display: flex; flex-direction: column; gap: 10px; border-color: var(--line-accent); background: rgba(15, 29, 38, 0.86); }
.br-voice-head { display: flex; align-items: center; gap: 8px; color: var(--ink-primary); }
.br-voice-tag { font-size: 0.68rem; letter-spacing: 0.14em; padding: 2px 7px; border-radius: 999px; background: rgba(45, 212, 191, 0.15); color: var(--accent-emerald); border: 1px solid var(--line-accent); }
.br-voice-audio { width: 100%; height: 36px; filter: invert(0.92) hue-rotate(140deg) saturate(0.85); }

.br-composer { display: flex; gap: 8px; margin-top: 14px; align-items: center; }
.br-prose-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px; margin-top: 28px; }
.br-page { padding: 56px 6vw; }
.br-footer { display: flex; justify-content: space-between; padding: 22px 6vw; border-top: 1px solid var(--line-subtle); color: var(--ink-muted); font-size: 0.85rem; }
.br-error { color: var(--danger-soft); min-height: 20px; font-size: 0.9rem; }

@media (max-width: 900px) {
  .br-gate-wrap, .br-stage-grid, .br-room-layout, .br-prose-grid { grid-template-columns: 1fr; }
  .br-chat-stream { border-left: none; padding-left: 0; margin-top: 18px; }
}
CSS_EOF

echo "Confidential theme and voice note spacing applied."

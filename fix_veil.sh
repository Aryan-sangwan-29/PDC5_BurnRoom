#!/usr/bin/env bash
set -euo pipefail

node -e '
const fs = require("fs");
const p = "public/room.js";
let s = fs.readFileSync(p, "utf8");

// Make visibility veil safe and never trap clicks
s = s.replace(
  /document\.addEventListener\("visibilitychange"[\s\S]*?if \(veil\) veil\.addEventListener\("click"[\s\S]*?\}\);\s*/m,
  `function hideVeil() { if (veil) { veil.hidden = true; veil.style.display = "none"; } }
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
`
);

fs.writeFileSync(p, s, "utf8");
console.log("Updated public/room.js veil handling.");
'

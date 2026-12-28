#!/usr/bin/env bash
set -euo pipefail
mkdir -p api

# 1. Guard server.listen so api/index.js can reuse server routes on Vercel
node -e '
const fs = require("fs");
let s = fs.readFileSync("server.js", "utf8");
if (!s.includes("module.exports = server")) {
  s = s.replace(
    /server\.listen\(PORT,\s*\(\)\s*=>\s*\{[\s\S]*?\}\);\s*$/,
    `if (require.main === module) {\n  server.listen(PORT, () => {\n    console.log(\`BurnRoom running on http://localhost:\${PORT} (Gate code: \${GATE_CODE})\`);\n  });\n}\n\nmodule.exports = server;\n`
  );
  fs.writeFileSync("server.js", s, "utf8");
}
'

# 2. Vercel routing config
cat <<'VJSON' > vercel.json
{
  "version": 2,
  "rewrites": [
    { "source": "/api/(.*)", "destination": "/api" },
    { "source": "/login.html", "destination": "/api" },
    { "source": "/index.html", "destination": "/api" },
    { "source": "/join.html", "destination": "/api" },
    { "source": "/room.html", "destination": "/api" },
    { "source": "/about.html", "destination": "/api" },
    { "source": "/(.*)", "destination": "/public/$1" }
  ]
}
VJSON

# 3. Serverless entrypoint delegating HTTP requests to server.js
cat <<'APIJS' > api/index.js
const server = require("../server");

module.exports = (req, res) => {
  server.emit("request", req, res);
};
APIJS

echo "Vercel bridge (vercel.json + api/index.js) ready."

(function () {
  const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  const API_BASE = isLocal ? "" : window.location.origin;

  const form = document.getElementById("createForm");
  const nickInput = document.getElementById("createNick");
  const errEl = document.getElementById("createError");
  const btn = document.getElementById("createBtn");

  let maxUsers = 5;
  let minutes = 15;

  function wireChips(containerId, setter) {
    const row = document.getElementById(containerId);
    if (!row) return;
    row.querySelectorAll(".br-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        row.querySelectorAll(".br-chip").forEach((c) => c.classList.remove("br-chip-on"));
        chip.classList.add("br-chip-on");
        setter(Number(chip.dataset.value));
      });
    });
  }

  wireChips("maxUsersRow", (v) => { maxUsers = v; });
  wireChips("durationRow", (v) => { minutes = v; });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.textContent = "";
    if (typeof isCryptoReady !== "function" || !isCryptoReady()) {
      errEl.textContent = "Web Crypto requires HTTPS or localhost.";
      return;
    }
    const alias = nickInput.value.trim();
    if (!alias) return;

    btn.disabled = true;
    btn.textContent = "Allocating RAM room...";

    const roomId = generateRoomId();
    const keyText = generateRoomKeyText();

    try {
      const res = await fetch(`${API_BASE}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, maxUsers, minutes })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        errEl.textContent = data.error || "Could not create room.";
        btn.disabled = false;
        btn.textContent = "Launch BurnRoom ->";
        return;
      }
      sessionStorage.setItem("br_alias", alias);
      window.location.href = `/room.html?room=${encodeURIComponent(roomId)}#${keyText}`;
    } catch {
      errEl.textContent = "Server unreachable. Check if Node server is running.";
      btn.disabled = false;
      btn.textContent = "Launch BurnRoom ->";
    }
  });
})();

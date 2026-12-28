(function () {
  const form = document.getElementById("joinForm");
  const roomInput = document.getElementById("roomInput");
  const nickInput = document.getElementById("joinNick");
  const safetyInput = document.getElementById("safetyInput");
  const errEl = document.getElementById("joinError");
  const btn = document.getElementById("joinBtn");

  function parseInvite(raw) {
    const t = raw.trim();
    if (t.startsWith("http://") || t.startsWith("https://")) {
      const u = new URL(t);
      return {
        roomId: (u.searchParams.get("room") || u.searchParams.get("id") || "").toLowerCase(),
        keyText: (u.hash || "").replace(/^#/, "")
      };
    }
    if (t.includes("#")) {
      const [id, key] = t.split("#");
      return { roomId: id.trim().toLowerCase(), keyText: key.trim() };
    }
    return { roomId: t.toLowerCase(), keyText: "" };
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.textContent = "";
    const { roomId, keyText } = parseInvite(roomInput.value);
    const alias = nickInput.value.trim();
    const safety = safetyInput.value.replace(/\s+/g, "");

    if (!/^[a-z0-9]{4,16}$/.test(roomId) || !keyText) {
      errEl.textContent = "Paste a valid invite link including #key.";
      return;
    }
    btn.disabled = true;
    try {
      await importRoomKey(keyText);
      if (safety) {
        const expected = await getSafetyCode(keyText);
        if (safety !== expected) throw new Error("Safety code mismatch.");
      }
      sessionStorage.setItem("br_alias", alias);
      window.location.href = `/room.html?room=${encodeURIComponent(roomId)}#${keyText}`;
    } catch (err) {
      errEl.textContent = err.message || "Invalid key.";
      btn.disabled = false;
    }
  });
})();

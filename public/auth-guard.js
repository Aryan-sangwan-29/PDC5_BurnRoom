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

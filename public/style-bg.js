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

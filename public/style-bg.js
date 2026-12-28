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

// Photo detection: finds areas covered in autumn-colored leaves in an image.
// Runs entirely in the browser. Photos are never uploaded.
(() => {
  const canvas = document.getElementById("detCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const $ = (id) => document.getElementById(id);
  const CELL_TARGET = 40; // about this many squares across the image
  const PALETTE = ["#c8541c", "#e08a1e", "#b5651d", "#d9a404", "#8b4513", "#a0522d", "#e3b23c", "#9c3d17", "#cf6f2a"];
  let source = null;

  const rng = (s) => () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ---------- Computer-drawn sample aerial images ----------
  function pile(R, cx, cy, rx, ry, n) {
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R());
      const x = cx + Math.cos(a) * rx * d, y = cy + Math.sin(a) * ry * d;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(R() * Math.PI);
      ctx.fillStyle = PALETTE[Math.floor(R() * PALETTE.length)];
      ctx.beginPath();
      ctx.ellipse(0, 0, 3 + R() * 3, 1.5 + R() * 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  function scatter(R, n) {
    for (let i = 0; i < n; i++) pile(R, R() * 640, 120 + R() * 200, 1, 1, 1);
  }
  function tree(R, x, y, r) {
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = ["#3f6b2e", "#4d7d36", "#5a8a3e", "#35602a"][i % 4];
      ctx.beginPath();
      ctx.arc(x + (R() - 0.5) * r, y + (R() - 0.5) * r, r * (0.25 + R() * 0.25), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function drain(x, y) {
    ctx.fillStyle = "#26282a";
    ctx.fillRect(x - 24, y - 10, 48, 20);
    ctx.strokeStyle = "#5a5d60";
    ctx.lineWidth = 2;
    for (let k = -20; k <= 20; k += 6) {
      ctx.beginPath(); ctx.moveTo(x + k, y - 8); ctx.lineTo(x + k, y + 8); ctx.stroke();
    }
  }

  function drawSample(n) {
    canvas.width = 640;
    canvas.height = 420;
    const R = rng(100 + n);
    ctx.fillStyle = "#6f8f4a";
    ctx.fillRect(0, 0, 640, 420);
    for (let i = 0; i < 5000; i++) {
      ctx.fillStyle = R() < 0.5 ? "#64833f" : "#7c9c55";
      ctx.fillRect(R() * 640, R() * 420, 2, 2);
    }
    // houses' roofs
    ctx.fillStyle = "#8a8f96";
    ctx.fillRect(60, 10, 120, 80); ctx.fillRect(400, 345, 130, 75);
    ctx.fillStyle = "#6e737a";
    ctx.fillRect(60, 48, 120, 4); ctx.fillRect(400, 381, 130, 4);
    tree(R, 300, 60, 60); tree(R, 560, 55, 50); tree(R, 120, 375, 55); tree(R, 260, 380, 40);
    // sidewalks, driveways, road
    ctx.fillStyle = "#cfcabd";
    ctx.fillRect(0, 118, 640, 26); ctx.fillRect(0, 296, 640, 26);
    ctx.fillRect(105, 90, 34, 30); ctx.fillRect(445, 320, 34, 30);
    ctx.fillStyle = "#5d6063";
    ctx.fillRect(0, 150, 640, 140);
    for (let i = 0; i < 9000; i++) {
      const g = 80 + Math.floor(R() * 30);
      ctx.fillStyle = `rgb(${g},${g + 2},${g + 5})`;
      ctx.fillRect(R() * 640, 150 + R() * 140, 1.5, 1.5);
    }
    ctx.fillStyle = "#9a9a94";
    ctx.fillRect(0, 146, 640, 4); ctx.fillRect(0, 290, 640, 4);
    ctx.fillStyle = "#e9e9e4";
    for (let x = 10; x < 640; x += 60) ctx.fillRect(x, 218, 32, 4);

    if (n === 0) {
      pile(R, 200, 278, 135, 20, 1500);
      pile(R, 470, 163, 95, 16, 900);
      scatter(R, 120);
    } else if (n === 1) {
      drain(330, 280);
      pile(R, 330, 276, 62, 22, 1100);
      pile(R, 110, 162, 40, 12, 260);
      scatter(R, 70);
    } else {
      drain(330, 280);
      pile(R, 520, 286, 16, 7, 45);
      scatter(R, 45);
    }
    source = ctx.getImageData(0, 0, canvas.width, canvas.height);
    analyze();
  }

  // ---------- Uploaded photos ----------
  function loadFile(file) {
    if (!file || !file.type.startsWith("image/")) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 960 / Math.max(img.width, img.height));
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      source = ctx.getImageData(0, 0, canvas.width, canvas.height);
      document.querySelectorAll("#detSamples button").forEach((b) => b.classList.remove("on"));
      analyze();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      $("detResult").innerHTML = `<p class="muted">That file couldn't be opened as a picture. Try a JPG or PNG.</p>`;
    };
    img.src = url;
  }

  // ---------- Detection ----------
  // A pixel counts as "leaf" if it's a saturated orange, yellow, red or brown.
  // Green grass, gray road and white/gray concrete don't count.
  function isLeaf(r, g, b) {
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (max < 45 || max !== r || d / max < 0.3) return false;
    const hue = 60 * ((g - b) / d);
    return hue >= -15 && hue <= 55;
  }

  function analyze() {
    if (!source) return;
    const { width: W, height: H, data } = source;
    const cell = Math.max(8, Math.round(W / CELL_TARGET));
    const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
    const hits = new Float32Array(gw * gh), totals = new Float32Array(gw * gh);
    let leafPx = 0;
    for (let y = 0; y < H; y++) {
      const row = ((y / cell) | 0) * gw;
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, c = row + ((x / cell) | 0);
        totals[c]++;
        if (isLeaf(data[i], data[i + 1], data[i + 2])) { hits[c]++; leafPx++; }
      }
    }

    const threshold = (70 - Number($("detSens").value)) / 100;
    const flagged = new Uint8Array(gw * gh);
    for (let c = 0; c < flagged.length; c++) flagged[c] = hits[c] / totals[c] >= threshold ? 1 : 0;

    // Group touching squares into piles
    const seen = new Uint8Array(gw * gh), piles = [];
    for (let c = 0; c < flagged.length; c++) {
      if (!flagged[c] || seen[c]) continue;
      const stack = [c], cells = [];
      seen[c] = 1;
      while (stack.length) {
        const k = stack.pop(), cx = k % gw, cy = (k / gw) | 0;
        cells.push(k);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx, ny = cy + dy, nk = ny * gw + nx;
          if (nx >= 0 && ny >= 0 && nx < gw && ny < gh && flagged[nk] && !seen[nk]) { seen[nk] = 1; stack.push(nk); }
        }
      }
      if (cells.length >= 3) {
        const xs = cells.map((k) => k % gw), ys = cells.map((k) => (k / gw) | 0);
        piles.push({
          cells,
          pct: (cells.length / (gw * gh)) * 100,
          x0: Math.min(...xs) * cell, y0: Math.min(...ys) * cell,
          x1: Math.min(W, (Math.max(...xs) + 1) * cell), y1: Math.min(H, (Math.max(...ys) + 1) * cell),
        });
      }
    }
    piles.sort((a, b) => b.pct - a.pct);

    // Draw
    ctx.putImageData(source, 0, 0);
    if ($("detShow").checked) {
      ctx.fillStyle = "rgba(255, 70, 20, 0.38)";
      piles.forEach((p) => p.cells.forEach((k) => ctx.fillRect((k % gw) * cell, ((k / gw) | 0) * cell, cell, cell)));
      const fs = Math.max(12, Math.round(W / 46));
      ctx.font = `600 ${fs}px Inter, sans-serif`;
      piles.forEach((p, n) => {
        ctx.strokeStyle = "#ffd23f";
        ctx.lineWidth = Math.max(2, W / 260);
        ctx.strokeRect(p.x0, p.y0, p.x1 - p.x0, p.y1 - p.y0);
        const label = `Leaf pile ${n + 1} · ${p.pct.toFixed(1)}%`;
        const tw = ctx.measureText(label).width + 10;
        const ly = p.y0 > fs + 8 ? p.y0 - fs - 6 : p.y1;
        ctx.fillStyle = "#ffd23f";
        ctx.fillRect(p.x0, ly, tw, fs + 6);
        ctx.fillStyle = "#1d2420";
        ctx.fillText(label, p.x0 + 5, ly + fs);
      });
    }

    // Rate it
    const coverage = (leafPx / (W * H)) * 100;
    const biggest = piles.length ? piles[0].pct : 0;
    let sev = "low";
    if (coverage >= 6 || biggest >= 3) sev = "high";
    else if (coverage >= 2.5 || biggest >= 1) sev = "med";
    const info = {
      high: ["High", "Send a truck soon. Large piles can block drains and narrow the road."],
      med: ["Medium", "Add to this week's pickup list."],
      low: ["Low", "No action needed right now."],
    }[sev];

    $("detResult").innerHTML = `
      <div class="sev-badge ${sev}">${info[0]} severity</div>
      <div class="row"><span>Leaf coverage</span><b>${coverage.toFixed(1)}%</b></div>
      <div class="row"><span>Piles found</span><b>${piles.length}</b></div>
      <div class="row"><span>Largest pile</span><b>${biggest.toFixed(1)}% of image</b></div>
      <p>${info[1]}</p>`;
  }

  // ---------- Controls ----------
  $("detSamples").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    document.querySelectorAll("#detSamples button").forEach((x) => x.classList.toggle("on", x === b));
    drawSample(Number(b.dataset.sample));
  });
  $("detFile").addEventListener("change", (e) => loadFile(e.target.files[0]));
  $("detSens").addEventListener("input", analyze);
  $("detShow").addEventListener("change", analyze);

  const stage = $("detStage");
  stage.addEventListener("dragover", (e) => { e.preventDefault(); stage.classList.add("drag"); });
  stage.addEventListener("dragleave", () => stage.classList.remove("drag"));
  stage.addEventListener("drop", (e) => {
    e.preventDefault();
    stage.classList.remove("drag");
    loadFile(e.dataTransfer.files[0]);
  });

  drawSample(0);
})();

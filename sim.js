// Truck simulation: a DPW truck clears leaf hotspots before a storm hits.
// Compares a fixed street-by-street route with an AI route that clears the worst spots first.
(() => {
  const svg = document.getElementById("simMap");
  if (!svg) return;

  const NS = "http://www.w3.org/2000/svg";
  const XS = [40, 170, 300, 430, 560];
  const YS = [40, 150, 260, 380];
  const H_NAMES = ["Mt Pleasant Ave", "Northfield Rd", "Hillside Ave", "Old Short Hills Rd"];
  const V_NAMES = ["Walnut St", "Livingston Ave", "S. Orange Ave", "Passaic Ave", "Beaufort Ave"];
  const MIN_PER_PX = 0.015; // truck at ~12 mph
  const MI_PER_PX = 0.003;
  const CLEAR = { high: 7, med: 4, low: 2 }; // minutes to clear a spot
  const STORM = 50; // minutes until the storm
  const SIM_MIN_PER_SEC = 2; // at 1x speed
  const COLORS = { high: "#c8371d", med: "#e89a1c", low: "#7fae4e" };
  const DEPOT = "0,3";
  const MODES = { fixed: "Fixed route", ai: "AI priority" };

  let nodes, adj, spots, seed = 7, speed = 3, anim = null, results = {};
  let routeLine, truck, truckIcon, spotEls = {};

  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const rng = (s) => () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const clock = (m) => `${Math.floor(m / 60)}:${String(Math.floor(m % 60)).padStart(2, "0")}`;

  // ---------- Build the street network and today's leaf spots ----------
  function build() {
    const R = rng(seed);
    nodes = {};
    adj = {};
    XS.forEach((x, i) => YS.forEach((y, j) => (nodes[`${i},${j}`] = { x, y })));

    const edges = [];
    for (let j = 0; j < YS.length; j++) for (let i = 0; i < XS.length - 1; i++) edges.push([`${i},${j}`, `${i + 1},${j}`]);
    for (let i = 0; i < XS.length; i++) for (let j = 0; j < YS.length - 1; j++) edges.push([`${i},${j}`, `${i},${j + 1}`]);
    for (let k = edges.length - 1; k > 0; k--) {
      const r = Math.floor(R() * (k + 1));
      [edges[k], edges[r]] = [edges[r], edges[k]];
    }

    const kinds = [
      ["high", "Storm drain covered"], ["high", "Storm drain covered"], ["high", "Storm drain covered"], ["high", "Storm drain covered"],
      ["med", "Wet leaves on road"], ["med", "Pile narrowing road"], ["med", "Pile along curb"], ["med", "Pile along curb"],
      ["low", "Light leaf cover"], ["low", "Light leaf cover"], ["low", "Light leaf cover"], ["low", "Light leaf cover"],
    ];
    spots = kinds.map(([sev, issue], k) => {
      const [a, b] = edges[k];
      const t = 0.3 + R() * 0.4;
      const A = nodes[a], B = nodes[b];
      return { id: `s${k}`, sev, issue, drain: sev === "high", a, b, t, x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t };
    });
    spots.forEach((s) => (nodes[s.id] = { x: s.x, y: s.y }));

    const link = (p, q) => {
      const w = Math.hypot(nodes[p].x - nodes[q].x, nodes[p].y - nodes[q].y);
      (adj[p] = adj[p] || []).push({ to: q, w });
      (adj[q] = adj[q] || []).push({ to: p, w });
    };
    edges.forEach(([a, b]) => {
      const on = spots.filter((s) => s.a === a && s.b === b).sort((p, q) => p.t - q.t);
      const chain = [a, ...on.map((s) => s.id), b];
      for (let k = 0; k < chain.length - 1; k++) link(chain[k], chain[k + 1]);
    });
  }

  // Shortest path along streets (Dijkstra)
  function route(src, dst) {
    const dist = {}, prev = {}, done = new Set();
    for (const k in nodes) dist[k] = Infinity;
    dist[src] = 0;
    for (;;) {
      let u = null;
      for (const k in nodes) if (!done.has(k) && (u === null || dist[k] < dist[u])) u = k;
      if (u === null || u === dst || dist[u] === Infinity) break;
      done.add(u);
      for (const { to, w } of adj[u] || []) {
        if (dist[u] + w < dist[to]) { dist[to] = dist[u] + w; prev[to] = u; }
      }
    }
    const path = [dst];
    while (path[0] !== src) path.unshift(prev[path[0]]);
    return { path, d: dist[dst] };
  }

  // Order in which the truck visits spots
  function order(mode) {
    if (mode === "fixed") {
      // A normal schedule: sweep street by street, top to bottom, regardless of severity
      const band = (s) => Math.round((s.y - YS[0]) / 113);
      return [...spots].sort((p, q) => band(p) - band(q) || (band(p) % 2 ? q.x - p.x : p.x - q.x));
    }
    // AI: worst spots first; within each level, go to the nearest one next
    const out = [];
    let cur = DEPOT;
    for (const sev of ["high", "med", "low"]) {
      const left = spots.filter((s) => s.sev === sev);
      while (left.length) {
        let best = 0, bd = Infinity;
        left.forEach((s, k) => {
          const d = route(cur, s.id).d;
          if (d < bd) { bd = d; best = k; }
        });
        const s = left.splice(best, 1)[0];
        out.push(s);
        cur = s.id;
      }
    }
    return out;
  }

  function timeline(mode) {
    const segs = [], clearedAt = {};
    let t = 0, px = 0, cur = DEPOT;
    for (const s of order(mode)) {
      const { path } = route(cur, s.id);
      for (let k = 0; k < path.length - 1; k++) {
        const A = nodes[path[k]], B = nodes[path[k + 1]];
        const len = Math.hypot(B.x - A.x, B.y - A.y);
        segs.push({ drive: true, A, B, t0: t, t1: t + len * MIN_PER_PX, px0: px, len });
        t += len * MIN_PER_PX;
        px += len;
      }
      segs.push({ drive: false, spot: s, A: nodes[s.id], t0: t, t1: t + CLEAR[s.sev], px0: px, len: 0 });
      t += CLEAR[s.sev];
      clearedAt[s.id] = t;
      cur = s.id;
    }
    return { segs, clearedAt, end: t, px };
  }

  // ---------- Drawing ----------
  function draw() {
    svg.innerHTML = "";
    const defs = el("defs", {}, svg);
    const pat = el("pattern", { id: "rainPat", width: 14, height: 14, patternUnits: "userSpaceOnUse" }, defs);
    el("line", { x1: 0, y1: 0, x2: 4, y2: 10, stroke: "#4a7fb5", "stroke-width": 1.4 }, pat);
    el("animateTransform", { attributeName: "patternTransform", type: "translate", from: "0 0", to: "-4 14", dur: ".4s", repeatCount: "indefinite" }, pat);

    el("rect", { width: 600, height: 420, fill: "#e9efe3" }, svg);

    // Blocks with houses and trees
    const R = rng(99);
    const blocks = el("g", {}, svg);
    for (let i = 0; i < XS.length - 1; i++) for (let j = 0; j < YS.length - 1; j++) {
      const x0 = XS[i] + 14, y0 = YS[j] + 14, w = XS[i + 1] - XS[i] - 28, h = YS[j + 1] - YS[j] - 28;
      el("rect", { x: x0, y: y0, width: w, height: h, rx: 6, fill: "#dce7cf" }, blocks);
      for (let k = 0; k < 4; k++) {
        el("rect", { x: x0 + 6 + k * (w - 12) / 4, y: y0 + 6, width: 15, height: 12, rx: 2, fill: "#cbbfa8" }, blocks);
        el("rect", { x: x0 + 6 + k * (w - 12) / 4, y: y0 + h - 18, width: 15, height: 12, rx: 2, fill: "#cbbfa8" }, blocks);
      }
      for (let k = 0; k < 3; k++) {
        el("circle", { cx: x0 + 15 + R() * (w - 30), cy: y0 + h / 2 + (R() - 0.5) * (h - 50), r: 6 + R() * 5, fill: "#a6c38b" }, blocks);
      }
    }

    // Streets
    const st = el("g", { stroke: "#fff", "stroke-width": 16, "stroke-linecap": "round" }, svg);
    YS.forEach((y) => el("line", { x1: XS[0], y1: y, x2: XS[XS.length - 1], y2: y }, st));
    XS.forEach((x) => el("line", { x1: x, y1: YS[0], x2: x, y2: YS[YS.length - 1] }, st));

    const labels = el("g", { "font-size": 9.5, fill: "#6c7566", "font-family": "Inter, sans-serif" }, svg);
    YS.forEach((y, j) => { const t = el("text", { x: XS[2] + 20, y: y + 3.5 }, labels); t.textContent = H_NAMES[j]; });
    XS.forEach((x, i) => {
      const t = el("text", { x: x + 3.5, y: YS[1] + 70, transform: `rotate(-90 ${x + 3.5} ${YS[1] + 70})`, "text-anchor": "middle" }, labels);
      t.textContent = V_NAMES[i];
    });

    // DPW depot
    const d = nodes[DEPOT];
    const dep = el("g", {}, svg);
    el("rect", { x: d.x - 30, y: d.y + 6, width: 60, height: 26, rx: 5, fill: "#1f3d2b" }, dep);
    const dt = el("text", { x: d.x, y: d.y + 23, "text-anchor": "middle", fill: "#fff", "font-size": 11, "font-weight": 700, "font-family": "Inter, sans-serif" }, dep);
    dt.textContent = "DPW yard";

    routeLine = el("polyline", { fill: "none", stroke: "#1f3d2b", "stroke-width": 3, "stroke-dasharray": "5 6", opacity: 0, "stroke-linejoin": "round" }, svg);

    // Leaf spots
    spotEls = {};
    spots.forEach((s) => {
      const g = el("g", {}, svg);
      const puddle = el("ellipse", { cx: s.x, cy: s.y, rx: 26, ry: 18, fill: "#5b9bd5", opacity: 0 }, g);
      const r = s.sev === "high" ? 11 : s.sev === "med" ? 9 : 7;
      const core = el("circle", { cx: s.x, cy: s.y, r, fill: COLORS[s.sev], stroke: "#fff", "stroke-width": 2 }, g);
      let grate = null;
      if (s.drain) {
        grate = el("g", { stroke: "#fff", "stroke-width": 1.3 }, g);
        for (let k = -1; k <= 1; k++) el("line", { x1: s.x + k * 3.5, y1: s.y - 4, x2: s.x + k * 3.5, y2: s.y + 4 }, grate);
      }
      const check = el("text", { x: s.x, y: s.y + 4, "text-anchor": "middle", "font-size": 11, fill: "#fff", opacity: 0, "font-weight": 700 }, g);
      check.textContent = "✓";
      const title = el("title", {}, g);
      title.textContent = `${s.issue} (${s.sev === "med" ? "medium" : s.sev})`;
      spotEls[s.id] = { g, core, puddle, check, grate, r };
    });

    el("rect", { class: "rain", width: 600, height: 420, fill: "url(#rainPat)" }, svg);

    truck = el("g", {}, svg);
    el("circle", { r: 15, fill: "#fff", stroke: "#1f3d2b", "stroke-width": 2 }, truck);
    truckIcon = el("text", { "text-anchor": "middle", "dominant-baseline": "central", "font-size": 18 }, truck);
    truckIcon.textContent = "🚛";
    placeTruck(d.x, d.y, false);
  }

  function placeTruck(x, y, faceRight) {
    truck.setAttribute("transform", `translate(${x} ${y})`);
    truckIcon.setAttribute("transform", faceRight ? "scale(-1 1)" : "");
  }

  function resetVisuals() {
    svg.classList.remove("raining");
    spots.forEach((s) => {
      const e = spotEls[s.id];
      e.core.setAttribute("r", e.r);
      e.core.setAttribute("fill", COLORS[s.sev]);
      e.puddle.setAttribute("opacity", 0);
      e.check.setAttribute("opacity", 0);
      if (e.grate) e.grate.setAttribute("opacity", 1);
    });
    routeLine.setAttribute("opacity", 0);
    const d = nodes[DEPOT];
    placeTruck(d.x, d.y, false);
    setStats(0, 0, 0, 0);
    $("stormBanner").textContent = `🌧 Storm in ${clock(STORM)}`;
    $("stormBanner").classList.remove("hit");
  }

  function setStats(t, cleared, flooded, px) {
    $("stClock").textContent = clock(t);
    $("stCleared").textContent = `${cleared} / ${spots.length}`;
    $("stFlooded").textContent = flooded;
    $("stFlooded").classList.toggle("bad", flooded > 0);
    $("stMiles").textContent = (px * MI_PER_PX).toFixed(1);
  }

  // ---------- Running ----------
  function render(tl, t) {
    const seg = tl.segs.find((s) => t >= s.t0 && t < s.t1) || tl.segs[tl.segs.length - 1];
    let px = seg.px0;
    if (seg.drive) {
      const f = Math.min(1, (t - seg.t0) / (seg.t1 - seg.t0));
      placeTruck(seg.A.x + (seg.B.x - seg.A.x) * f, seg.A.y + (seg.B.y - seg.A.y) * f, seg.B.x > seg.A.x);
      px += seg.len * f;
    } else {
      placeTruck(seg.A.x, seg.A.y - 16, false);
      const e = spotEls[seg.spot.id];
      const f = Math.min(1, (t - seg.t0) / (seg.t1 - seg.t0));
      e.core.setAttribute("r", Math.max(4, e.r * (1 - f * 0.6)));
    }

    const storm = t >= STORM;
    let cleared = 0, flooded = 0;
    spots.forEach((s) => {
      const e = spotEls[s.id];
      const done = tl.clearedAt[s.id] <= t;
      if (done) {
        cleared++;
        e.core.setAttribute("r", 8);
        e.core.setAttribute("fill", "#2c5a3f");
        e.check.setAttribute("opacity", 1);
        if (e.grate) e.grate.setAttribute("opacity", 0);
      }
      if (storm && s.drain && tl.clearedAt[s.id] > STORM) {
        flooded++;
        e.puddle.setAttribute("opacity", 0.55);
      }
    });
    svg.classList.toggle("raining", storm);
    const banner = $("stormBanner");
    if (storm) {
      banner.textContent = flooded ? `🌧 Storm hit: ${flooded} drain${flooded > 1 ? "s" : ""} flooded` : "🌧 Storm hit: every drain was clear!";
      banner.classList.toggle("hit", flooded > 0);
    } else {
      banner.textContent = `🌧 Storm in ${clock(STORM - t)}`;
    }
    setStats(t, cleared, flooded, px);
  }

  function run(mode) {
    stop();
    resetVisuals();
    const tl = timeline(mode);
    const pts = [nodes[DEPOT], ...tl.segs.filter((s) => s.drive).map((s) => s.B)];
    routeLine.setAttribute("points", pts.map((p) => `${p.x},${p.y}`).join(" "));
    routeLine.setAttribute("opacity", 0.3);
    document.querySelectorAll(".sim-buttons button").forEach((b) => b.classList.toggle("running", b.dataset.mode === mode));

    let t = 0, last = performance.now();
    const step = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t = Math.min(tl.end, t + dt * SIM_MIN_PER_SEC * speed);
      render(tl, t);
      if (t < tl.end) anim = requestAnimationFrame(step);
      else finish(mode, tl);
    };
    anim = requestAnimationFrame(step);
  }

  function stop() {
    if (anim) cancelAnimationFrame(anim);
    anim = null;
    document.querySelectorAll(".sim-buttons button").forEach((b) => b.classList.remove("running"));
  }

  function finish(mode, tl) {
    anim = null;
    document.querySelectorAll(".sim-buttons button").forEach((b) => b.classList.remove("running"));
    const highs = spots.filter((s) => s.sev === "high");
    results[mode] = {
      highDone: Math.max(...highs.map((s) => tl.clearedAt[s.id])),
      flooded: highs.filter((s) => tl.clearedAt[s.id] > STORM).length,
      miles: tl.px * MI_PER_PX,
    };
    showResults();
  }

  function showResults() {
    $("simResults").innerHTML = Object.keys(MODES).map((m) => {
      const r = results[m];
      if (!r) return `<tr><td>${MODES[m]}</td><td>—</td><td>—</td><td>—</td></tr>`;
      return `<tr><td>${MODES[m]}</td><td>${clock(r.highDone)}</td><td class="${r.flooded ? "bad" : "good"}">${r.flooded}</td><td>${r.miles.toFixed(1)}</td></tr>`;
    }).join("");
  }

  function newDay() {
    stop();
    seed = Math.floor(Math.random() * 1e9);
    results = {};
    build();
    draw();
    resetVisuals();
    showResults();
  }

  // ---------- Controls ----------
  document.querySelectorAll(".sim-buttons button").forEach((b) => b.addEventListener("click", () => run(b.dataset.mode)));
  $("simSpeed").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    speed = Number(b.dataset.s);
    $("simSpeed").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  });
  $("simNew").addEventListener("click", newDay);

  build();
  draw();
  resetVisuals();
  showResults();

  // For testing from the browser console
  window.leafSim = { timeline: (m) => timeline(m), reseed: (s) => { seed = s; build(); draw(); resetVisuals(); }, STORM };
})();

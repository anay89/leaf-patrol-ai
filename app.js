// Sample alerts for the demo map. These are made up for illustration, not real detections.
const ALERTS = [
  { id: 1, x: 300, y: 120, sev: "high", where: "S. Orange Ave near Livingston Ave", issue: "Storm drain covered", cover: 92, area: 140, seen: "12 min ago" },
  { id: 2, x: 140, y: 300, sev: "high", where: "Northfield Rd & Hillside Ave", issue: "Leaves narrowing the road", cover: 85, area: 210, seen: "40 min ago" },
  { id: 3, x: 430, y: 165, sev: "med", where: "Walnut St & Northfield Rd", issue: "Wet leaves on the road", cover: 61, area: 95, seen: "1 hr ago" },
  { id: 4, x: 210, y: 207, sev: "med", where: "Livingston Ave (west)", issue: "Pile along the curb", cover: 54, area: 120, seen: "2 hr ago" },
  { id: 5, x: 515, y: 300, sev: "low", where: "Walnut St (south)", issue: "Light leaf cover", cover: 28, area: 60, seen: "3 hr ago" },
  { id: 6, x: 95, y: 150, sev: "low", where: "Hillside Ave (north)", issue: "Light leaf cover", cover: 22, area: 45, seen: "5 hr ago" },
];

const SEV = {
  high: { label: "High", color: "#c8371d" },
  med: { label: "Medium", color: "#e89a1c" },
  low: { label: "Low", color: "#7fae4e" },
};

const svgNS = "http://www.w3.org/2000/svg";
const hotspots = document.getElementById("hotspots");
const list = document.getElementById("alerts");
const detail = document.getElementById("detail");
const dispatched = new Set();

ALERTS.forEach((a) => {
  // Map marker
  const g = document.createElementNS(svgNS, "g");
  g.setAttribute("class", "hotspot");
  g.setAttribute("tabindex", "0");
  g.dataset.id = a.id;
  const r = a.sev === "high" ? 14 : a.sev === "med" ? 11 : 8;
  g.innerHTML = `
    <circle class="ring" cx="${a.x}" cy="${a.y}" r="${r + 8}" stroke="${SEV[a.sev].color}">
      <animate attributeName="r" values="${r + 2};${r + 14};${r + 2}" dur="2.4s" repeatCount="indefinite"/>
      <animate attributeName="opacity" values=".6;0;.6" dur="2.4s" repeatCount="indefinite"/>
    </circle>
    <circle class="core" cx="${a.x}" cy="${a.y}" r="${r}" fill="${SEV[a.sev].color}" stroke="#fff" stroke-width="2"/>`;
  g.addEventListener("click", () => select(a.id));
  g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") select(a.id); });
  hotspots.appendChild(g);

  // List item
  const li = document.createElement("li");
  li.innerHTML = `<button style="--sev:${SEV[a.sev].color}" data-id="${a.id}">
      <span class="where">${a.where}</span>
      <span class="meta">${SEV[a.sev].label} · ${a.issue} · ${a.seen}</span>
    </button>`;
  li.querySelector("button").addEventListener("click", () => select(a.id));
  list.appendChild(li);
});

function select(id) {
  const a = ALERTS.find((x) => x.id === id);
  document.querySelectorAll(".hotspot, #alerts button").forEach((el) =>
    el.classList.toggle("active", Number(el.dataset.id) === id)
  );
  const sent = dispatched.has(id);
  detail.hidden = false;
  detail.innerHTML = `
    <h4>${a.where}</h4>
    <div class="row"><span>Severity</span><b>${SEV[a.sev].label}</b></div>
    <div class="row"><span>Issue</span><b>${a.issue}</b></div>
    <div class="row"><span>Leaf coverage</span><b>${a.cover}%</b></div>
    <div class="row"><span>Area affected</span><b>~${a.area} sq ft</b></div>
    <div class="row"><span>Detected</span><b>${a.seen}</b></div>
    <button ${sent ? "disabled" : ""}>${sent ? "✓ DPW notified" : "Notify Public Works"}</button>`;
  detail.querySelector("button").addEventListener("click", () => {
    dispatched.add(id);
    select(id);
  });
}

// Falling leaves in the hero
const fall = document.querySelector(".falling");
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (fall && !reduce) {
  const leaves = ["🍂", "🍁", "🍃"];
  setInterval(() => {
    const el = document.createElement("span");
    el.className = "leaf";
    el.textContent = leaves[Math.floor(Math.random() * leaves.length)];
    el.style.left = Math.random() * 100 + "%";
    el.style.setProperty("--drift", (Math.random() * 160 - 80) + "px");
    el.style.setProperty("--spin", (Math.random() * 720 - 360) + "deg");
    el.style.animationDuration = 6 + Math.random() * 5 + "s";
    fall.appendChild(el);
    setTimeout(() => el.remove(), 12000);
  }, 900);
}

select(1);

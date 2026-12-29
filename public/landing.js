const header = document.getElementById("header");
const menu = document.getElementById("menu");
const marquee = document.getElementById("marquee");
const closeMarquee = document.getElementById("close-marquee");
const clockDate = document.getElementById("clock-date");
const clockTime = document.getElementById("clock-time");

function onScroll() {
  header.classList.toggle("stuck", window.scrollY > 24);
}

function ordinal(day) {
  const n = day % 10;
  const teen = day % 100;
  if (teen >= 11 && teen <= 13) return `${day}th`;
  if (n === 1) return `${day}st`;
  if (n === 2) return `${day}nd`;
  if (n === 3) return `${day}rd`;
  return `${day}th`;
}

function tickClock() {
  if (!clockDate || !clockTime) return;
  const now = new Date();
  const date = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "Asia/Kolkata",
  }).formatToParts(now);
  const weekday = date.find((p) => p.type === "weekday")?.value;
  const month = date.find((p) => p.type === "month")?.value;
  const day = Number(date.find((p) => p.type === "day")?.value);
  clockDate.textContent = `${weekday}, ${month} ${ordinal(day)}`;
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).format(now).toLowerCase();
  clockTime.textContent = `${time}, India`;
}

const LEFT_ROUTES = [
  "M0 1 H600",
  "M600 300 H0",
  "M0 601 H600",
  "M600 900 H0",
  "M0 1201 H690",
  "M1 0 V900",
  "M300 1202 V0",
  "M1 601 V1202",
  "M0 0 A300 300 0 0 1 300 300",
  "M300 300 H0",
  "M0 600 A300 300 0 0 0 300 900 V1202",
  "M300 0 V300 A300 300 0 0 0 0 600",
  "M0 900 H300 A300 300 0 0 1 600 1202",
  "M600 600 H300 A300 300 0 0 0 0 300",
];

const RIGHT_ROUTES = [
  "M600 1 H1202",
  "M1202 300 H600",
  "M600 601 H1202",
  "M600 900 H1202",
  "M512 1201 H1202",
  "M900 0 V1202",
  "M1201 0 V1202",
  "M900 900 V600",
  "M900 0 A300 300 0 0 1 1201 300",
  "M1201 300 H900 A300 300 0 0 0 600 0",
  "M600 300 A300 300 0 0 1 900 600 V900",
  "M1201 1202 V900 A300 300 0 0 0 900 600",
  "M900 600 A300 300 0 0 1 1201 900 V1202",
  "M600 900 H900 A300 300 0 0 0 1201 600",
];

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeRunner(svg, d, color) {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  path.setAttribute("class", `runner ${color}`);
  svg.appendChild(path);
  return path;
}

const routePointCache = new Map();

function routePoints(svg, d) {
  const key = `${svg.classList.contains("hero-lines-left") ? "L" : "R"}:${d}`;
  if (routePointCache.has(key)) return routePointCache.get(key);
  const path = makeRunner(svg, d, "blue");
  const length = path.getTotalLength();
  const points = [];
  for (let i = 0; i <= 28; i += 1) {
    const point = path.getPointAtLength((length * i) / 28);
    points.push(point);
  }
  path.remove();
  routePointCache.set(key, points);
  return points;
}

function routesConflict(svg, a, b, tolerance = 22) {
  const left = routePoints(svg, a);
  const right = routePoints(svg, b);
  const limit = tolerance * tolerance;
  for (const point of left) {
    for (const other of right) {
      const dx = point.x - other.x;
      const dy = point.y - other.y;
      if (dx * dx + dy * dy <= limit) return true;
    }
  }
  return false;
}

function headingTextBounds() {
  const heading = document.querySelector(".hero h1");
  if (!heading) return null;
  let left = Infinity;
  let right = -Infinity;
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.textContent.trim()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width) {
        left = Math.min(left, box.left);
        right = Math.max(right, box.right);
      }
    }
    node = walker.nextNode();
  }
  return Number.isFinite(left) ? { left, right } : null;
}

function fitHeroLines() {
  const left = document.querySelector(".hero-lines-left");
  const right = document.querySelector(".hero-lines:not(.hero-lines-left)");
  const bounds = headingTextBounds();
  if (!left || !right || !bounds) return;
  const pad = window.innerWidth < 700 ? 8 : 36;
  const leftBox = left.getBoundingClientRect();
  const rightBox = right.getBoundingClientRect();
  const leftClip = Math.max(0, leftBox.right - (bounds.left - pad));
  const rightClip = Math.max(0, bounds.right + pad - rightBox.left);
  const fade = 48;
  const leftMask = `linear-gradient(to right, #000 0, #000 calc(100% - ${leftClip + fade}px), transparent calc(100% - ${leftClip}px))`;
  const rightMask = `linear-gradient(to left, #000 0, #000 calc(100% - ${rightClip + fade}px), transparent calc(100% - ${rightClip}px))`;
  left.style.clipPath = `inset(0 ${leftClip}px 0 0)`;
  right.style.clipPath = `inset(0 0 0 ${rightClip}px)`;
  left.style.maskImage = leftMask;
  left.style.webkitMaskImage = leftMask;
  right.style.maskImage = rightMask;
  right.style.webkitMaskImage = rightMask;
}

async function runDash(svg, routes, reduceMotion, busy) {
  const free = routes.filter((route) => {
    if (busy.has(route)) return false;
    return ![...busy].some((active) => routesConflict(svg, route, active));
  });
  if (!free.length) {
    await wait(220 + Math.random() * 400);
    return;
  }
  const d = pick(free);
  busy.add(d);
  const color = Math.random() < 0.62 ? "blue" : "orange";
  const path = makeRunner(svg, d, color);
  const length = path.getTotalLength();
  const dash = 90 + Math.random() * 90;
  path.style.strokeDasharray = `${dash} ${length + dash}`;
  path.style.strokeDashoffset = String(dash);

  if (reduceMotion) {
    path.style.opacity = "1";
    path.style.strokeDashoffset = String(dash - length * 0.35);
    return;
  }

  const duration = 2800 + Math.random() * 2600;
  const animation = path.animate(
    [
      { strokeDashoffset: dash, opacity: 0 },
      { strokeDashoffset: dash - length * 0.08, opacity: 1, offset: 0.14 },
      { strokeDashoffset: dash - length * 0.92, opacity: 1, offset: 0.86 },
      { strokeDashoffset: dash - length, opacity: 0 },
    ],
    { duration, easing: "cubic-bezier(0.37, 0, 0.18, 1)" },
  );
  await animation.finished.catch(() => {});
  path.remove();
  busy.delete(d);
}

async function loopSide(svg, routes, reduceMotion) {
  const busy = new Set();
  if (reduceMotion) {
    await runDash(svg, routes, true, busy);
    await runDash(svg, routes, true, busy);
    return;
  }
  const workers = 4;
  await Promise.all(Array.from({ length: workers }, async (_, i) => {
    await wait(i * 280 + Math.random() * 900);
    while (svg.isConnected) {
      await runDash(svg, routes, false, busy);
      await wait(180 + Math.random() * 1400);
    }
  }));
}

function startHeroLines() {
  const left = document.querySelector(".hero-lines-left");
  const right = document.querySelector(".hero-lines:not(.hero-lines-left)");
  if (!left || !right) return;
  fitHeroLines();
  window.addEventListener("resize", fitHeroLines);
  document.fonts?.ready.then(fitHeroLines);
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  loopSide(left, LEFT_ROUTES, reduceMotion);
  loopSide(right, RIGHT_ROUTES, reduceMotion);
}

menu?.addEventListener("click", () => header.classList.toggle("open"));
closeMarquee?.addEventListener("click", () => marquee?.classList.add("closed"));
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();
tickClock();
setInterval(tickClock, 30000);
startHeroLines();

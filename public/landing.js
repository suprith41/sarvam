const header = document.getElementById("header");
const menu = document.getElementById("menu");
const marquee = document.getElementById("marquee");
const closeMarquee = document.getElementById("close-marquee");
const clockDate = document.getElementById("clock-date");
const clockTime = document.getElementById("clock-time");
const hudTime = document.getElementById("hud-time");
const boot = document.getElementById("boot");
const bootFill = document.getElementById("boot-fill");
const bootTicks = document.getElementById("boot-ticks");
const wheels = document.getElementById("wheels");
const wheelLeft = document.getElementById("wheel-left");
const wheelRight = document.getElementById("wheel-right");
const wheelIndex = document.getElementById("wheel-index");
const wheelTitle = document.getElementById("wheel-title");
const wheelMeta = document.getElementById("wheel-meta");

const MOMENTS = [
  { title: "Daily call", meta: "rings their phone", icon: "/img/icon-call.png", tint: "#1b2740" },
  { title: "Walk check", meta: "one question at a time", icon: "/img/icon-routine.png", tint: "#1b2a22" },
  { title: "Medicines", meta: "from the prescription", icon: "/img/icon-rx.png", tint: "#2a1d24" },
  { title: "Languages", meta: "11 Indian languages", icon: "/img/icon-lang.png", tint: "#1a2433" },
  { title: "Voice summary", meta: "for the family", icon: "/img/icon-question.png", tint: "#241d2c" },
  { title: "Safety first", meta: "flags 108 when needed", icon: "/img/icon-safety.png", tint: "#2a2418" },
  { title: "Family view", meta: "hear what happened", icon: "/img/icon-products.png", tint: "#1c2430" },
];

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const TICKS = [0, 5, 9, 17, 27, 39, 52, 64, 78, 89, 100];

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
  const now = new Date();
  if (clockDate && clockTime) {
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
  if (hudTime) {
    hudTime.textContent = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Kolkata",
    }).format(now);
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runBoot() {
  if (!boot || reduceMotion) {
    boot?.classList.add("is-done");
    return;
  }
  const ticks = [...(bootTicks?.children || [])];
  for (const value of TICKS) {
    if (bootFill) bootFill.style.width = `${value}%`;
    ticks.forEach((tick, i) => tick.classList.toggle("is-on", TICKS[i] <= value));
    await wait(value === 0 ? 180 : 90 + value * 1.4);
  }
  await wait(220);
  boot.classList.add("is-done");
}

function makeCard(moment, side) {
  const card = document.createElement("figure");
  card.className = "wheel-card";
  card.style.background = `linear-gradient(160deg, ${moment.tint}, #101014 72%)`;
  card.innerHTML = `<img src="${moment.icon}" alt=""><span>${moment.title}</span>`;
  card.dataset.side = side;
  return card;
}

function startWheels() {
  if (!wheels || !wheelLeft || !wheelRight) return;
  const count = MOMENTS.length;
  const leftCards = MOMENTS.map((moment) => {
    const card = makeCard(moment, "left");
    wheelLeft.appendChild(card);
    return card;
  });
  const rightCards = MOMENTS.map((moment) => {
    const card = makeCard(moment, "right");
    wheelRight.appendChild(card);
    return card;
  });

  let target = 0;
  let current = 0;
  let dragging = false;
  let lastX = 0;
  let lastInput = performance.now();
  let shown = -1;

  function setCopy(index) {
    const moment = MOMENTS[index];
    if (!moment || index === shown) return;
    shown = index;
    if (wheelIndex) wheelIndex.textContent = `N°${String(index + 1).padStart(2, "0")} / ${String(count).padStart(2, "0")}`;
    if (wheelTitle) wheelTitle.textContent = moment.title;
    if (wheelMeta) wheelMeta.textContent = moment.meta;
  }

  function place(card, offset, side, time) {
    const abs = Math.abs(offset);
    const dir = side === "left" ? -1 : 1;
    const mobile = window.innerWidth < 981;
    const y = offset * (side === "left" ? (mobile ? 168 : 248) : 196);
    const x = dir * (18 + abs * 52);
    const rot = offset * (side === "left" ? -14 : 16);
    const tilt = offset * (side === "left" ? 10 : -12);
    const scale = Math.max(0.62, 1 - abs * 0.16);
    const idle = reduceMotion ? 0 : Math.sin(time / 1400 + offset) * 6;
    card.style.opacity = String(abs > 2.35 ? 0 : Math.max(0.18, 1 - abs * 0.28));
    card.style.zIndex = String(20 - Math.round(abs * 4));
    card.style.transform = `translate(-50%, -50%) translate3d(${x}px, ${y + idle}px, ${-abs * 80}px) rotate(${rot}deg) rotateY(${tilt}deg) scale(${scale})`;
  }

  function render(time) {
    for (let i = 0; i < count; i += 1) {
      place(leftCards[i], i - current, "left", time);
      place(rightCards[i], i - current, "right", time + 180);
    }
    const nearest = Math.max(0, Math.min(count - 1, Math.round(current)));
    setCopy(nearest);
  }

  function bump(delta) {
    target = Math.max(0, Math.min(count - 1, target + delta));
    lastInput = performance.now();
  }

  function snap() {
    target = Math.round(target);
  }

  function frame(time) {
    if (!reduceMotion && !dragging && time - lastInput > 2200 && target < count - 1) {
      target = Math.min(count - 1, target + 0.0018);
    }
    current += (target - current) * (reduceMotion ? 1 : 0.12);
    render(time);
    requestAnimationFrame(frame);
  }

  wheels.addEventListener("wheel", (event) => {
    const atEnd = target >= count - 1 - 0.02 && event.deltaY > 0;
    const atStart = target <= 0.02 && event.deltaY < 0;
    if (atEnd || atStart || (event.deltaY < 0 && window.scrollY > 8)) return;
    event.preventDefault();
    bump(event.deltaY * 0.0045);
    window.clearTimeout(wheels._snap);
    wheels._snap = window.setTimeout(snap, 140);
  }, { passive: false });

  wheels.addEventListener("pointerdown", (event) => {
    dragging = true;
    lastX = event.clientX;
    wheels.setPointerCapture(event.pointerId);
    lastInput = performance.now();
  });
  wheels.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const dx = event.clientX - lastX;
    lastX = event.clientX;
    bump(-dx * 0.008);
  });
  wheels.addEventListener("pointerup", () => {
    dragging = false;
    snap();
  });
  wheels.addEventListener("pointercancel", () => {
    dragging = false;
    snap();
  });
  wheels.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      bump(1);
      snap();
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      bump(-1);
      snap();
    }
  });

  requestAnimationFrame(frame);
}

menu?.addEventListener("click", () => header.classList.toggle("open"));
closeMarquee?.addEventListener("click", () => marquee?.classList.add("closed"));
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();
tickClock();
setInterval(tickClock, 30000);
startWheels();
runBoot();

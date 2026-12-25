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

menu?.addEventListener("click", () => header.classList.toggle("open"));
closeMarquee?.addEventListener("click", () => marquee?.classList.add("closed"));
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();
tickClock();
setInterval(tickClock, 30000);

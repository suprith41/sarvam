import { api, dayOf, esc, isToday, languageName, timeOf, toast } from "/common.js";

const $ = (id) => document.getElementById(id);
let parents = [];
let current = null;

const WELLBEING_TEXT = { "very unwell": "Very unwell", unwell: "Unwell", okay: "Okay", well: "Well", "very well": "Very well" };

async function load() {
  const health = await api("/api/health");
  if (!health.sarvamConfigured) {
    $("notice").innerHTML = "<h3>Sarvam API key missing</h3>Add <code>SARVAM_API_KEY</code> to <code>.env</code> and restart the server. Calls and prescription reading need it.";
    $("notice").classList.remove("hidden");
  }

  parents = await api("/api/parents");
  if (!parents.length) {
    $("empty").classList.remove("hidden");
    return;
  }
  const wanted = new URLSearchParams(location.search).get("p");
  renderTabs();
  await select(parents.find((p) => p.id === wanted)?.id ?? parents[0].id);
}

function renderTabs() {
  $("tabs").innerHTML = parents.length > 1
    ? parents.map((p) => `<button data-id="${p.id}">${esc(p.addressAs)}</button>`).join("")
    : "";
  $("tabs").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => select(b.dataset.id)));
}

async function select(id) {
  current = await api(`/api/parents/${id}`);
  history.replaceState(null, "", `/family?p=${id}`);
  $("tabs").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.id === id));
  await render();
  $("dash").classList.remove("hidden");
}

function callUrl() {
  return `${location.origin}/call/${current.id}`;
}

async function render() {
  const p = current;
  const last = p.calls[0] ?? null;
  const lang = await languageName(p.language);

  $("todayWith").textContent = `Today with ${p.addressAs}`;
  $("pName").textContent = p.addressAs;
  $("pMeta").innerHTML = `
    <div>Language: <b>${esc(lang)}</b></div>
    <div>Daily call: <b>${esc(p.callTime)}</b></div>
    <div>Last call: <b>${last ? `${dayOf(last.endedAt)}, ${timeOf(last.endedAt)}` : "not yet"}</b></div>
    <div class="small muted">${p.routine.medicines.length} medicine${p.routine.medicines.length === 1 ? "" : "s"} in the routine</div>`;
  $("editLink").href = `/setup?edit=${p.id}`;
  $("callNow").href = callUrl();

  const message = `Roz will call you every day. Tap this link to talk: ${callUrl()}`;
  $("waLink").href = `https://wa.me/?text=${encodeURIComponent(message)}`;

  renderToday(isToday(last?.endedAt) ? last : null);
  renderSummary(last);
  renderAlert(isToday(last?.endedAt) ? last : null);
  renderReminders(p);
  renderHistory(p.calls);
}

function localToday() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function parseDue(dueDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate || "");
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function daysUntil(dueDate) {
  const due = parseDue(dueDate);
  if (!due) return null;
  return Math.round((due - localToday()) / 86_400_000);
}

function dueLabel(days) {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days > 1) return `in ${days} days`;
  if (days === -1) return "yesterday";
  return `${Math.abs(days)} days ago`;
}

function formatDue(dueDate) {
  const due = parseDue(dueDate);
  return due ? due.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) : dueDate;
}

function reminderList(parent) {
  return (parent.routine?.reminders ?? [])
    .map((item) => ({ ...item, days: daysUntil(item.dueDate) }))
    .filter((item) => item.days !== null)
    .sort((a, b) => a.days - b.days);
}

function isClose(item) {
  return item.days <= 3 && item.days >= -7;
}

function popupKey(parent) {
  const today = localToday();
  const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return `roz-reminders:${parent.id}:${stamp}`;
}

function renderReminders(parent) {
  const items = reminderList(parent);
  const close = items.filter(isClose);

  if (!items.length) {
    $("reminders").innerHTML = `<p class="muted">No appointments yet. Add a doctor visit or sugar test when you set up the routine.</p>`;
  } else {
    $("reminders").innerHTML = items.map((item) => {
      const soon = isClose(item) ? " soon" : "";
      return `<div class="reminder${soon}"><b>${esc(item.title)}</b><span>${esc(formatDue(item.dueDate))} · ${esc(dueLabel(item.days))}</span></div>`;
    }).join("");
  }

  if (!close.length) {
    $("reminderBanner").classList.add("hidden");
    $("reminderPopup").classList.add("hidden");
    return;
  }

  const lines = close.map((item) => `${esc(item.title)} is ${esc(dueLabel(item.days))} (${esc(formatDue(item.dueDate))})`).join("<br>");
  $("reminderBanner").innerHTML = `<h3>Reminder for ${esc(parent.addressAs)}</h3>${lines}`;
  $("reminderBanner").classList.remove("hidden");

  if (sessionStorage.getItem(popupKey(parent))) {
    $("reminderPopup").classList.add("hidden");
    return;
  }

  $("reminderPopupTitle").textContent = `Coming up for ${parent.addressAs}`;
  $("reminderPopupBody").innerHTML = close.map((item) => `
    <p><b>${esc(item.title)}</b><br><span class="muted">${esc(formatDue(item.dueDate))} · ${esc(dueLabel(item.days))}</span></p>
  `).join("");
  $("reminderPopup").classList.remove("hidden");
}

function check(state, label) {
  const cls = state === true ? "yes" : state === false ? "no" : "";
  const mark = state === true ? "✓" : state === false ? "✗" : "";
  return `<div class="check ${cls}"><span class="box">${mark}</span>${esc(label)}</div>`;
}

function renderToday(call) {
  const r = call?.report;
  const routine = current.routine;
  if (!r) {
    $("today").innerHTML = `<p class="muted">No call yet today. Roz checks in at ${esc(current.callTime)}.</p>`;
    return;
  }
  const items = [];
  if (routine.walk) items.push(check(r.walked, r.walk_minutes ? `Walk, about ${r.walk_minutes} min` : "Walk"));
  if (routine.medicines.length) {
    const meds = call.assessment?.medicines;
    items.push(check(meds === "all_taken" ? true : meds === "some_missed" || meds === "none_taken" ? false : null, "Medicines"));
    for (const m of r.medicines ?? []) items.push(`<div class="small muted" style="margin-left:36px">${m.taken === true ? "✓" : m.taken === false ? "✗" : "?"} ${esc(m.name)}</div>`);
  }
  if (routine.checkBp) items.push(check(r.bp ? true : null, r.bp ? `BP ${r.bp}` : "BP"));
  if (routine.checkSugar) items.push(check(r.sugar ? true : null, r.sugar ? `Sugar ${r.sugar}` : "Sugar"));
  if (call.assessment?.wellbeing) items.push(`<p>Feeling: <span class="pill">${esc(WELLBEING_TEXT[call.assessment.wellbeing] ?? call.assessment.wellbeing)}</span> ${r.feeling ? esc(r.feeling) : ""}</p>`);
  $("today").innerHTML = items.join("");
}

function renderSummary(call) {
  if (!call) {
    $("summary").innerHTML = `<p class="muted">After each call, you'll hear a short summary here.</p>`;
    return;
  }
  $("summary").innerHTML = `
    <p class="small muted">${dayOf(call.endedAt)}, ${timeOf(call.endedAt)}</p>
    <p>${esc(call.summary)}</p>
    ${call.report?.message_for_family ? `<p><b>Message for you:</b> ${esc(call.report.message_for_family)}</p>` : ""}
    ${call.summaryAudio ? `<audio controls preload="none" src="${call.summaryAudio}"></audio>` : ""}`;
}

function renderAlert(call) {
  const a = call?.assessment;
  if (!a?.alert) {
    $("alert").classList.add("hidden");
    return;
  }
  const concerns = call.report?.concerns?.length ? call.report.concerns.map(esc).join(", ") : "Something in today's call needs your attention.";
  $("alert").innerHTML = `<h3>Call ${esc(current.addressAs)} today</h3>${concerns}`;
  $("alert").classList.remove("hidden");
}

function transcript(call) {
  return call.turns.map((t) => {
    const who = t.role === "roz" ? "Roz" : current.addressAs;
    const tr = t.translated ? `<span class="tr">${esc(t.translated)}</span>` : "";
    return `<p><span class="who">${esc(who)}:</span> ${esc(t.text || "(silence)")}${tr}</p>`;
  }).join("");
}

function renderHistory(calls) {
  if (!calls.length) {
    $("history").innerHTML = `<p class="muted">No calls yet. Press <b>Call now</b> to try the first one.</p>`;
    return;
  }
  $("history").innerHTML = calls.map((c) => `
    <details class="history">
      <summary><b>${dayOf(c.endedAt)}, ${timeOf(c.endedAt)}</b> · ${c.assessment?.alert ? "⚠️ needs attention · " : ""}${esc(c.summary?.slice(0, 90) ?? "")}${(c.summary?.length ?? 0) > 90 ? "…" : ""}</summary>
      <div class="transcript">${transcript(c)}</div>
    </details>`).join("");
}

$("copyLink").addEventListener("click", async () => {
  await navigator.clipboard.writeText(callUrl());
  toast("Call link copied");
});

$("reminderPopupClose").addEventListener("click", () => {
  if (current) sessionStorage.setItem(popupKey(current), "1");
  $("reminderPopup").classList.add("hidden");
});

window.addEventListener("focus", () => current && select(current.id));

load().catch((err) => {
  $("notice").textContent = err.message;
  $("notice").classList.remove("hidden");
});

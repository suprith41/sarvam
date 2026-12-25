const CODE_KEY = "roz-access-code";

export async function api(path, { method = "GET", body, form } = {}) {
  const headers = {};
  const code = localStorage.getItem(CODE_KEY);
  if (code) headers["x-roz-code"] = code;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(path, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });

  if (res.status === 401) {
    const entered = prompt("Enter your family access code");
    if (entered) {
      localStorage.setItem(CODE_KEY, entered.trim());
      return api(path, { method, body, form });
    }
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

let languagesPromise;
export function languages() {
  languagesPromise ??= api("/api/languages");
  return languagesPromise;
}

export async function languageName(code) {
  return (await languages()).find((l) => l.code === code)?.name ?? code;
}

export function toast(message) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  document.body.append(el);
  setTimeout(() => el.remove(), 2600);
}

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function timeOf(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function dayOf(iso) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}

export function isToday(iso) {
  return iso && new Date(iso).toDateString() === new Date().toDateString();
}

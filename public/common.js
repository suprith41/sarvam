const CODE_KEY = "roz-access-code";

export const FALLBACK_LANGUAGES = [
  { code: "hi-IN", name: "Hindi", native: "हिन्दी" },
  { code: "kn-IN", name: "Kannada", native: "ಕನ್ನಡ" },
  { code: "ta-IN", name: "Tamil", native: "தமிழ்" },
  { code: "te-IN", name: "Telugu", native: "తెలుగు" },
  { code: "ml-IN", name: "Malayalam", native: "മലയാളം" },
  { code: "mr-IN", name: "Marathi", native: "मराठी" },
  { code: "bn-IN", name: "Bengali", native: "বাংলা" },
  { code: "gu-IN", name: "Gujarati", native: "ગુજરાતી" },
  { code: "pa-IN", name: "Punjabi", native: "ਪੰਜਾਬੀ" },
  { code: "od-IN", name: "Odia", native: "ଓଡ଼ିଆ" },
  { code: "en-IN", name: "English", native: "English" },
];

export async function api(path, { method = "GET", body, form } = {}) {
  const headers = {};
  const code = localStorage.getItem(CODE_KEY);
  if (code) headers["x-roz-code"] = code;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(path, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  } catch {
    throw new Error("Could not reach the Roz server. Open the app from the Node server and try again.");
  }

  if (res.status === 401) {
    const entered = prompt("Enter your family access code");
    if (entered) {
      localStorage.setItem(CODE_KEY, entered.trim());
      return api(path, { method, body, form });
    }
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.error) throw new Error(data.error);
    if (res.status === 404) throw new Error("Roz server API is not available on this host. On Vercel, set Root Directory to the repo root, Framework Preset to Express, add SARVAM_API_KEY, and redeploy.");
    throw new Error(`Request failed (${res.status})`);
  }
  return data;
}

let languagesPromise;
export function languages() {
  languagesPromise ??= api("/api/languages")
    .then((data) => (Array.isArray(data) && data.length ? data : FALLBACK_LANGUAGES))
    .catch(() => FALLBACK_LANGUAGES);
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

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
  apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

export function isoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

export function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function validDate(year, month, day) {
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

export function parseBaseDate(value, fallback = new Date()) {
  const iso = parseIsoDate(String(value || "").slice(0, 10));
  if (iso) return iso;
  const parsed = parseDueDate(value, fallback);
  return parsed ? parseIsoDate(parsed) : fallback;
}

// Turns prescription wording such as "28 Dec 2026" or "after 30 days" into YYYY-MM-DD.
export function parseDueDate(text, baseDate = new Date()) {
  if (!text) return null;
  const raw = String(text).trim();
  const iso = parseIsoDate(raw.slice(0, 10));
  if (iso) return isoDate(iso);

  const dmy = raw.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/);
  if (dmy) {
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    const date = validDate(year, Number(dmy[2]), Number(dmy[1]));
    if (date) return isoDate(date);
  }

  const dayMonth = raw.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s*,?\s*(\d{4})\b/);
  if (dayMonth && MONTHS[dayMonth[2].toLowerCase()]) {
    const date = validDate(Number(dayMonth[3]), MONTHS[dayMonth[2].toLowerCase()], Number(dayMonth[1]));
    if (date) return isoDate(date);
  }

  const monthDay = raw.match(/\b([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (monthDay && MONTHS[monthDay[1].toLowerCase()]) {
    const date = validDate(Number(monthDay[3]), MONTHS[monthDay[1].toLowerCase()], Number(monthDay[2]));
    if (date) return isoDate(date);
  }

  const afterDays = raw.match(/\b(?:after|in)\s+(\d+)\s+days?\b/i);
  if (afterDays) return isoDate(addDays(baseDate, Number(afterDays[1])));

  const afterWeeks = raw.match(/\b(?:after|in)\s+(\d+)\s+weeks?\b/i);
  if (afterWeeks) return isoDate(addDays(baseDate, Number(afterWeeks[1]) * 7));

  const afterMonths = raw.match(/\b(?:after|in)\s+(\d+)\s+months?\b/i);
  if (afterMonths) {
    const months = Number(afterMonths[1]);
    return isoDate(new Date(baseDate.getFullYear(), baseDate.getMonth() + months, baseDate.getDate()));
  }

  return null;
}

function reminderKey(item) {
  return `${item.title.toLowerCase()}|${item.dueDate}`;
}

function cleanReminder(item, baseDate) {
  const title = String(item?.title || item?.name || "").trim().slice(0, 120);
  if (!title) return null;
  const dueDate = parseDueDate(item?.dueDate || item?.due_date || item?.when || item?.date, baseDate);
  if (!dueDate) return null;
  return {
    title,
    dueDate,
    notes: String(item?.notes || item?.when || "").trim().slice(0, 200),
  };
}

function titleFromSentence(sentence) {
  const text = sentence.replace(/^[\s•\-\d.]+/, "").trim();
  if (/sugar|glucose|hba1c|fasting/i.test(text)) return "Sugar test";
  if (/doctor|clinic|review|follow[- ]?up|appointment|consult/i.test(text)) return "Doctor visit";
  if (/test|lab|investigation/i.test(text)) return "Lab test";
  return text.slice(0, 80);
}

// Pulls dated follow-ups out of free-text advice when Document AI misses the list.
export function remindersFromAdvice(advice, baseDate = new Date()) {
  const reminders = [];
  const chunks = String(advice || "")
    .split(/[\n.•]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  for (const chunk of chunks) {
    if (!/(doctor|clinic|review|follow[- ]?up|appointment|sugar|glucose|hba1c|test|lab)/i.test(chunk)) continue;
    const dueDate = parseDueDate(chunk, baseDate);
    if (!dueDate) continue;
    reminders.push({ title: titleFromSentence(chunk), dueDate, notes: chunk.slice(0, 200) });
  }
  return reminders;
}

export function normalizeReminders(list, { advice = "", prescriptionDate } = {}) {
  const baseDate = parseBaseDate(prescriptionDate);
  const merged = [];
  const seen = new Set();

  const add = (item) => {
    const reminder = cleanReminder(item, baseDate);
    if (!reminder) return;
    const key = reminderKey(reminder);
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(reminder);
  };

  for (const item of Array.isArray(list) ? list : []) {
    add(item);
    if (merged.length >= 8) return merged;
  }

  const knownDates = new Set(merged.map((item) => item.dueDate));
  for (const item of remindersFromAdvice(advice, baseDate)) {
    if (knownDates.has(item.dueDate)) continue;
    add(item);
    if (merged.length >= 8) break;
  }
  return merged;
}

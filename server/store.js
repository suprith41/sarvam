import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_DIR = process.env.ROZ_DATA_DIR || (process.env.VERCEL ? "/tmp/roz-data" : path.resolve("data"));
const DB_FILE = path.join(DATA_DIR, "db.json");
export const AUDIO_DIR = path.join(DATA_DIR, "audio");

fs.mkdirSync(AUDIO_DIR, { recursive: true });

let db = { parents: [], calls: [] };
if (fs.existsSync(DB_FILE)) {
  db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}

let writing = Promise.resolve();
function save() {
  const snapshot = JSON.stringify(db, null, 2);
  writing = writing.then(() => fs.promises.writeFile(DB_FILE + ".tmp", snapshot)).then(() => fs.promises.rename(DB_FILE + ".tmp", DB_FILE));
  return writing;
}

// Call links are shared with the parent, so ids must be hard to guess.
export const newId = () => crypto.randomBytes(12).toString("base64url");

export function listParents() {
  return db.parents;
}

export function getParent(id) {
  return db.parents.find((p) => p.id === id) ?? null;
}

export function findParentByPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return null;
  return db.parents.find((p) => String(p.phone || "").replace(/\D/g, "").endsWith(digits.slice(-10))) ?? null;
}

export async function createParent(data) {
  const parent = { id: newId(), createdAt: new Date().toISOString(), ...data };
  db.parents.push(parent);
  await save();
  return parent;
}

export async function updateParent(id, patch) {
  const parent = getParent(id);
  if (!parent) return null;
  Object.assign(parent, patch);
  await save();
  return parent;
}

export async function deleteParent(id) {
  db.parents = db.parents.filter((p) => p.id !== id);
  db.calls = db.calls.filter((c) => c.parentId !== id);
  await save();
}

export function getCall(id) {
  return db.calls.find((c) => c.id === id) ?? null;
}

export function getCallByAttempt(attemptId) {
  return db.calls.find((c) => c.attemptId === attemptId) ?? null;
}

export function listCalls() {
  return db.calls;
}

export function callsForParent(parentId) {
  return db.calls.filter((c) => c.parentId === parentId).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function createCall(parentId, extra = {}) {
  const call = {
    id: newId(),
    parentId,
    startedAt: new Date().toISOString(),
    status: extra.status || "live",
    channel: extra.channel || "browser",
    turns: [],
    ...extra,
  };
  db.calls.push(call);
  await save();
  return call;
}

export async function updateCall(call) {
  const i = db.calls.findIndex((c) => c.id === call.id);
  if (i >= 0) db.calls[i] = call;
  await save();
  return call;
}

export async function saveAudio(name, base64) {
  const file = path.join(AUDIO_DIR, name);
  await fs.promises.writeFile(file, Buffer.from(base64, "base64"));
  return `/audio/${name}`;
}

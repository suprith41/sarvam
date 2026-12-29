import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import multer from "multer";
import { client, MODELS, transcribe } from "./sarvam.js";
import { LANGUAGES, isLanguage } from "./languages.js";
import * as store from "./store.js";
import { finishCall, nextRozTurn, readPrescription } from "./roz.js";
import { normalizeReminders } from "./reminders.js";
import { ingestVoiceEvent, onStartContext, pollPhoneCalls, startPhoneCall, startPhoneWorkers } from "./phone.js";
import { normalizePhone, voiceConfig, voiceConfigured } from "./voice.js";

const app = express();
const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
const ACCESS_CODE = process.env.ROZ_ACCESS_CODE || "";

app.use(express.json({ limit: "1mb" }));

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// The family dashboard can be locked with a shared code. Call links stay open: each one
// carries the parent's unguessable id, so the parent never has to type anything.
function familyOnly(req, res, next) {
  if (!ACCESS_CODE || req.get("x-roz-code") === ACCESS_CODE) return next();
  res.status(401).json({ error: "Enter the family access code." });
}

app.get("/api/health", (req, res) => {
  const voice = voiceConfig();
  res.json({
    ok: true,
    sarvamConfigured: Boolean(client),
    phoneConfigured: voiceConfigured(),
    agentPhone: voice.agentPhone || null,
    locked: Boolean(ACCESS_CODE),
    models: MODELS,
  });
});

app.get("/api/languages", (req, res) => res.json(LANGUAGES));

function cleanParent(body) {
  const errors = [];
  const text = (v, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const parent = {
    name: text(body.name),
    addressAs: text(body.addressAs) || text(body.name),
    familyName: text(body.familyName),
    language: body.language,
    familyLanguage: body.familyLanguage || "en-IN",
    phone: normalizePhone(body.phone),
    callTime: /^\d{2}:\d{2}$/.test(body.callTime) ? body.callTime : "19:00",
    routine: {
      walk: body.routine?.walk !== false,
      checkBp: Boolean(body.routine?.checkBp),
      checkSugar: Boolean(body.routine?.checkSugar),
      advice: text(body.routine?.advice, 500),
      medicines: (Array.isArray(body.routine?.medicines) ? body.routine.medicines : [])
        .slice(0, 15)
        .map((m) => ({ name: text(m?.name), dose: text(m?.dose), timing: text(m?.timing) }))
        .filter((m) => m.name),
      reminders: normalizeReminders(body.routine?.reminders),
    },
  };
  if (!parent.name) errors.push("Name is required.");
  if (body.phone && !parent.phone) errors.push("Enter a valid Indian mobile number.");
  if (!isLanguage(parent.language)) errors.push("Pick the language Roz should speak.");
  if (!isLanguage(parent.familyLanguage)) errors.push("Pick a language for the family summary.");
  return { parent, errors };
}

function withLastCall(parent) {
  const last = store.callsForParent(parent.id).find((c) => c.status === "done") ?? null;
  return { ...parent, lastCall: last };
}

app.get("/api/parents", familyOnly, (req, res) => {
  res.json(store.listParents().map(withLastCall));
});

app.get("/api/parents/:id", familyOnly, (req, res) => {
  const parent = store.getParent(req.params.id);
  if (!parent) return res.status(404).json({ error: "Not found." });
  res.json({
    ...parent,
    calls: store.callsForParent(parent.id).filter((c) => ["done", "missed", "failed"].includes(c.status)),
    liveCall: store.callsForParent(parent.id).find((c) => ["ringing", "live", "summarising"].includes(c.status)) || null,
  });
});

app.post("/api/parents", familyOnly, wrap(async (req, res) => {
  const { parent, errors } = cleanParent(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });
  res.status(201).json(await store.createParent(parent));
}));

app.put("/api/parents/:id", familyOnly, wrap(async (req, res) => {
  if (!store.getParent(req.params.id)) return res.status(404).json({ error: "Not found." });
  const { parent, errors } = cleanParent(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });
  res.json(await store.updateParent(req.params.id, parent));
}));

app.delete("/api/parents/:id", familyOnly, wrap(async (req, res) => {
  if (!store.getParent(req.params.id)) return res.status(404).json({ error: "Not found." });
  await store.deleteParent(req.params.id);
  res.status(204).end();
}));

app.post("/api/prescriptions/read", familyOnly, upload.single("file"), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Attach a photo or PDF of the prescription." });
  res.json(await readPrescription(req.file));
}));

// --- The call itself, opened by the parent from a shared link ---

app.get("/api/call/:parentId", (req, res) => {
  const parent = store.getParent(req.params.parentId);
  if (!parent) return res.status(404).json({ error: "This call link is not valid." });
  res.json({ addressAs: parent.addressAs, language: parent.language, familyName: parent.familyName });
});

app.post("/api/call/:parentId/start", wrap(async (req, res) => {
  const parent = store.getParent(req.params.parentId);
  if (!parent) return res.status(404).json({ error: "This call link is not valid." });
  const call = await store.createCall(parent.id);
  const turn = await nextRozTurn(parent, call).catch(async (err) => {
    call.status = "failed";
    await store.updateCall(call);
    throw err;
  });
  call.turns.push({ role: "roz", text: turn.text, at: new Date().toISOString() });
  await store.updateCall(call);
  res.json({ callId: call.id, text: turn.text, audio: turn.audio, done: turn.done });
}));

function liveCall(req, res) {
  const call = store.getCall(req.params.callId);
  const parent = call && store.getParent(call.parentId);
  if (!call || !parent) {
    res.status(404).json({ error: "Call not found." });
    return {};
  }
  if (call.status !== "live") {
    res.status(409).json({ error: "This call has ended." });
    return {};
  }
  return { call, parent };
}

app.post("/api/calls/:callId/turn", upload.single("audio"), wrap(async (req, res) => {
  const { call, parent } = liveCall(req, res);
  if (!call) return;
  const heard = req.file && req.file.size > 1000 ? await transcribe(req.file.buffer, req.file.mimetype, parent.language) : "";
  call.turns.push({ role: "parent", text: heard, at: new Date().toISOString() });
  const turn = await nextRozTurn(parent, call);
  call.turns.push({ role: "roz", text: turn.text, at: new Date().toISOString() });
  await store.updateCall(call);
  res.json({ heard, text: turn.text, audio: turn.audio, done: turn.done });
}));

app.post("/api/parents/:id/phone-call", familyOnly, wrap(async (req, res) => {
  const parent = store.getParent(req.params.id);
  if (!parent) return res.status(404).json({ error: "Not found." });
  const call = await startPhoneCall(parent, { req });
  res.status(201).json({ callId: call.id, status: call.status, phone: call.phone });
}));

app.get("/api/calls/:callId", familyOnly, wrap(async (req, res) => {
  await pollPhoneCalls();
  const call = store.getCall(req.params.callId);
  if (!call) return res.status(404).json({ error: "Call not found." });
  res.json({
    id: call.id,
    status: call.status,
    channel: call.channel || "browser",
    summary: call.summary || null,
    endedAt: call.endedAt || null,
  });
}));

// Sarvam Voice Agents posts here after a phone call. Keep it open: Sarvam cannot send the family code.
app.post("/api/voice/webhook", wrap(async (req, res) => {
  const result = await ingestVoiceEvent(req.body || {});
  res.json(result);
}));

app.post("/api/voice/on-start", wrap(async (req, res) => {
  res.json(onStartContext(req.body || {}));
}));

app.post("/api/voice/on-end", wrap(async (req, res) => {
  const result = await ingestVoiceEvent(req.body || {});
  res.json(result);
}));

app.post("/api/calls/:callId/end", wrap(async (req, res) => {
  const { call, parent } = liveCall(req, res);
  if (!call) return;
  call.status = "summarising";
  await store.updateCall(call);
  try {
    const result = await finishCall(parent, call);
    call.report = result.report;
    call.assessment = result.assessment;
    call.summary = result.summary;
    call.summaryAudio = result.summaryAudio ? await store.saveAudio(`${call.id}.wav`, result.summaryAudio) : null;
    call.status = "done";
  } catch (err) {
    call.status = "live";
    throw err;
  } finally {
    call.endedAt = new Date().toISOString();
    await store.updateCall(call);
  }
  res.json({ summary: call.summary });
}));

app.use("/audio", express.static(store.AUDIO_DIR));
app.get("/call/:parentId", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "call.html")));
app.get("/setup", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "setup.html")));
app.get("/family", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "family.html")));
app.get("/video", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "video.html")));
app.get("/videos1", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "videos1.html")));
app.use(express.static(PUBLIC_DIR));

function errorDetail(err) {
  const detail = err.body?.error?.data?.details || err.body?.detail || err.body?.error?.message || err.body?.message || err.message || "";
  const cause = err.cause?.cause?.code || err.cause?.code || err.cause?.message || err.cause?.cause?.message;
  if (/fetch failed/i.test(detail)) {
    return cause
      ? `Could not reach Sarvam (${cause}). Check the server internet connection and try again.`
      : "Could not reach Sarvam. Check the server internet connection and try again.";
  }
  return detail || "Something went wrong.";
}

app.use((err, req, res, next) => {
  const status = err.statusCode || err.status || 500;
  const detail = errorDetail(err);
  console.error(`[${req.method} ${req.path}]`, status, detail, err.cause || "");
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: detail });
});

export default app;

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (!process.env.VERCEL && isDirectRun) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => {
    console.log(`Roz is running on http://localhost:${port}`);
    if (!client) console.warn("SARVAM_API_KEY is not set: calls and prescription reading will fail until you add it to .env");
    if (!voiceConfigured()) console.warn("Voice Agents phone calls are not configured yet. Browser calls still work.");
    startPhoneWorkers();
  });
}

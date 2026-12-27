import { checklist, finishCall } from "./roz.js";
import { languageName } from "./languages.js";
import * as store from "./store.js";
import {
  findAttempt,
  getTranscript,
  normalizePhone,
  phonesMatch,
  placeOutboundCall,
  turnsFromTranscript,
  turnsFromWebhook,
  voiceConfig,
  voiceConfigured,
  voiceLanguageName,
} from "./voice.js";

const RING_TIMEOUT_MS = 10 * 60_000;
const RETRY_AFTER_MS = 15 * 60_000;
const POLL_MS = 8_000;

export function agentVariables(parent) {
  return {
    parent_id: parent.id,
    address_as: parent.addressAs,
    family_name: parent.familyName || "the family",
    language_name: languageName(parent.language),
    checklist: checklist(parent),
  };
}

export function publicBaseUrl(req) {
  const configured = voiceConfig().publicUrl;
  if (configured) return configured;
  if (!req) return "";
  const host = req.get("x-forwarded-host") || req.get("host");
  if (!host || /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) return "";
  const proto = req.get("x-forwarded-proto") || req.protocol || "https";
  return `${proto}://${host}`;
}

function livePhoneCall(parentId) {
  return store.callsForParent(parentId).find((c) => ["ringing", "live", "summarising"].includes(c.status) && c.channel === "phone") || null;
}

function alreadyCalledToday(parentId) {
  return store.callsForParent(parentId).some((c) => {
    if (c.channel !== "phone") return false;
    if (!["done", "missed", "failed", "ringing", "live", "summarising"].includes(c.status)) return false;
    return new Date(c.startedAt).toDateString() === new Date().toDateString();
  });
}

async function completeCall(call, parent, turns, { missedReason } = {}) {
  if (!call || ["done", "missed", "failed", "summarising"].includes(call.status)) return call;
  if (missedReason) {
    call.status = missedReason === "failed" ? "failed" : "missed";
    call.summary = missedReason === "failed"
      ? `Roz could not reach ${parent.addressAs}.`
      : `${parent.addressAs} did not answer this call.`;
    call.endedAt = new Date().toISOString();
    call.turns = turns || call.turns;
    await store.updateCall(call);
    if (call.status === "missed" && !call.retryOf) scheduleRetry(parent, call);
    return call;
  }

  call.turns = turns?.length ? turns : call.turns;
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
  return call;
}

function scheduleRetry(parent, call) {
  call.retryAt = new Date(Date.now() + RETRY_AFTER_MS).toISOString();
  store.updateCall(call).catch(() => {});
}

async function settleFromAnalytics(call) {
  const parent = store.getParent(call.parentId);
  if (!parent || !call.attemptId) return call;
  if (Date.now() - new Date(call.startedAt).getTime() > RING_TIMEOUT_MS && ["ringing", "live"].includes(call.status)) {
    return completeCall(call, parent, call.turns, { missedReason: "no_answer" });
  }
  let attempt;
  try {
    attempt = await findAttempt(call.attemptId, call.startedAt);
  } catch (err) {
    console.warn("[phone] could not poll attempt", call.attemptId, err.message);
    return call;
  }
  if (!attempt) return call;

  const status = attempt.connectivity_status;
  if (status === "connected") {
    call.status = "live";
    call.interactionId = attempt.interaction_id || call.interactionId;
    await store.updateCall(call);
    if (!attempt.end_datetime) return call;
    let turns = call.turns;
    try {
      const messages = await getTranscript(attempt.interaction_id);
      const mapped = turnsFromTranscript(messages);
      if (mapped.length) turns = mapped;
    } catch (err) {
      console.warn("[phone] transcript not ready", err.message);
      if (!turns.length) return call;
    }
    return completeCall(call, parent, turns);
  }
  if (status === "no_answer" || status === "busy") return completeCall(call, parent, [], { missedReason: status });
  if (status === "failed") return completeCall(call, parent, [], { missedReason: "failed" });
  return call;
}

export async function startPhoneCall(parent, { req, retryOf } = {}) {
  if (!voiceConfigured()) {
    const err = new Error("Phone calls are not set up yet. Add the Voice Agents settings to .env.");
    err.status = 503;
    throw err;
  }
  const phone = normalizePhone(parent.phone);
  if (!phone) {
    const err = new Error("Add their phone number on the routine page first.");
    err.status = 400;
    throw err;
  }
  const existing = livePhoneCall(parent.id);
  if (existing) return existing;

  const call = await store.createCall(parent.id, {
    channel: "phone",
    status: "ringing",
    phone,
    retryOf: retryOf || null,
  });

  const base = publicBaseUrl(req);
  try {
    const placed = await placeOutboundCall({
      phone,
      variables: agentVariables(parent),
      languageName: voiceLanguageName(parent.language),
      webhookUrl: base ? `${base}/api/voice/webhook` : "",
      metadata: { callId: call.id, parentId: parent.id },
    });
    call.attemptId = placed.attempt_id;
    await store.updateCall(call);
  } catch (err) {
    call.status = "failed";
    call.summary = err.message;
    call.endedAt = new Date().toISOString();
    await store.updateCall(call);
    throw err;
  }
  return call;
}

export async function ingestVoiceEvent(payload = {}) {
  const metadata = payload.webhook_config?.metadata || payload.metadata || {};
  const attemptId = payload.attempt_id;
  const phone = normalizePhone(payload.user_phone_number || payload.user_contact || "");
  let call = (metadata.callId && store.getCall(metadata.callId))
    || (attemptId && store.getCallByAttempt(attemptId))
    || null;
  let parent = call ? store.getParent(call.parentId) : (metadata.parentId && store.getParent(metadata.parentId));
  if (!parent && phone) parent = store.findParentByPhone(phone);
  if (!parent) return { ok: false, error: "No matching parent." };

  if (!call) {
    call = await store.createCall(parent.id, {
      channel: "phone",
      status: "live",
      phone: phone || parent.phone,
      attemptId: attemptId || payload.interaction_id || null,
      direction: payload.deployment_id ? "inbound" : "outbound",
    });
  }

  const status = payload.status || payload.connectivity_status;
  if (status === "no_answer" || status === "busy") {
    await completeCall(call, parent, [], { missedReason: status });
    return { ok: true, callId: call.id };
  }
  if (status === "failed") {
    await completeCall(call, parent, [], { missedReason: "failed" });
    return { ok: true, callId: call.id };
  }

  call.interactionId = payload.interaction_id || call.interactionId;
  let turns = turnsFromWebhook(payload.interaction_transcript);
  if (call.interactionId) {
    try {
      const mapped = turnsFromTranscript(await getTranscript(call.interactionId));
      if (mapped.length) turns = mapped;
    } catch {
      // Keep the webhook transcript if analytics is not ready yet.
    }
  }
  await completeCall(call, parent, turns);
  return { ok: true, callId: call.id };
}

export function onStartContext(body = {}) {
  const phone = normalizePhone(
    body.user_phone_number
    || body.user_contact
    || body.phone
    || body.caller_phone_number
    || body.metadata?.user_phone_number
    || "",
  );
  const parent = phone ? store.findParentByPhone(phone) : null;
  if (!parent) {
    return {
      agent_variables: {
        address_as: "there",
        family_name: "the family",
        language_name: "English",
        checklist: "Greet them, say Roz only calls people the family has added, and end the call kindly.",
      },
    };
  }
  return { agent_variables: agentVariables(parent), user_identifier: parent.id };
}

export async function pollPhoneCalls() {
  if (!voiceConfigured()) return;
  const pending = store.listCalls().filter((c) => c.channel === "phone" && ["ringing", "live"].includes(c.status));
  for (const call of pending) {
    try {
      await settleFromAnalytics(call);
    } catch (err) {
      console.warn("[phone] settle failed", call.id, err.message);
    }
  }

  const dueRetries = store.listCalls().filter((c) => c.channel === "phone" && c.status === "missed" && c.retryAt && !c.retryPlaced && new Date(c.retryAt) <= new Date());
  for (const missed of dueRetries) {
    const parent = store.getParent(missed.parentId);
    missed.retryPlaced = true;
    await store.updateCall(missed);
    if (!parent?.phone) continue;
    try {
      await startPhoneCall(parent, { retryOf: missed.id });
    } catch (err) {
      console.warn("[phone] retry failed", parent.id, err.message);
    }
  }
}

function indiaNow() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const hour = parts.find((p) => p.type === "hour")?.value;
  const minute = parts.find((p) => p.type === "minute")?.value;
  return `${hour}:${minute}`;
}

export async function runDailyPhoneCalls() {
  if (!voiceConfigured()) return;
  const now = indiaNow();
  for (const parent of store.listParents()) {
    if (!normalizePhone(parent.phone) || parent.callTime !== now) continue;
    if (alreadyCalledToday(parent.id) || livePhoneCall(parent.id)) continue;
    try {
      await startPhoneCall(parent);
      console.log(`[phone] daily call started for ${parent.addressAs}`);
    } catch (err) {
      console.warn("[phone] daily call failed", parent.addressAs, err.message);
    }
  }
}

export function startPhoneWorkers() {
  if (process.env.VERCEL) return;
  setInterval(() => {
    pollPhoneCalls().catch((err) => console.warn("[phone] poll", err.message));
    runDailyPhoneCalls().catch((err) => console.warn("[phone] daily", err.message));
  }, POLL_MS).unref();
}

export { phonesMatch, voiceConfigured };

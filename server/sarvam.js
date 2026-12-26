import { SarvamAIClient } from "sarvamai";

const apiKey = process.env.SARVAM_API_KEY;
export const client = apiKey ? new SarvamAIClient({ apiSubscriptionKey: apiKey }) : null;

export const MODELS = {
  stt: "saaras:v4",
  tts: process.env.ROZ_TTS_MODEL || "bulbul:v3",
  dialogue: "sarvam-105b-conversations",
  reasoning: "sarvam-105b",
  decisions: "sarvam-prism",
  translate: "mayura:v1",
};

const SPEAKER = process.env.ROZ_SPEAKER || "ishita";

function requireClient() {
  if (!client) {
    const err = new Error("SARVAM_API_KEY is not set. Add it to .env and restart.");
    err.status = 503;
    throw err;
  }
  return client;
}

// Saaras v4: one clip of up to 30 seconds from the browser call.
export async function transcribe(buffer, mimeType, languageCode) {
  mimeType = (mimeType || "audio/webm").split(";")[0];
  const res = await requireClient().speechToText.transcribe({
    file: { data: buffer, filename: filenameFor(mimeType), contentType: mimeType },
    model: MODELS.stt,
    mode: "transcribe",
    language_code: languageCode,
  });
  return (res.transcript || "").trim();
}

// Bulbul: returns base64 WAV.
export async function speak(text, languageCode, { pace = 0.9 } = {}) {
  const res = await requireClient().textToSpeech.convert({
    text: text.slice(0, 2500),
    language_code: languageCode,
    model: MODELS.tts,
    speaker: SPEAKER,
    pace,
  });
  return res.audios.join("");
}

// Sarvam 105B through the /v2 Chat Completions API.
export async function chat(messages, { model = MODELS.dialogue, maxTokens = 400, temperature = 0.6, json = false, sessionId } = {}) {
  const request = { model, messages, max_tokens: maxTokens, temperature };
  if (model === MODELS.reasoning) request.reasoning_effort = "low";
  if (json) request.response_format = { type: "json_object" };
  const res = await requireClient().chat.completionsV2(
    request,
    sessionId ? { headers: { "x-session-affinity": sessionId } } : undefined,
  );
  const content = res.choices?.[0]?.message?.content ?? "";
  return stripThinking(content).trim();
}

export async function chatJson(messages, opts = {}) {
  const text = await chat(messages, { model: MODELS.reasoning, maxTokens: 4096, temperature: 0.2, json: true, ...opts });
  return parseJson(text);
}

// Sarvam Prism: calibrated probabilities instead of generated text.
export async function decide(state, questions) {
  const res = await requireClient().decisions.create({ model: MODELS.decisions, state, questions });
  return res.answers;
}

// Mayura: short texts such as the parent's answers, for family members who read another language.
export async function translate(text, source, target) {
  if (!text || source === target) return text;
  const res = await requireClient().text.translate({
    input: text.slice(0, 1000),
    source_language_code: source,
    target_language_code: target,
    model: MODELS.translate,
    mode: "modern-colloquial",
  });
  return res.translated_text;
}

const DOC_AI_DONE = new Set(["completed", "partially_completed", "failed", "rejected"]);

// Document AI Extract: pulls the medicines out of a prescription photo or PDF.
export async function extractDocument(buffer, mimeType, filename, { schema, instructions, language = "en-IN" }) {
  const c = requireClient();
  const job = await c.docAi.extract({
    file: [{ data: buffer, filename, contentType: mimeType || "application/octet-stream" }],
    schema: JSON.stringify(schema),
    instructions,
    language,
    auto_orient: true,
  }, { timeoutInSeconds: 120 });

  const deadline = Date.now() + 150_000;
  let status = job;
  while (!DOC_AI_DONE.has(status.status)) {
    if (Date.now() > deadline) throw new Error("Reading the prescription took too long. Try a clearer photo.");
    await sleep(2500);
    status = await c.docAi.getStatus(job.job_id);
  }
  if (status.status === "failed" || status.status === "rejected") {
    throw new Error(status.error?.message || `Document AI could not read this file (${status.status}).`);
  }
  const results = await c.docAi.getResults(job.job_id);
  return { result: results.result ?? {}, annotations: results.annotations ?? {} };
}

function filenameFor(mimeType = "") {
  if (mimeType.includes("webm")) return "turn.webm";
  if (mimeType.includes("ogg")) return "turn.ogg";
  if (mimeType.includes("mp4") || mimeType.includes("m4a") || mimeType.includes("aac")) return "turn.mp4";
  if (mimeType.includes("wav")) return "turn.wav";
  return "turn.webm";
}

function stripThinking(text) {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "");
}

export function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error("The model did not return JSON.");
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

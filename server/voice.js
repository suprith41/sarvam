// Sarvam Voice Agents: real phone calls after KYC and a rented number.
// Docs: https://docs.sarvam.ai/api-reference/instant-outbound/create

const LANGUAGE_NAMES = {
  "hi-IN": "Hindi",
  "kn-IN": "Kannada",
  "ta-IN": "Tamil",
  "te-IN": "Telugu",
  "ml-IN": "Malayalam",
  "mr-IN": "Marathi",
  "bn-IN": "Bengali",
  "gu-IN": "Gujarati",
  "pa-IN": "Punjabi",
  "od-IN": "Odia",
  "en-IN": "English",
};

export function voiceConfig() {
  return {
    apiKey: process.env.SARVAM_VOICE_API_KEY || "",
    orgId: process.env.SARVAM_ORG_ID || "",
    workspaceId: process.env.SARVAM_WORKSPACE_ID || "",
    appId: process.env.SARVAM_AGENT_ID || "",
    appVersion: Number(process.env.SARVAM_AGENT_VERSION || 0),
    connectionId: process.env.SARVAM_CONNECTION_ID || "",
    agentPhone: normalizePhone(process.env.SARVAM_AGENT_PHONE || ""),
    publicUrl: (process.env.ROZ_PUBLIC_URL || "").replace(/\/$/, ""),
  };
}

export function voiceConfigured() {
  const c = voiceConfig();
  return Boolean(c.apiKey && c.orgId && c.workspaceId && c.appId && c.appVersion && c.connectionId && c.agentPhone);
}

export function voiceLanguageName(code) {
  return LANGUAGE_NAMES[code] || "English";
}

// Indian mobiles become +91XXXXXXXXXX. Other E.164 numbers are kept.
export function normalizePhone(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  if (raw.startsWith("+") && digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return "";
}

export function phonesMatch(a, b) {
  const left = normalizePhone(a);
  const right = normalizePhone(b);
  return Boolean(left && right && left === right);
}

function requireVoice() {
  if (!voiceConfigured()) {
    const err = new Error("Phone calls need the Voice Agents settings in .env. Add the workspace key, agent, connection and rented number, then restart.");
    err.status = 503;
    throw err;
  }
  return voiceConfig();
}

function voiceErrorDetail(data, status) {
  const detail = data?.error?.data?.details || data?.detail || data?.error?.message || data?.message;
  if (!detail) return `Voice Agents request failed (${status})`;
  return typeof detail === "string" ? detail : JSON.stringify(detail);
}

async function voiceFetch(url, { method = "GET", body } = {}) {
  const { apiKey } = requireVoice();
  const res = await fetch(url, {
    method,
    headers: {
      "X-API-Key": apiKey,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(voiceErrorDetail(data, res.status));
    err.status = res.status;
    err.body = data;
    throw err;
  }
  return data;
}

function unknownAgentVariables(err) {
  return /not found in agent variables/i.test(err?.message || "");
}

export async function placeOutboundCall({ phone, variables, languageName, webhookUrl, metadata }) {
  const c = requireVoice();
  const payload = {
    app_config: {
      app_id: c.appId,
      app_version: c.appVersion,
      connection_config: {
        connection_id: c.connectionId,
        agent_phone_number: c.agentPhone,
      },
      agent_variables: variables,
      app_overrides: {
        initial_language_name: languageName,
      },
    },
    user_config: { user_phone_number: phone },
  };
  if (webhookUrl) payload.webhook_config = { url: webhookUrl, metadata: metadata || null };
  const url = `https://apps.sarvam.ai/api/outbounds/v1/orgs/${c.orgId}/workspaces/${c.workspaceId}/outbounds`;
  try {
    return await voiceFetch(url, { method: "POST", body: payload });
  } catch (err) {
    if (!unknownAgentVariables(err)) throw err;
    // The dashboard agent may still use its own names, such as user_name.
    const fallbacks = [
      { user_name: variables?.address_as || variables?.user_name || "there" },
      null,
    ];
    let last = err;
    for (const agentVariables of fallbacks) {
      const retry = structuredClone(payload);
      if (agentVariables) retry.app_config.agent_variables = agentVariables;
      else delete retry.app_config.agent_variables;
      try {
        return await voiceFetch(url, { method: "POST", body: retry });
      } catch (retryErr) {
        last = retryErr;
        if (!unknownAgentVariables(retryErr)) throw retryErr;
      }
    }
    throw last;
  }
}

function analyticsBase() {
  const c = requireVoice();
  return `https://apps.sarvam.ai/api/analytics/v1/${c.orgId}/${c.workspaceId}/${c.appId}`;
}

function isoRange(startedAt) {
  const start = new Date(new Date(startedAt).getTime() - 10 * 60_000);
  const end = new Date(Date.now() + 5 * 60_000);
  return {
    start: start.toISOString().replace("Z", "+00:00"),
    end: end.toISOString().replace("Z", "+00:00"),
  };
}

export async function findAttempt(attemptId, startedAt) {
  const { start, end } = isoRange(startedAt);
  const params = new URLSearchParams({
    start_datetime: start,
    end_datetime: end,
    limit: "50",
    sort_by: "attempted_at",
    sort_order: "desc",
  });
  try {
    params.set("filter_conditions", JSON.stringify([{ field: "attempt_id", operator: "eq", value: attemptId }]));
    const filtered = await voiceFetch(`${analyticsBase()}/attempts?${params}`);
    const match = (filtered.items || []).find((item) => item.attempt_id === attemptId);
    if (match) return match;
  } catch {
    // Some workspaces reject unknown filter operators. Fall back to the recent list.
  }
  params.delete("filter_conditions");
  const data = await voiceFetch(`${analyticsBase()}/attempts?${params}`);
  return (data.items || []).find((item) => item.attempt_id === attemptId) || null;
}

export async function getTranscript(interactionId) {
  if (!interactionId) return [];
  const encoded = encodeURIComponent(interactionId).replace(/%2F/g, "/");
  const data = await voiceFetch(`${analyticsBase()}/transcripts/${encoded}`);
  return Array.isArray(data.messages) ? data.messages : [];
}

export function turnsFromTranscript(messages = []) {
  return messages
    .map((msg) => {
      const role = msg.role === "user" ? "parent" : "roz";
      const text = String(msg.content || msg.en_text || msg.indic_text || "").trim();
      return text ? { role, text, at: new Date().toISOString() } : null;
    })
    .filter(Boolean);
}

export function turnsFromWebhook(transcript = []) {
  return (Array.isArray(transcript) ? transcript : [])
    .map((msg) => {
      const role = msg.role === "user" ? "parent" : "roz";
      const text = String(msg.indic_text || msg.en_text || msg.content || "").trim();
      return text ? { role, text, at: new Date().toISOString() } : null;
    })
    .filter(Boolean);
}

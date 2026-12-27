import { chat, chatJson, decide, extractDocument, speak, translate } from "./sarvam.js";
import { languageName } from "./languages.js";
import { normalizeReminders } from "./reminders.js";

const END = "[END]";
const MAX_ROZ_TURNS = 14;

export const CALL_OPENER = "[The call has just connected. Start the call.]";
export const SILENCE = "[Nothing was heard. They may not have spoken, or the line was unclear.]";

export function checklist(parent) {
  const steps = [`Greet ${parent.addressAs} warmly and ask how they are feeling today.`];
  if (parent.routine?.walk !== false) steps.push("Ask whether they went for a walk today, and roughly for how long.");
  for (const med of parent.routine?.medicines ?? []) {
    const when = [med.dose, med.timing].filter(Boolean).join(", ");
    steps.push(`Ask whether they took ${med.name}${when ? ` (${when})` : ""}.`);
  }
  if (parent.routine?.checkBp) steps.push("Ask whether they checked their blood pressure today and, if so, the reading.");
  if (parent.routine?.checkSugar) steps.push("Ask whether they checked their blood sugar today and, if so, the reading.");
  steps.push(`Ask if there is anything they want to tell ${parent.familyName || "the family"}.`);
  return steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
}

export function systemPrompt(parent) {
  const language = languageName(parent.language);
  const family = parent.familyName || "their family";
  return `You are Roz, a warm and patient caller who phones ${parent.addressAs} every day on behalf of ${family}.

Speak only in ${language}, in simple everyday spoken ${language}, the way a caring grandchild would. Write ${language} in its own script.
Everything you write is spoken aloud on a phone call: reply in one or two short sentences, ask one question at a time, and never use lists, emojis, symbols or markdown.

Today's checklist, in order:
${checklist(parent)}

When the checklist is done, thank them, say that ${family} will hear how they are doing, say a warm goodbye, and end your message with ${END}.

Rules:
- Never give medical advice, never suggest changing a medicine or dose, and never diagnose.
- If they mention chest pain, trouble breathing, a fall, fainting, confusion or severe pain, calmly say you are telling ${family} right away and that they should call 108 if it feels serious, then end with ${END}.
- If you see "${SILENCE}", gently ask the same thing again in simpler words. If it happens twice in a row, say you will call again later and end with ${END}.
- If they want to chat, listen kindly and reply briefly, then return to the checklist.
- Keep the whole call short, about three minutes.`;
}

function dialogue(parent, call) {
  const messages = [
    { role: "system", content: systemPrompt(parent) },
    { role: "user", content: CALL_OPENER },
  ];
  for (const turn of call.turns) {
    messages.push({ role: turn.role === "roz" ? "assistant" : "user", content: turn.text || SILENCE });
  }
  return messages;
}

// Produces Roz's next line, spoken. `done` is true once Roz has said goodbye.
export async function nextRozTurn(parent, call) {
  const rozTurns = call.turns.filter((t) => t.role === "roz").length;
  let text = await chat(dialogue(parent, call), { sessionId: call.id });
  let done = text.includes(END) || rozTurns + 1 >= MAX_ROZ_TURNS;
  text = text.replaceAll(END, "").trim();
  if (!text) text = "…";
  const audio = await speak(text, parent.language);
  return { text, audio, done };
}

function transcriptText(parent, call) {
  return call.turns
    .map((t) => `${t.role === "roz" ? "Roz" : parent.addressAs}: ${t.text || "(silence)"}`)
    .join("\n");
}

function normalizeReport(report = {}) {
  const medicines = [];
  let nested = {};
  for (const item of Array.isArray(report.medicines) ? report.medicines : []) {
    if (item?.name) medicines.push({ name: item.name, taken: item.taken ?? null });
    else if (item && typeof item === "object") nested = { ...nested, ...item };
  }
  const merged = { ...nested, ...report };
  return {
    feeling: merged.feeling ?? null,
    walked: merged.walked ?? null,
    walk_minutes: merged.walk_minutes ?? null,
    medicines,
    bp: merged.bp ?? null,
    sugar: merged.sugar ?? null,
    concerns: Array.isArray(merged.concerns) ? merged.concerns : [],
    message_for_family: merged.message_for_family ?? null,
    summary: typeof merged.summary === "string" ? merged.summary : "",
  };
}

// Sarvam 105B turns the conversation into a structured report plus a short summary for the family.
async function buildReport(parent, call) {
  const familyLanguage = languageName(parent.familyLanguage || "en-IN");
  const medicineNames = (parent.routine?.medicines ?? []).map((m) => m.name);
  const messages = [
    {
      role: "system",
      content: `You read transcripts of a daily check-in call between Roz and an older parent, and report what was said. Only report what the parent actually said; use null when something was not discussed. Reply with one JSON object and nothing else. Put every key at the top level. medicines must list every routine medicine, and must not contain bp, sugar, summary or any other key.`,
    },
    {
      role: "user",
      content: `Parent: ${parent.addressAs} (${parent.name})
Medicines in their routine: ${medicineNames.length ? medicineNames.join("; ") : "none listed"}

Transcript:
${transcriptText(parent, call)}

Return JSON with exactly these keys:
{
  "feeling": short English phrase for how they said they feel, or null,
  "walked": true, false or null,
  "walk_minutes": number or null,
  "medicines": [{"name": medicine name from the routine, "taken": true, false or null}],
  "bp": the blood pressure reading they gave as a string, or null,
  "sugar": the blood sugar reading they gave as a string, or null,
  "concerns": [short English phrases for any health or safety worries they mentioned],
  "message_for_family": what they asked to tell the family, in English, or null,
  "summary": 2 to 4 short, warm sentences in ${familyLanguage} for the family, starting with "${parent.addressAs}", covering how they feel, the walk, medicines, readings and any worry. Written to be read aloud.
}`,
    },
  ];
  let report = normalizeReport(await chatJson(messages));
  const expected = medicineNames.length;
  if (!report.summary || report.medicines.length < expected) {
    report = normalizeReport(await chatJson(messages));
  }
  return report;
}

// Sarvam Prism decides whether the family should be alerted, with calibrated probabilities.
async function assess(parent, call, report) {
  const answers = await decide(
    { parent: parent.addressAs, transcript: transcriptText(parent, call), report },
    {
      needs_attention: {
        type: "noul",
        instructions: `Should the family call ${parent.addressAs} back today because of a health or safety concern raised in this call?`,
        criteria: {
          true: "They mentioned a symptom, fall, missed essential medicine, unusual reading, distress or confusion.",
          false: "They sound fine and nothing worrying came up.",
        },
      },
      wellbeing: {
        type: "score",
        instructions: "How well is the parent doing today, based on what they said?",
        criteria: ["very unwell", "unwell", "okay", "well", "very well"],
      },
      medicines: {
        type: "choice",
        instructions: "Did they take today's medicines?",
        criteria: {
          all_taken: "They said they took all of them.",
          some_missed: "They missed or forgot at least one.",
          none_taken: "They took none of them.",
          not_discussed: "Medicines were not discussed or the answer was unclear.",
        },
      },
    },
  );
  return {
    alert: answers.needs_attention.noul >= 0.5,
    alertProbability: answers.needs_attention.noul,
    wellbeing: answers.wellbeing.legend[String(Math.round(answers.wellbeing.score))],
    wellbeingScore: answers.wellbeing.score,
    medicines: answers.medicines.choice,
  };
}

async function translateParentTurns(parent, call) {
  const target = parent.familyLanguage || "en-IN";
  if (target === parent.language) return;
  await Promise.all(
    call.turns.map(async (turn) => {
      if (turn.role !== "parent" || !turn.text) return;
      try {
        turn.translated = await translate(turn.text, parent.language, target);
      } catch {
        turn.translated = null;
      }
    }),
  );
}

export async function finishCall(parent, call) {
  const spoke = call.turns.some((t) => t.role === "parent" && t.text);
  if (!spoke) {
    return { report: null, assessment: null, summary: `${parent.addressAs} did not answer this call.`, summaryAudio: null };
  }
  const [report] = await Promise.all([buildReport(parent, call), translateParentTurns(parent, call)]);
  const summary = report.summary || "";
  delete report.summary;
  const [assessment, summaryAudio] = await Promise.all([
    assess(parent, call, report),
    summary ? speak(summary, parent.familyLanguage || "en-IN", { pace: 1 }) : null,
  ]);
  return { report, assessment, summary, summaryAudio };
}

const PRESCRIPTION_SCHEMA = {
  type: "object",
  properties: {
    patient_name: { type: "string", description: "Name of the patient" },
    doctor_name: { type: "string", description: "Name of the doctor" },
    date: { type: "string", description: "Date of the prescription" },
    medicines: {
      type: "array",
      description: "Every medicine prescribed, one item per medicine",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "Medicine name as written, brand or generic" },
          strength: { type: "string", description: "Strength, such as 500 mg" },
          dose: { type: "string", description: "How many tablets, capsules or units each time" },
          timing: { type: "string", description: "When to take it, in plain words, such as morning and night after food" },
          duration: { type: "string", description: "For how long, such as 30 days" },
        },
      },
    },
    advice: { type: "string", description: "Instructions other than medicines, such as walking, diet, or checking sugar or BP" },
    follow_ups: {
      type: "array",
      description: "Appointments, lab tests and review dates the patient must attend, such as a doctor visit or sugar test",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "What the patient must do, such as Doctor visit or Fasting sugar test" },
          due_date: { type: "string", description: "Due date as YYYY-MM-DD when it can be known from the prescription" },
          when: { type: "string", description: "When it is due, in the words on the prescription, such as 28 Dec 2026 or after 30 days" },
        },
      },
    },
  },
};

const PRESCRIPTION_INSTRUCTIONS = `This is an Indian doctor's prescription, often handwritten. Doctors use shorthand: 1-0-1 means morning and night, 1-1-1 morning, afternoon and night, OD once a day, BD twice a day, TDS three times a day, HS at bedtime, AC before food, PC after food, SOS only when needed. Expand shorthand into plain words in "timing". Leave out tests and investigations from "medicines". Put doctor visits, sugar tests, lab tests and review dates in "follow_ups". Convert relative dates such as "after 30 days" into YYYY-MM-DD using the prescription date.`;

// Document AI reads the prescription; the family confirms the routine before any call.
export async function readPrescription(file) {
  const { result, annotations } = await extractDocument(file.buffer, file.mimetype, file.originalname || "prescription", {
    schema: PRESCRIPTION_SCHEMA,
    instructions: PRESCRIPTION_INSTRUCTIONS,
  });
  const medicines = (result.medicines ?? [])
    .filter((m) => m?.name)
    .map((m) => ({
      name: [m.name, m.strength].filter(Boolean).join(" "),
      dose: m.dose || "",
      timing: m.timing || "",
      duration: m.duration || "",
    }));
  const advice = result.advice || "";
  const prescriptionDate = result.date || "";
  return {
    medicines,
    advice,
    reminders: normalizeReminders(result.follow_ups, { advice, prescriptionDate }),
    patientName: result.patient_name || "",
    doctorName: result.doctor_name || "",
    prescriptionDate,
    suggestBp: /\bb\.?p\b|blood pressure|hypertension/i.test(advice),
    suggestSugar: /sugar|glucose|diabet|hba1c/i.test(advice),
    confidence: annotations,
  };
}

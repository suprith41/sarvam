// Checks every Sarvam product Roz uses, with the key in .env.
// Usage: npm run smoke [-- path/to/prescription.jpg]
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { chat, decide, MODELS, speak, transcribe, translate } from "../server/sarvam.js";
import { readPrescription } from "../server/roz.js";

const steps = [];
async function step(name, fn) {
  const started = Date.now();
  try {
    const out = await fn();
    console.log(`✓ ${name} (${Date.now() - started} ms)\n  ${out}`);
    steps.push(true);
  } catch (err) {
    console.log(`✗ ${name}\n  ${err.statusCode ?? ""} ${err.body ? JSON.stringify(err.body) : err.message}`);
    steps.push(false);
  }
}

let audio;
await step(`Bulbul (${MODELS.tts}) speaks Telugu`, async () => {
  audio = await speak("నమస్కారం అమ్మా, ఈరోజు నడకకు వెళ్లారా?", "te-IN");
  return `${Math.round((audio.length * 3) / 4 / 1024)} KB of WAV`;
});

await step(`Saaras (${MODELS.stt}) hears it back`, async () => {
  if (!audio) throw new Error("skipped: no audio from Bulbul");
  return transcribe(Buffer.from(audio, "base64"), "audio/wav", "te-IN");
});

await step(`Sarvam 105B (${MODELS.dialogue}) replies in Tamil`, () =>
  chat([
    { role: "system", content: "You are Roz, a warm caller. Reply in one short sentence in Tamil script." },
    { role: "user", content: "நான் இன்று காலை நடந்தேன்." },
  ]));

await step(`Sarvam Prism (${MODELS.decisions}) decides`, async () => {
  const a = await decide("Amma said she felt dizzy after lunch and skipped her BP tablet.", {
    needs_attention: { type: "noul", instructions: "Should the family call her back today?" },
  });
  return `needs_attention = ${a.needs_attention.noul.toFixed(3)}`;
});

await step(`Mayura (${MODELS.translate}) translates Hindi to English`, () =>
  translate("मैंने आज सुबह की दवाई ले ली है।", "hi-IN", "en-IN"));

const rxPath = process.argv[2];
if (rxPath) {
  await step("Document AI reads the prescription", async () => {
    const buffer = fs.readFileSync(rxPath);
    const ext = path.extname(rxPath).toLowerCase();
    const mimetype = ext === ".pdf" ? "application/pdf" : ext === ".png" ? "image/png" : "image/jpeg";
    const rx = await readPrescription({ buffer, mimetype, originalname: path.basename(rxPath) });
    return JSON.stringify({ medicines: rx.medicines, reminders: rx.reminders });
  });
} else {
  console.log("- Document AI skipped. Pass a prescription photo: npm run smoke -- rx.jpg");
}

const failed = steps.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);

# Roz · daily call to family

Roz calls older parents every day in their own language. It asks about their walk, their medicines and how they are feeling, then sends the family a short voice summary. The parent needs no app: they tap a link and talk.

Built for the **Sarvam Year-End Hackathon 2026**, track **Resolution 06: Call Family More**.

![Rough sketch of Roz](docs/sketch.png)

## How it works

1. **Photo of the prescription.** Sarvam Document AI reads the medicines, doses and timings, including doctors' shorthand such as `1-0-1` or `BD`.
2. **Confirm the routine.** The family checks the list and picks what Roz should ask about: a walk, each medicine, BP, sugar. Doctor visits and sugar tests on the prescription become reminders, and the family dashboard pops up when a date is close.
3. **Daily call in their language.** The parent opens the call link and answers. Roz speaks with Bulbul, listens with Saaras and talks with Sarvam 105B, one short question at a time.
4. **Family gets a voice summary.** Sarvam 105B writes the report, Sarvam Prism decides whether the family should call back today, Mayura translates the parent's answers, and Bulbul reads the summary aloud.

Roz never gives medical advice or changes a dose. If the parent mentions chest pain, a fall or trouble breathing, Roz tells them to call 108 if it is serious, ends the call, and flags it on the family dashboard.

## Sarvam products used

| Product | Where in the code | What it does in Roz |
| --- | --- | --- |
| Saaras v4 (speech to text) | `server/sarvam.js` → `transcribe` | Hears the parent's answers |
| Bulbul (text to speech) | `server/sarvam.js` → `speak` | Roz's voice on the call, and the family's voice summary |
| Sarvam 105B (Token Factory) | `server/roz.js` → `nextRozTurn`, `buildReport` | Runs the conversation and writes the report |
| Sarvam Prism (Decisions API) | `server/roz.js` → `assess` | Calibrated yes/no on "call them back today", wellbeing score, medicine adherence |
| Document AI (Extract) | `server/roz.js` → `readPrescription` | Turns a prescription photo into the routine, including follow-up dates |
| Mayura (translate) | `server/roz.js` → `translateParentTurns` | Shows the parent's words in the family's language |

## Languages

Roz speaks and understands Hindi, Kannada, Tamil, Telugu, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia and English. The call screen's buttons are in the parent's language too. The family can get the summary in any of the same languages.

## Run it locally

You need Node.js 20 or newer and a Sarvam API key from [indus.sarvam.ai](https://indus.sarvam.ai/key-management).

```bash
git clone https://github.com/suprith41/sarvam.git
cd sarvam
npm install
cp .env.example .env      # then paste your key after SARVAM_API_KEY=
npm run smoke             # checks every Sarvam product with your key
npm start                 # http://localhost:3000
```

Open `http://localhost:3000`, add a parent, and press **Call now**. The browser asks for the microphone. On `localhost` that works over plain HTTP; on any other address it needs HTTPS.

To test Document AI from the command line: `npm run smoke -- path/to/prescription.jpg`.

## Deploy

Roz is a single Node.js server with no build step. On Render, Railway or any Node host:

- Build command: `npm install`
- Start command: `npm start`
- Environment: `SARVAM_API_KEY`, and optionally `ROZ_ACCESS_CODE` to lock the family dashboard

On Vercel:

- Root Directory: the repository root, not `public`
- Framework Preset: Express
- Environment: `SARVAM_API_KEY`, and optionally `ROZ_ACCESS_CODE`
- Redeploy after saving those settings

The demo video is at `/video` on the Node server, and at `/video.html` on a static host. `vercel.json` rewrites `/video` to that page.

Data is stored in `data/db.json`. On Vercel the app uses `/tmp/roz-data`. On other hosts with temporary disks, attach a persistent disk and set `ROZ_DATA_DIR` to its path.

## Project layout

```
server/index.js      Express routes: parents, prescription upload, call turns
server/roz.js        Call script, after-call report, Prism decisions, prescription schema
server/reminders.js  Follow-up dates from the prescription, such as a doctor visit or sugar test
server/sarvam.js     Thin wrapper around the official sarvamai SDK
server/store.js      JSON file storage
public/              Family dashboard, setup page and the parent's call screen
scripts/smoke.js     One check per Sarvam product
```

## Privacy

Call links contain a random ID, so only people with the link can open a call. Set `ROZ_ACCESS_CODE` to require a code for the family dashboard. The API key stays on the server and is never sent to the browser.

## Roadmap

- Real phone calls through Sarvam Voice Agents, so a keypad phone works too
- Ring automatically at the daily call time
- Weekly trend of walks, medicines and readings

## License

MIT

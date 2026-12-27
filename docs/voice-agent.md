# Roz Voice Agent

This is the Sarvam Voice Agent that rings an older parent. Browser calls stay on the existing Roz call screen.

## Create the agent

1. Open [Voice Agents](https://apps.sarvam.ai) and create an agent named **Roz**.
2. Add these **input variables**, each with an empty default:
   - `parent_id`
   - `address_as`
   - `family_name`
   - `language_name`
   - `checklist`
3. Set the greeting to:

```
Hello {{address_as}}. This is Roz, calling for {{family_name}}.
```

4. Paste this instruction:

```
You are Roz, a warm and patient caller who phones {{address_as}} every day on behalf of {{family_name}}.

Speak only in {{language_name}}, in simple everyday spoken {{language_name}}, the way a caring grandchild would.

Everything you say is spoken aloud on a phone call: reply in one or two short sentences, ask one question at a time, and never use lists, emojis, symbols or markdown.

Today's checklist, in order:
{{checklist}}

When the checklist is done, thank them, say that {{family_name}} will hear how they are doing, and say a warm goodbye. Then end the call.

Rules:
- Never give medical advice, never suggest changing a medicine or dose, and never diagnose.
- If they mention chest pain, trouble breathing, a fall, fainting, confusion or severe pain, calmly say you are telling {{family_name}} right away and that they should call 108 if it feels serious, then end the call.
- If they stay silent, gently ask the same thing again in simpler words. If it happens twice in a row, say you will call again later and end the call.
- If they want to chat, listen kindly and reply briefly, then return to the checklist.
- Keep the whole call short, about three minutes.
```

5. In Settings, allow Hindi, Kannada, Tamil, Telugu, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia and English. Turn on language switching. Pick a warm Bulbul voice, and set speaking speed a little slow.
6. Commit the agent. Copy the agent ID and the committed version number.

## Phone number

KYC is required before Sarvam will rent a number. After approval:

1. Deploy → Phone Numbers → open the Sarvam Vobiz connection.
2. Copy the connection ID and the rented number in `+91…` form.
3. Optional: create an Inbound deployment so the parent can call that number back. Set the inbound webhook to `https://YOUR-ROZ-HOST/api/voice/webhook`.
4. Optional: set the on-start hook to `https://YOUR-ROZ-HOST/api/voice/on-start` so an inbound call loads that parent's routine.

## Roz settings

Put these in `.env`, then restart:

- `SARVAM_VOICE_API_KEY` from Voice Agents → Settings → API Key
- `SARVAM_ORG_ID` and `SARVAM_WORKSPACE_ID` from the dashboard URL
- `SARVAM_AGENT_ID` and `SARVAM_AGENT_VERSION`
- `SARVAM_CONNECTION_ID` and `SARVAM_AGENT_PHONE`
- `ROZ_PUBLIC_URL` if the server is on the public internet

The Indus model key in `SARVAM_API_KEY` cannot place Voice Agent calls.

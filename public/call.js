const UI = {
  "hi-IN": { calling: "Roz कॉल कर रही है", answer: "उठाएँ", speak: "अब बोलिए", done: "बोल लिया", end: "कॉल खत्म करें", bye: "धन्यवाद! कल फिर बात करेंगे।" },
  "kn-IN": { calling: "Roz ಕರೆ ಮಾಡುತ್ತಿದ್ದಾರೆ", answer: "ಉತ್ತರಿಸಿ", speak: "ಈಗ ಮಾತನಾಡಿ", done: "ಮಾತು ಮುಗಿಯಿತು", end: "ಕರೆ ಮುಗಿಸಿ", bye: "ಧನ್ಯವಾದಗಳು! ನಾಳೆ ಮತ್ತೆ ಮಾತನಾಡೋಣ." },
  "ta-IN": { calling: "Roz அழைக்கிறார்", answer: "பதில் அளி", speak: "இப்போது பேசுங்கள்", done: "பேசி முடித்தேன்", end: "அழைப்பை முடி", bye: "நன்றி! நாளை மீண்டும் பேசுவோம்." },
  "te-IN": { calling: "Roz కాల్ చేస్తోంది", answer: "జవాబు ఇవ్వండి", speak: "ఇప్పుడు మాట్లాడండి", done: "మాట్లాడటం అయింది", end: "కాల్ ముగించండి", bye: "ధన్యవాదాలు! రేపు మళ్ళీ మాట్లాడుదాం." },
  "ml-IN": { calling: "Roz വിളിക്കുന്നു", answer: "എടുക്കുക", speak: "ഇപ്പോൾ സംസാരിക്കൂ", done: "പറഞ്ഞു കഴിഞ്ഞു", end: "കോൾ അവസാനിപ്പിക്കുക", bye: "നന്ദി! നാളെ വീണ്ടും സംസാരിക്കാം." },
  "mr-IN": { calling: "Roz कॉल करत आहे", answer: "उचला", speak: "आता बोला", done: "बोलून झालं", end: "कॉल संपवा", bye: "धन्यवाद! उद्या पुन्हा बोलूया." },
  "bn-IN": { calling: "Roz ফোন করছে", answer: "ধরুন", speak: "এখন বলুন", done: "বলা শেষ", end: "কল শেষ করুন", bye: "ধন্যবাদ! কাল আবার কথা হবে।" },
  "gu-IN": { calling: "Roz કૉલ કરી રહી છે", answer: "ઉપાડો", speak: "હવે બોલો", done: "બોલી લીધું", end: "કૉલ પૂરો કરો", bye: "આભાર! કાલે ફરી વાત કરીશું." },
  "pa-IN": { calling: "Roz ਕਾਲ ਕਰ ਰਹੀ ਹੈ", answer: "ਚੁੱਕੋ", speak: "ਹੁਣ ਬੋਲੋ", done: "ਬੋਲ ਲਿਆ", end: "ਕਾਲ ਖਤਮ ਕਰੋ", bye: "ਧੰਨਵਾਦ! ਕੱਲ੍ਹ ਫਿਰ ਗੱਲ ਕਰਾਂਗੇ।" },
  "od-IN": { calling: "Roz କଲ୍ କରୁଛି", answer: "ଉଠାନ୍ତୁ", speak: "ଏବେ କୁହନ୍ତୁ", done: "କହିସାରିଲି", end: "କଲ୍ ଶେଷ କରନ୍ତୁ", bye: "ଧନ୍ୟବାଦ! କାଲି ପୁଣି କଥା ହେବା।" },
  "en-IN": { calling: "Roz is calling", answer: "Answer", speak: "Speak now", done: "I'm done", end: "End call", bye: "Thank you! Talk tomorrow." },
};

const $ = (id) => document.getElementById(id);
const parentId = location.pathname.split("/").pop();

// Turn-taking: Roz stops listening after this much quiet following speech.
const END_OF_SPEECH_MS = 1500;
const NO_SPEECH_MS = 12000;
const MAX_TURN_MS = 25000; // Saaras REST takes clips of up to 30 seconds.

let t = UI["en-IN"];
let callId = null;
let stream, audioCtx, analyser;
let stopListening = null;
let ended = false;
const player = new Audio();

function setStatus(text) {
  $("status").textContent = text;
}

function showWave(mode) {
  $("wave").classList.toggle("hidden", !mode);
  $("wave").classList.toggle("speaking", mode === "speaking");
  if (mode !== "listening") $("wave").querySelectorAll("i").forEach((i) => (i.style.height = ""));
}

async function post(path, form) {
  const res = await fetch(path, { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

function play(base64) {
  return new Promise((resolve) => {
    player.onended = resolve;
    player.onerror = resolve;
    player.src = `data:audio/wav;base64,${base64}`;
    player.play().catch(resolve);
  });
}

async function rozSays(turn) {
  $("caption").textContent = turn.text;
  setStatus("");
  showWave("speaking");
  await play(turn.audio);
  showWave(null);
}

function pickMimeType() {
  for (const type of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (window.MediaRecorder?.isTypeSupported(type)) return type;
  }
  return "";
}

// Records one answer. Resolves with the audio, or null if they said nothing.
function listen() {
  const mimeType = pickMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start(250);

  const samples = new Float32Array(analyser.fftSize);
  const bars = [...$("wave").querySelectorAll("i")];
  const started = performance.now();
  let noiseFloor = 0;
  let calibrationFrames = 0;
  let heardVoice = false;
  let lastVoice = 0;

  setStatus(`🎤 ${t.speak}`);
  showWave("listening");
  $("done").classList.remove("hidden");

  return new Promise((resolve) => {
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += s * s;
      const rms = Math.sqrt(sum / samples.length);
      const elapsed = performance.now() - started;
      bars.forEach((b, i) => (b.style.height = `${Math.min(46, 10 + rms * 900 * (0.6 + 0.2 * ((i * 7) % 3)))}px`));

      if (elapsed < 300) {
        noiseFloor = (noiseFloor * calibrationFrames + rms) / ++calibrationFrames;
        return;
      }
      const threshold = Math.max(0.015, Math.min(noiseFloor, 0.05) * 2.5);
      if (rms > threshold) {
        heardVoice = true;
        lastVoice = elapsed;
      }
      if ((heardVoice && elapsed - lastVoice > END_OF_SPEECH_MS) || (!heardVoice && elapsed > NO_SPEECH_MS) || elapsed > MAX_TURN_MS) {
        finish();
      }
    }, 50);

    function finish() {
      clearInterval(timer);
      stopListening = null;
      $("done").classList.add("hidden");
      showWave(null);
      recorder.onstop = () => resolve(heardVoice ? new Blob(chunks, { type: recorder.mimeType }) : null);
      recorder.stop();
    }
    stopListening = () => {
      heardVoice = heardVoice || chunks.length > 0;
      finish();
    };
  });
}

async function conversation(first) {
  let turn = first;
  while (!ended) {
    await rozSays(turn);
    if (turn.done || ended) break;
    const answer = await listen();
    if (ended) return;
    setStatus("…");
    const form = new FormData();
    if (answer) form.append("audio", answer, "answer");
    turn = await post(`/api/calls/${callId}/turn`, form);
  }
  await endCall();
}

async function endCall() {
  if (ended) return;
  ended = true;
  stopListening?.();
  player.pause();
  showWave(null);
  $("end").classList.add("hidden");
  $("done").classList.add("hidden");
  $("ring").classList.remove("hidden", "answer");
  $("ring").textContent = "♥";
  $("ring").disabled = true;
  $("caption").textContent = t.bye;
  setStatus("");
  stream?.getTracks().forEach((track) => track.stop());
  if (callId) await post(`/api/calls/${callId}/end`).catch(() => {});
}

async function answer() {
  // Unlock audio playback inside the tap, before any network wait.
  player.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
  player.play().catch(() => {});
  $("ring").classList.add("hidden");

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    $("ring").classList.remove("hidden");
    $("caption").textContent = "Please allow the microphone so Roz can hear you, then tap again.";
    return;
  }
  audioCtx = new AudioContext();
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  audioCtx.createMediaStreamSource(stream).connect(analyser);

  $("end").classList.remove("hidden");
  setStatus("…");
  try {
    const first = await post(`/api/call/${parentId}/start`);
    callId = first.callId;
    await conversation(first);
  } catch (err) {
    if (ended) return;
    await endCall();
    $("caption").textContent = err.message;
  }
}

async function init() {
  const res = await fetch(`/api/call/${parentId}`);
  const info = await res.json();
  if (!res.ok) {
    $("caption").textContent = info.error;
    $("ring").classList.add("hidden");
    return;
  }
  t = UI[info.language] ?? UI["en-IN"];
  document.documentElement.lang = info.language.split("-")[0];
  setStatus(`${t.calling} · ${info.addressAs}`);
  $("ring").textContent = t.answer;
  $("done").textContent = t.done;
  $("end").textContent = t.end;
}

$("ring").addEventListener("click", answer);
$("done").addEventListener("click", () => stopListening?.());
$("end").addEventListener("click", endCall);
window.addEventListener("pagehide", () => {
  if (callId && !ended) navigator.sendBeacon(`/api/calls/${callId}/end`);
});

init();

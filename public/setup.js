import { api, esc, languages } from "/common.js";

const $ = (id) => document.getElementById(id);
const editId = new URLSearchParams(location.search).get("edit");

function medRow(med = {}) {
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td><input class="m-name" value="${esc(med.name)}" placeholder="Metformin 500 mg"></td>
    <td><input class="m-dose" value="${esc(med.dose)}" placeholder="1 tablet"></td>
    <td><input class="m-timing" value="${esc(med.timing)}" placeholder="Morning and night, after food"></td>
    <td><button type="button" class="x" title="Remove">×</button></td>`;
  tr.querySelector(".x").addEventListener("click", () => tr.remove());
  $("meds").append(tr);
}

function readMeds() {
  return [...$("meds").querySelectorAll("tr")]
    .map((tr) => ({
      name: tr.querySelector(".m-name").value.trim(),
      dose: tr.querySelector(".m-dose").value.trim(),
      timing: tr.querySelector(".m-timing").value.trim(),
    }))
    .filter((m) => m.name);
}

function fillLanguages(langs) {
  const options = langs.map((l) => `<option value="${l.code}">${esc(l.name)}${l.native !== l.name ? ` · ${esc(l.native)}` : ""}</option>`).join("");
  $("language").innerHTML = options;
  $("familyLanguage").innerHTML = options;
  $("language").value = "te-IN";
  $("familyLanguage").value = "en-IN";
}

function showNotice(message) {
  $("notice").textContent = message;
  $("notice").classList.remove("hidden");
}

async function init() {
  medRow();
  fillLanguages(await languages());

  try {
    const health = await api("/api/health");
    if (!health.sarvamConfigured) {
      showNotice("Sarvam API key missing. Add SARVAM_API_KEY to .env and restart the server. Prescription reading needs it.");
    }
  } catch (err) {
    showNotice(err.message);
  }

  if (!editId) return;
  const p = await api(`/api/parents/${editId}`);
  $("heading").textContent = `edit ${p.addressAs}'s routine`;
  $("name").value = p.name;
  $("addressAs").value = p.addressAs;
  $("language").value = p.language;
  $("familyLanguage").value = p.familyLanguage;
  $("callTime").value = p.callTime;
  $("familyName").value = p.familyName;
  $("walk").checked = p.routine.walk;
  $("checkBp").checked = p.routine.checkBp;
  $("checkSugar").checked = p.routine.checkSugar;
  $("advice").value = p.routine.advice;
  $("meds").innerHTML = "";
  p.routine.medicines.forEach(medRow);
  if (!p.routine.medicines.length) medRow();
  $("remove").classList.remove("hidden");
}

$("addMed").addEventListener("click", () => medRow());

$("read").addEventListener("click", async () => {
  const file = $("file").files[0];
  if (!file) {
    $("readStatus").textContent = "Choose a photo first.";
    return;
  }
  const form = new FormData();
  form.append("file", file);
  $("read").disabled = true;
  $("readStatus").textContent = "Reading… this takes up to a minute.";
  try {
    const rx = await api("/api/prescriptions/read", { method: "POST", form });
    if (!rx.medicines.length) {
      $("readStatus").textContent = "No medicines found. Add them by hand below.";
      return;
    }
    $("meds").innerHTML = "";
    rx.medicines.forEach(medRow);
    if (rx.advice) $("advice").value = rx.advice;
    if (rx.suggestBp) $("checkBp").checked = true;
    if (rx.suggestSugar) $("checkSugar").checked = true;
    if (rx.patientName && !$("name").value) $("name").value = rx.patientName;
    $("readStatus").textContent = `Found ${rx.medicines.length} medicine${rx.medicines.length === 1 ? "" : "s"}. Please check them.`;
  } catch (err) {
    $("readStatus").textContent = err.message;
  } finally {
    $("read").disabled = false;
  }
});

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = {
    name: $("name").value,
    addressAs: $("addressAs").value,
    language: $("language").value,
    familyLanguage: $("familyLanguage").value,
    callTime: $("callTime").value,
    familyName: $("familyName").value,
    routine: {
      walk: $("walk").checked,
      checkBp: $("checkBp").checked,
      checkSugar: $("checkSugar").checked,
      advice: $("advice").value,
      medicines: readMeds(),
    },
  };
  try {
    const saved = editId
      ? await api(`/api/parents/${editId}`, { method: "PUT", body })
      : await api("/api/parents", { method: "POST", body });
    location.href = `/family?p=${saved.id}`;
  } catch (err) {
    $("error").textContent = err.message;
    $("error").classList.remove("hidden");
  }
});

$("remove").addEventListener("click", async () => {
  if (!confirm("Remove this parent and all their calls?")) return;
  await api(`/api/parents/${editId}`, { method: "DELETE" });
  location.href = "/family";
});

init().catch((err) => {
  showNotice(err.message);
  if (!$("meds").children.length) medRow();
});

// The 11 languages that Saaras, Bulbul, Sarvam 105B and Mayura all support.
// Odia is `od-IN` on every endpoint Roz calls (REST speech to text, text to speech, translate).
export const LANGUAGES = [
  { code: "hi-IN", name: "Hindi", native: "हिन्दी" },
  { code: "kn-IN", name: "Kannada", native: "ಕನ್ನಡ" },
  { code: "ta-IN", name: "Tamil", native: "தமிழ்" },
  { code: "te-IN", name: "Telugu", native: "తెలుగు" },
  { code: "ml-IN", name: "Malayalam", native: "മലയാളം" },
  { code: "mr-IN", name: "Marathi", native: "मराठी" },
  { code: "bn-IN", name: "Bengali", native: "বাংলা" },
  { code: "gu-IN", name: "Gujarati", native: "ગુજરાતી" },
  { code: "pa-IN", name: "Punjabi", native: "ਪੰਜਾਬੀ" },
  { code: "od-IN", name: "Odia", native: "ଓଡ଼ିଆ" },
  { code: "en-IN", name: "English", native: "English" },
];

const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]));

export function isLanguage(code) {
  return BY_CODE.has(code);
}

export function languageName(code) {
  return BY_CODE.get(code)?.name ?? code;
}

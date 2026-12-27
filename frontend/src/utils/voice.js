/**
 * Browser-native Web Speech API helpers (SpeechRecognition + SpeechSynthesis).
 * Zero external API keys required or exposed in frontend code.
 */

export function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported() {
  return Boolean(getSpeechRecognitionConstructor());
}

export function isSpeechSynthesisSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

/**
 * Convert markdown-formatted assistant responses into crisp, natural spoken text.
 */
export function cleanTextForSpeech(raw, langCode = 'en-IN') {
  if (!raw) return '';
  let text = String(raw);
  const isEnglish = String(langCode || 'en').toLowerCase().startsWith('en');

  // Drop italic trailing fallback notes like _(Note: ...)_
  text = text.replace(/_\([^)]*\)_/g, ' ');
  // Convert ₹ amounts to natural speech
  text = text.replace(/₹\s?([\d,]+)/g, (_, num) =>
    isEnglish ? `rupees ${num.replace(/,/g, '')}` : `${num.replace(/,/g, '')} rupees`
  );
  // Convert multipliers like 2× -> 2 times (English) or just keep number cleanly
  text = text.replace(/(\d+)\s*×/g, (_, n) => (isEnglish ? `${n} times` : `${n} `));
  // Strip inline markdown formatting
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/\*([^*]+)\*/g, '$1');
  text = text.replace(/`([^`]+)`/g, '$1');
  // Turn bullet markers into natural pauses
  text = text.replace(/^\s*[-•]\s+/gm, '. ');
  // Strip emojis & decorative symbols
  text = text.replace(/[✅⚠️🛡️🛒📦📋⭐✓✕•→🎤🛵]/g, ' ');
  // Soften verbose parenthetical IDs like (D0001) or (R001) for smoother voice output
  text = text.replace(/\(\s*[DR]\d{3,4}(?:,\s*[^)]*)?\s*\)/g, (m) => {
    const ratingMatch = m.match(/(\d\.\d)/);
    return ratingMatch ? (isEnglish ? `rated ${ratingMatch[1]}` : ratingMatch[1]) : '';
  });
  // Normalize whitespace & punctuation
  text = text.replace(/\n+/g, '. ');
  text = text.replace(/\s*\.\s*\./g, '.');
  text = text.replace(/\s{2,}/g, ' ').trim();
  return text;
}

/**
 * Split long spoken responses into sentence-sized chunks so Chrome never drops long utterances.
 */
export function splitSpeechChunks(text, maxLen = 175) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const sentences = clean.split(/(?<=[.!?।])\s+/);
  const chunks = [];
  let buf = '';

  for (const s of sentences) {
    const part = s.trim();
    if (!part) continue;
    if (!buf) {
      buf = part;
    } else if (buf.length + 1 + part.length <= maxLen) {
      buf = `${buf} ${part}`;
    } else {
      chunks.push(buf);
      buf = part;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

const PREFERRED_VOICE_PATTERNS = [
  /en-IN/i,
  /indian/i,
  /rishi|veena|lekha|neerja|prabhat|aditi/i,
  /google.*english/i,
  /natural|neural/i,
  /samantha|daniel|karen|serena/i,
];

/**
 * Check whether the browser exposes a TTS voice matching the selected language prefix.
 */
export function hasMatchingTtsVoice(voices, preferredLang = 'en-IN') {
  if (!Array.isArray(voices) || voices.length === 0) return true; // Voices may still load asynchronously
  const prefix = String(preferredLang || 'en').split('-')[0].toLowerCase();
  return voices.some((v) => (v.lang || '').toLowerCase().startsWith(prefix));
}

/**
 * Select the most natural available voice, matching the requested language first.
 */
export function pickPreferredVoice(voices, preferredLang = 'en-IN') {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const exactLang = voices.filter((v) => v.lang && v.lang.toLowerCase() === preferredLang.toLowerCase());
  if (exactLang.length) {
    const natural = exactLang.find((v) =>
      /google|natural|enhanced|neural|rishi|veena|neerja|prabhat|valluvar|pallavi|swara|sapna|shruti/i.test(v.name)
    );
    return natural || exactLang[0];
  }

  const langPrefix = preferredLang.split('-')[0].toLowerCase();
  if (['ta', 'hi', 'kn', 'te'].includes(langPrefix)) {
    const regionalHit = voices.find((v) => (v.lang || '').toLowerCase().startsWith(langPrefix));
    if (regionalHit) return regionalHit;
  }

  for (const pat of PREFERRED_VOICE_PATTERNS) {
    const hit = voices.find((v) => pat.test(v.lang) || pat.test(v.name));
    if (hit) return hit;
  }

  const anyEn = voices.find((v) => (v.lang || '').toLowerCase().startsWith('en'));
  return anyEn || voices[0];
}

export function formatSpeechError(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access was blocked. Allow microphone permission in your browser settings, or continue typing.';
    case 'no-speech':
      return 'No speech detected. Try speaking closer to the microphone and tap the mic button again.';
    case 'audio-capture':
      return 'No microphone was found on this device. Connect a mic or switch to text chat.';
    case 'network':
      return 'Speech recognition network error. Check your connection or continue with text chat.';
    case 'aborted':
      return '';
    default:
      return 'Voice input stopped unexpectedly. You can try again or type your message.';
  }
}

export const VOICE_LANGUAGES = [
  { value: 'en-IN', label: '🇬🇧 English (India)' },
  { value: 'ta-IN', label: 'தமிழ் (Tamil)' },
  { value: 'hi-IN', label: 'हिन्दी (Hindi)' },
  { value: 'kn-IN', label: 'ಕನ್ನಡ (Kannada)' },
  { value: 'te-IN', label: 'తెలుగు (Telugu)' },
];

export const VOICE_RATES = [
  { value: 0.9, label: '0.9×' },
  { value: 1.0, label: '1.0×' },
  { value: 1.15, label: '1.15×' },
  { value: 1.3, label: '1.3×' },
];

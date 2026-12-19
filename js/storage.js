// Local-first persistence layer using localStorage.
// Keeps active PGN, current ply, FEN evaluation cache, personal notes,
// saved AI coach explanations, API keys, and preferences cleanly isolated.

const KEYS = {
  pgn: 'slate_chess_pgn',
  ply: 'slate_chess_ply',
  flipped: 'slate_chess_flipped',
  showArrows: 'slate_chess_show_arrows',
  soundEnabled: 'cheai_sound_enabled',
  evalCache: 'cheai_eval_cache_v2',
  notes: 'slate_chess_notes_v1',
  coachNotes: 'slate_chess_coach_v1',
  settings: 'slate_chess_settings_v1',
};

const MAX_CACHE_ENTRIES = 350;

export const DEFAULT_SYSTEM_PROMPT = `You are a concise, blunt chess coach. Explain why the played move is good or bad using ONLY the provided Stockfish data and opening context. Do NOT invent moves, threats, or lines not supported by the continuation.

Respond in this exact 3-part format:
- What went wrong: (1 sentence)
- Threat / punishment: (exact SAN line from Stockfish)
- Better plan: (1–2 sentences)`;

export const DEFAULT_SETTINGS = {
  provider: 'gemini',
  geminiKey: '',
  geminiModel: 'gemini-2.5-flash',
  groqKey: '',
  groqModel: 'llama-3.3-70b-versatile',
  depth: 12,
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Handle storage quota gracefully
  }
}

export function loadPgn() {
  return localStorage.getItem(KEYS.pgn) || '';
}

export function savePgn(pgn) {
  try {
    localStorage.setItem(KEYS.pgn, pgn);
  } catch {
    // ignore quota errors
  }
}

export function loadPly() {
  const raw = localStorage.getItem(KEYS.ply);
  const num = Number.parseInt(raw || '0', 10);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export function savePly(ply) {
  try {
    localStorage.setItem(KEYS.ply, String(ply));
  } catch {
    // ignore
  }
}

export function loadFlipped() {
  return localStorage.getItem(KEYS.flipped) === '1';
}

export function saveFlipped(flipped) {
  try {
    localStorage.setItem(KEYS.flipped, flipped ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadShowArrows() {
  const raw = localStorage.getItem(KEYS.showArrows);
  return raw === null ? true : raw === '1';
}

export function saveShowArrows(show) {
  try {
    localStorage.setItem(KEYS.showArrows, show ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadSoundEnabled() {
  const raw = localStorage.getItem(KEYS.soundEnabled);
  return raw === null ? true : raw === '1';
}

export function saveSoundEnabled(enabled) {
  try {
    localStorage.setItem(KEYS.soundEnabled, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadEvalCache() {
  const data = readJson(KEYS.evalCache, {});
  return data && typeof data === 'object' ? data : {};
}

export function saveEvalCache(cacheObj) {
  const entries = Object.entries(cacheObj);
  if (entries.length > MAX_CACHE_ENTRIES) {
    entries.sort((a, b) => (a[1]?.ts || 0) - (b[1]?.ts || 0));
    const trimmed = Object.fromEntries(entries.slice(entries.length - MAX_CACHE_ENTRIES));
    writeJson(KEYS.evalCache, trimmed);
    return trimmed;
  }
  writeJson(KEYS.evalCache, cacheObj);
  return cacheObj;
}

export function loadNotes() {
  const data = readJson(KEYS.notes, {});
  return data && typeof data === 'object' ? data : {};
}

export function saveNotes(notes) {
  writeJson(KEYS.notes, notes);
}

export function loadCoachNotes() {
  const data = readJson(KEYS.coachNotes, {});
  return data && typeof data === 'object' ? data : {};
}

export function saveCoachNotes(coachNotes) {
  writeJson(KEYS.coachNotes, coachNotes);
}

export function loadSettings() {
  const saved = readJson(KEYS.settings, {});
  return {
    ...DEFAULT_SETTINGS,
    ...(saved && typeof saved === 'object' ? saved : {}),
  };
}

export function saveSettings(settings) {
  writeJson(KEYS.settings, settings);
}

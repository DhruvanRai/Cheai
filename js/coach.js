// BYO-Key AI Coach (Gemini & Groq direct REST calls) + Annotated PGN Exporter.

import { Chess } from 'chess.js';
import { formatEval, getWhiteWinChance } from './engine.js';

function formatContinuationString(line) {
  if (!line || !Array.isArray(line.continuationSan) || line.continuationSan.length === 0) {
    return 'N/A';
  }
  return line.continuationSan
    .slice(0, 8)
    .map((m, idx) => {
      if (m.turn === 'w') return `${m.moveNumber}. ${m.san}`;
      if (idx === 0) return `${m.moveNumber}... ${m.san}`;
      return m.san;
    })
    .join(' ');
}

/**
 * Builds the grounded user prompt sent to the LLM coach.
 */
export function buildCoachPayload({
  openingName,
  playedSan,
  moveNumber,
  movedBy,
  evalBefore,
  evalAfter,
  bestLine,
  secondLine,
  classification,
}) {
  const side = movedBy === 'w' ? 'White' : 'Black';
  const beforeStr = evalBefore ? formatEval(evalBefore) : 'unknown';
  const afterStr = evalAfter ? formatEval(evalAfter) : 'unknown';

  const wcBeforeWhite = evalBefore ? getWhiteWinChance(evalBefore) : null;
  const wcAfterWhite = evalAfter ? getWhiteWinChance(evalAfter) : null;
  let wcDeltaStr = 'unknown';
  if (wcBeforeWhite !== null && wcAfterWhite !== null) {
    const beforeSide = movedBy === 'w' ? wcBeforeWhite : 100 - wcBeforeWhite;
    const afterSide = movedBy === 'w' ? wcAfterWhite : 100 - wcAfterWhite;
    const delta = afterSide - beforeSide;
    wcDeltaStr = `${beforeSide.toFixed(1)}% -> ${afterSide.toFixed(1)}% (${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%)`;
  }

  const mateInfo =
    evalAfter && evalAfter.mate !== null && evalAfter.mate !== undefined
      ? `Forced mate: ${formatEval(evalAfter)}`
      : bestLine && bestLine.mate !== null && bestLine.mate !== undefined
        ? `Best move leads to forced mate: ${formatEval(bestLine)}`
        : 'None';

  const tag = classification ? ` (${classification.toUpperCase()})` : '';
  const moveLabel = playedSan
    ? `${moveNumber}${movedBy === 'w' ? '.' : '...'} ${playedSan}${tag}`
    : 'Current position (no specific move)';

  return [
    `Opening context: ${openingName}`,
    `Side to analyze: ${side}`,
    `Move played: ${moveLabel}`,
    `Stockfish best move before: ${bestLine ? `${bestLine.san} (${formatEval(bestLine)})` : 'N/A'}`,
    `Second best option: ${secondLine ? `${secondLine.san} (${formatEval(secondLine)})` : 'N/A'}`,
    `Evaluation swing: ${beforeStr} -> ${afterStr}`,
    `Win chance (${side}): ${wcDeltaStr}`,
    `Mate info: ${mateInfo}`,
    `Best line SAN continuation: ${formatContinuationString(bestLine)}`,
    `Refutation / continuation after played move: ${formatContinuationString(evalAfter?.lines?.[0])}`,
  ].join('\n');
}

/**
 * Calls the selected BYO-key AI provider directly from the browser.
 * @returns {Promise<string>}
 */
export async function requestCoachExplanation({ settings, userPayload }) {
  const systemPrompt = (settings.systemPrompt || '').trim();
  const provider = settings.provider === 'groq' ? 'groq' : 'gemini';

  if (provider === 'gemini') {
    const apiKey = (settings.geminiKey || '').trim();
    const model = (settings.geminiModel || 'gemini-2.5-flash').trim();
    if (!apiKey) {
      throw new Error('Missing Gemini API key. Add it in the API Keys tab.');
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPayload }] }],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 320,
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const msg = errBody?.error?.message || `Gemini API returned HTTP ${res.status}`;
      throw new Error(msg);
    }

    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => p.text || '').join('').trim();
    if (!text) {
      throw new Error('Gemini returned an empty response. Try again.');
    }
    return text;
  }

  // Groq OpenAI-compatible chat completions endpoint
  const apiKey = (settings.groqKey || '').trim();
  const model = (settings.groqModel || 'llama-3.3-70b-versatile').trim();
  if (!apiKey) {
    throw new Error('Missing Groq API key. Add it in the API Keys tab.');
  }

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.25,
      max_tokens: 320,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPayload },
      ],
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg = errBody?.error?.message || `Groq API returned HTTP ${res.status}`;
    throw new Error(msg);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content?.trim() || '';
  if (!text) {
    throw new Error('Groq returned an empty response. Try again.');
  }
  return text;
}

function sanitizeComment(text) {
  return String(text || '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Generates an annotated PGN string embedding cached evaluations,
 * saved AI coach notes, and personal study notes as standard {comments}.
 */
export function exportAnnotatedPgn({
  headers,
  history, // array of { san, fen, turn, moveNumber, evalRecord }
  getCoachNoteForPly,
  getUserNoteForPly,
  getClassificationForPly,
}) {
  const lines = [];
  const defaultHeaders = {
    Event: 'Cheai Analysis',
    Date: new Date().toISOString().slice(0, 10).replace(/-/g, '.'),
    White: 'White',
    Black: 'Black',
    Result: '*',
    ...headers,
  };

  for (const [k, v] of Object.entries(defaultHeaders)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      lines.push(`[${k} "${String(v).replace(/"/g, "'")}"]`);
    }
  }
  lines.push('');

  const tokens = [];
  // Include starting position note if present
  const startNote = getUserNoteForPly(0);
  if (startNote) {
    tokens.push(`{Note: ${sanitizeComment(startNote)}}`);
  }

  for (let i = 0; i < history.length; i += 1) {
    const entry = history[i];
    const ply = i + 1;
    if (entry.turn === 'w') {
      tokens.push(`${entry.moveNumber}.`);
    } else if (i === 0) {
      tokens.push(`${entry.moveNumber}...`);
    }

    const cls = getClassificationForPly(ply);
    const nag =
      cls === 'blunder' ? ' ??' : cls === 'mistake' ? ' ?' : cls === 'inaccuracy' ? ' ?!' : '';
    tokens.push(`${entry.san}${nag}`);

    const commentParts = [];
    if (entry.evalRecord && !entry.evalRecord.gameOver) {
      commentParts.push(`[eval ${formatEval(entry.evalRecord)}]`);
    }
    const coachNote = getCoachNoteForPly(ply);
    if (coachNote) {
      commentParts.push(`Coach: ${sanitizeComment(coachNote)}`);
    }
    const userNote = getUserNoteForPly(ply);
    if (userNote) {
      commentParts.push(`Note: ${sanitizeComment(userNote)}`);
    }
    if (commentParts.length > 0) {
      tokens.push(`{${commentParts.join(' | ')}}`);
    }
  }

  const result = defaultHeaders.Result || '*';
  if (tokens.length > 0 || result) {
    tokens.push(result);
  }

  // Soft-wrap movetext nicely around 80 chars
  let movetext = '';
  let lineLen = 0;
  for (const tok of tokens) {
    if (lineLen > 0 && lineLen + tok.length + 1 > 84) {
      movetext += `\n${tok}`;
      lineLen = tok.length;
    } else {
      movetext += (lineLen > 0 ? ' ' : '') + tok;
      lineLen += tok.length + (lineLen > 0 ? 1 : 0);
    }
  }
  lines.push(movetext);
  return lines.join('\n');
}

/**
 * Safely parses PGN or FEN string using chess.js and extracts structured headers & plies.
 */
export function parsePgnToGame(pgnText) {
  const trimmed = (pgnText || '').trim();
  if (!trimmed) {
    throw new Error('Paste a valid PGN or FEN before loading.');
  }

  // Detect standalone FEN position (piece placement with 7 slashes and 4-6 space-separated fields)
  if (!trimmed.includes('[') && /^([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+\s+[wb]\s+/.test(trimmed)) {
    const fenChess = new Chess();
    fenChess.load(trimmed);
    const canonicalFen = fenChess.fen();
    return {
      rawPgn: `[SetUp "1"]\n[FEN "${canonicalFen}"]\n\n*`,
      headers: { SetUp: '1', FEN: canonicalFen },
      fens: [canonicalFen],
      moves: [],
    };
  }

  const loader = new Chess();
  loader.loadPgn(trimmed, { strict: false });

  const verboseMoves = loader.history({ verbose: true });
  const headers = loader.getHeaders();

  const replay = new Chess();
  const startHeaderFen = headers.FEN;
  if (startHeaderFen) {
    replay.load(startHeaderFen);
  }

  const fens = [replay.fen()];
  const moves = [];
  for (const m of verboseMoves) {
    const turn = replay.turn();
    const moveNumber = replay.moveNumber();
    const played = replay.move(m);
    if (!played) break;
    const fenAfter = replay.fen();
    fens.push(fenAfter);
    moves.push({
      san: played.san,
      uci: `${played.from}${played.to}${played.promotion || ''}`,
      from: played.from,
      to: played.to,
      turn,
      moveNumber,
      fen: fenAfter,
    });
  }

  return {
    rawPgn: trimmed,
    headers,
    fens,
    moves,
  };
}

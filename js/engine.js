// Engine client module for Cheai.
// Queries /api/engine (Lichess Cloud Eval MultiPV -> chess-api.com fallback)
// and falls back to a fast 2-ply tactical alpha-beta search when offline or uncached.

import { Chess } from 'chess.js';

const REST_URL = '/api/engine';

// Centipawn piece values & simplified piece-square tables (White perspective, row 0 = rank 8)
const PIECE_CP = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

const PST_PAWN = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [5, 5, 10, 27, 27, 10, 5, 5],
  [0, 0, 0, 24, 24, 0, 0, 0],
  [5, -5, -10, 0, 0, -10, -5, 5],
  [5, 10, 10, -22, -22, 10, 10, 5],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const PST_KNIGHT = [
  [-50, -40, -30, -30, -30, -30, -40, -50],
  [-40, -20, 0, 0, 0, 0, -20, -40],
  [-30, 0, 12, 16, 16, 12, 0, -30],
  [-30, 5, 16, 20, 20, 16, 5, -30],
  [-30, 0, 16, 20, 20, 16, 0, -30],
  [-30, 5, 12, 16, 16, 12, 5, -30],
  [-40, -20, 0, 5, 5, 0, -20, -40],
  [-50, -40, -30, -30, -30, -30, -40, -50],
];

const PST_BISHOP = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 8, 12, 12, 8, 0, -10],
  [-10, 5, 8, 12, 12, 8, 5, -10],
  [-10, 0, 12, 12, 12, 12, 0, -10],
  [-10, 10, 10, 10, 10, 10, 10, -10],
  [-10, 5, 0, 0, 0, 0, 5, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20],
];

const PST_KING_MID = [
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-20, -30, -30, -40, -40, -30, -30, -20],
  [-10, -20, -20, -20, -20, -20, -20, -10],
  [20, 20, 0, 0, 0, 0, 20, 20],
  [20, 30, 10, 0, 0, 10, 30, 20],
];

/**
 * Normalizes a FEN to its first 4 fields (position, turn, castling, en passant).
 */
export function normalizeFen(fen) {
  const parts = fen.trim().split(/\s+/);
  return parts.slice(0, 4).join(' ');
}

/**
 * Computes Lichess winChance (0..100, White perspective) from centipawns.
 */
export function cpToWinChance(cp) {
  const clamped = Math.max(-2000, Math.min(2000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/**
 * Formats an engine line evaluation from White's perspective.
 */
export function formatEval(line) {
  if (!line) return '—';
  if (line.mate !== null && line.mate !== undefined && line.mate !== 0) {
    return line.mate > 0 ? `#M${line.mate}` : `#-M${Math.abs(line.mate)}`;
  }
  if (typeof line.eval === 'number' && Number.isFinite(line.eval)) {
    if (Math.abs(line.eval) < 0.005) return '0.00';
    return `${line.eval > 0 ? '+' : ''}${line.eval.toFixed(2)}`;
  }
  return '—';
}

/**
 * Normalizes winChance strictly to White's perspective (0..100).
 */
export function getWhiteWinChance(line) {
  if (!line) return 50;
  if (line.mate !== null && line.mate !== undefined && line.mate !== 0) {
    return line.mate > 0 ? 100 : 0;
  }
  if (typeof line.winChance === 'number' && Number.isFinite(line.winChance)) {
    return Math.max(0, Math.min(100, line.winChance));
  }
  if (typeof line.eval === 'number' && Number.isFinite(line.eval)) {
    return cpToWinChance(line.eval * 100);
  }
  return 50;
}

/**
 * Converts a UCI move sequence into clean SAN items starting from `fen`.
 */
export function buildContinuationSan(fen, rootUci, continuationArr = [], maxPlies = 10) {
  const result = [];
  const chess = new Chess(fen);
  const uciSeq = [];

  if (rootUci) uciSeq.push(rootUci);
  for (const u of continuationArr || []) {
    if (!u) continue;
    if (uciSeq.length === 1 && u === rootUci) continue;
    uciSeq.push(u);
  }

  for (const uci of uciSeq) {
    if (result.length >= maxPlies) break;
    if (uci.length < 4) break;
    const from = uci.slice(0, 2);
    let to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4].toLowerCase() : undefined;
    try {
      const pieceOnFrom = chess.get(from);
      if (pieceOnFrom && pieceOnFrom.type === 'k') {
        if (from === 'e1' && to === 'h1') to = 'g1';
        else if (from === 'e1' && to === 'a1') to = 'c1';
        else if (from === 'e8' && to === 'h8') to = 'g8';
        else if (from === 'e8' && to === 'a8') to = 'c8';
      }
      const turnBefore = chess.turn();
      const moveNumber = chess.moveNumber();
      const moved = chess.move({ from, to, promotion });
      if (!moved) break;
      const standardUci = `${moved.from}${moved.to}${moved.promotion || ''}`;
      result.push({
        san: moved.san,
        uci: standardUci,
        from: moved.from,
        to: moved.to,
        turn: turnBefore,
        moveNumber,
        fenAfter: chess.fen(),
      });
    } catch {
      break;
    }
  }
  return result;
}

function normalizeApiLine(raw, fen) {
  if (!raw || raw.type === 'error') return null;
  const from = raw.from || (typeof raw.move === 'string' ? raw.move.slice(0, 2) : '');
  const to = raw.to || (typeof raw.move === 'string' ? raw.move.slice(2, 4) : '');
  if (!from || !to) return null;

  const uci = raw.move || `${from}${to}${raw.promotion || ''}`;
  const mate =
    raw.mate !== null && raw.mate !== undefined && Number(raw.mate) !== 0
      ? Number(raw.mate)
      : null;
  const evalNum = mate !== null ? null : typeof raw.eval === 'number' ? raw.eval : 0;

  const line = {
    move: uci,
    from,
    to,
    san: raw.san || uci,
    eval: evalNum,
    mate,
    winChance:
      typeof raw.winChance === 'number'
        ? raw.winChance
        : mate !== null
          ? mate > 0
            ? 100
            : 0
          : cpToWinChance((evalNum ?? 0) * 100),
    depth: Number(raw.depth) || 12,
    continuationArr: Array.isArray(raw.continuationArr) ? raw.continuationArr : [uci],
  };

  line.continuationSan = buildContinuationSan(fen, uci, line.continuationArr, 10);
  if (line.continuationSan.length > 0) {
    const root = line.continuationSan[0];
    line.san = root.san;
    line.from = root.from;
    line.to = root.to;
    line.move = root.uci;
  }
  return line;
}

/**
 * Static board evaluation in centipawns from White's perspective.
 */
function staticEvalCp(chess) {
  if (chess.isCheckmate()) {
    return chess.turn() === 'w' ? -99000 : 99000;
  }
  if (chess.isDraw()) return 0;

  let score = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (!p) continue;
      const idxR = p.color === 'w' ? r : 7 - r;
      let val = PIECE_CP[p.type] || 0;
      if (p.type === 'p') val += PST_PAWN[idxR][c];
      else if (p.type === 'n') val += PST_KNIGHT[idxR][c];
      else if (p.type === 'b') val += PST_BISHOP[idxR][c];
      else if (p.type === 'k') val += PST_KING_MID[idxR][c];

      score += p.color === 'w' ? val : -val;
    }
  }
  // Small tempo bonus for side to move
  score += chess.turn() === 'w' ? 12 : -12;
  return score;
}

function orderMoves(moves) {
  return [...moves].sort((a, b) => {
    const scoreMove = (m) => {
      let s = 0;
      if (m.captured) s += (PIECE_CP[m.captured] || 100) * 10 - (PIECE_CP[m.piece] || 100);
      if (m.promotion) s += 800;
      if (m.san.includes('+')) s += 80;
      if (m.san === 'O-O' || m.san === 'O-O-O') s += 60;
      return s;
    };
    return scoreMove(b) - scoreMove(a);
  });
}

function minimaxWhite(chess, depth, alpha, beta, maximizing) {
  if (depth === 0 || chess.isGameOver()) {
    return { score: staticEvalCp(chess), pv: [] };
  }

  const moves = orderMoves(chess.moves({ verbose: true }));
  let bestPv = [];

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      chess.move(m);
      const res = minimaxWhite(chess, depth - 1, alpha, beta, false);
      chess.undo();
      if (res.score > best) {
        best = res.score;
        bestPv = [m, ...res.pv];
      }
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return { score: best, pv: bestPv };
  }

  let best = Infinity;
  for (const m of moves) {
    chess.move(m);
    const res = minimaxWhite(chess, depth - 1, alpha, beta, true);
    chess.undo();
    if (res.score < best) {
      best = res.score;
      bestPv = [m, ...res.pv];
    }
    if (best < beta) beta = best;
    if (beta <= alpha) break;
  }
  return { score: best, pv: bestPv };
}

/**
 * Local 2-ply tactical search returning up to 2 genuine candidate lines.
 */
function evaluateLocallyTopTwo(fen) {
  const chess = new Chess(fen);
  const legalMoves = orderMoves(chess.moves({ verbose: true }));
  const maximizing = chess.turn() === 'w';
  const searchDepth = legalMoves.length > 35 ? 1 : 2;

  const scored = [];
  for (const m of legalMoves.slice(0, 28)) {
    chess.move(m);
    const res = minimaxWhite(chess, searchDepth, -Infinity, Infinity, !maximizing);
    chess.undo();
    scored.push({
      move: m,
      score: res.score,
      pv: [m, ...res.pv],
    });
  }

  scored.sort((a, b) => (maximizing ? b.score - a.score : a.score - b.score));

  return scored.slice(0, 2).map((entry) => {
    const uciSeq = entry.pv.map((m) => `${m.from}${m.to}${m.promotion || ''}`);
    const rootUci = uciSeq[0] || '';
    const isMateScore = Math.abs(entry.score) >= 90000;
    const matePlies = isMateScore ? Math.max(1, Math.ceil(entry.pv.length / 2)) : null;
    const mate = isMateScore ? (entry.score > 0 ? matePlies : -matePlies) : null;
    const evalNum = mate !== null ? null : Number((entry.score / 100).toFixed(2));

    const line = {
      move: rootUci,
      from: entry.move.from,
      to: entry.move.to,
      san: entry.move.san,
      eval: evalNum,
      mate,
      winChance:
        mate !== null
          ? mate > 0
            ? 100
            : 0
          : cpToWinChance(entry.score),
      depth: searchDepth + 1,
      continuationArr: uciSeq,
    };
    line.continuationSan = buildContinuationSan(fen, rootUci, uciSeq, 10);
    return line;
  });
}

/**
 * Fetches evaluation from /api/engine (Lichess Cloud -> chess-api.com -> local fallback).
 */
async function fetchEngineBundle(fen, options = {}) {
  const { depth = 12, multiPv = 2, legalUcis = [], signal = undefined } = options;

  try {
    const res = await fetch(REST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen, depth, multiPv, legalUcis }),
      signal,
    });
    const rawText = await res.text();
    let data = null;
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }

    if (res.ok && data && Array.isArray(data.lines) && data.lines.length > 0) {
      const normalized = data.lines
        .map((l) => normalizeApiLine(l, fen))
        .filter(Boolean);
      if (normalized.length > 0) {
        return {
          source: data.source || 'Cloud',
          lines: normalized,
        };
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
  }

  return {
    source: 'Local',
    lines: evaluateLocallyTopTwo(fen),
  };
}

/**
 * Fetches a single best line (used by Scan Game queue).
 */
export async function fetchRestLine(fen, options = {}) {
  const { depth = 12, signal = undefined } = options;
  const bundle = await fetchEngineBundle(fen, { depth, multiPv: 1, signal });
  return {
    line: bundle.lines[0] || null,
    source: bundle.source,
  };
}

/**
 * Evaluates a position returning top 2 best lines.
 */
export async function evaluateTopTwo(fen, options = {}) {
  const { depth = 12, signal = undefined } = options;
  const chess = new Chess(fen);
  const legalMoves = chess.moves({ verbose: true });

  if (legalMoves.length === 0) {
    const isMate = chess.isCheckmate();
    const winner = chess.turn() === 'w' ? -1 : 1;
    return {
      lines: [],
      source: 'Game over',
      gameOver: true,
      outcome: isMate ? 'checkmate' : 'draw',
      eval: isMate ? null : 0,
      mate: isMate ? winner * 0 : null,
      winChance: isMate ? (winner > 0 ? 100 : 0) : 50,
      depth: 0,
      ts: Date.now(),
    };
  }

  const legalUcis = legalMoves.map((m) => `${m.from}${m.to}${m.promotion || ''}`);
  const bundle = await fetchEngineBundle(fen, { depth, multiPv: 2, legalUcis, signal });

  let lines = bundle.lines;
  // If remote engine returned only 1 line and >=2 legal moves exist, append best tactical alternative
  if (lines.length === 1 && legalMoves.length >= 2) {
    const localCandidates = evaluateLocallyTopTwo(fen);
    const alt = localCandidates.find((c) => c.move !== lines[0].move);
    if (alt) {
      lines = [...lines, alt];
    }
  }

  const primary = lines[0] || null;
  return {
    lines,
    source: bundle.source,
    gameOver: false,
    outcome: null,
    eval: primary ? primary.eval : null,
    mate: primary ? primary.mate : null,
    winChance: primary ? getWhiteWinChance(primary) : 50,
    depth: primary ? primary.depth : 0,
    ts: Date.now(),
  };
}

/**
 * Classifies a played move using Lichess-style winChance drop thresholds.
 */
export function classifyMove(evalBefore, evalAfter, movedBy) {
  if (!evalBefore || !evalAfter) return null;
  const wcBeforeWhite = getWhiteWinChance(evalBefore);
  const wcAfterWhite = getWhiteWinChance(evalAfter);

  const drop =
    movedBy === 'w'
      ? wcBeforeWhite - wcAfterWhite
      : (100 - wcBeforeWhite) - (100 - wcAfterWhite);

  if (drop >= 20) return 'blunder';
  if (drop >= 10) return 'mistake';
  if (drop >= 5) return 'inaccuracy';
  return null;
}

export function classificationSymbol(cls) {
  if (cls === 'blunder') return '??';
  if (cls === 'mistake') return '?';
  if (cls === 'inaccuracy') return '?!';
  return '';
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(id);
          reject(new DOMException('Aborted', 'AbortError'));
        },
        { once: true }
      );
    }
  });
}

// Slate Chess — Main Vanilla JS Application Controller
// Connects chess.js state, interactive board & arrows, chess-api.com engine,
// Scratch Mode, Full-Game Scan, tabbed AI Analysis / Notes / API Keys, and PGN I/O.

import { Chess } from 'chess.js';
import { BoardView } from './board.js';
import {
  buildCoachPayload,
  exportAnnotatedPgn,
  parsePgnToGame,
  requestCoachExplanation,
} from './coach.js';
import {
  classificationSymbol,
  classifyMove,
  evaluateTopTwo,
  fetchRestLine,
  formatEval,
  getWhiteWinChance,
  normalizeFen,
  sleep,
} from './engine.js';
import { lookupOpening } from './openings.js';
import { getPieceSvg } from './pieces.js';
import { initPwa } from './pwa.js';
import { playMoveSound } from './sound.js';
import {
  DEFAULT_SYSTEM_PROMPT,
  loadCoachNotes,
  loadEvalCache,
  loadFlipped,
  loadNotes,
  loadPgn,
  loadPly,
  loadSettings,
  loadShowArrows,
  loadSoundEnabled,
  saveCoachNotes,
  saveEvalCache,
  saveFlipped,
  saveNotes,
  savePgn,
  savePly,
  saveSettings,
  saveShowArrows,
  saveSoundEnabled,
} from './storage.js';

const SAMPLE_PGN = `[Event "Opera Game"]
[Site "Paris"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7
14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

// ---------- Application State ----------
const state = {
  headers: {},
  fens: [new Chess().fen()],
  moves: [], // [{ san, uci, from, to, turn, moveNumber, fen }]
  ply: 0,
  flipped: loadFlipped(),
  showArrows: loadShowArrows(),
  soundEnabled: loadSoundEnabled(),

  // Scratch Mode ("what if" exploration without mutating the main line)
  scratch: {
    active: false,
    basePly: 0,
    moves: [], // [{ san, uci, from, to, turn, moveNumber, fen }]
  },

  // Caches & annotations
  evalCache: loadEvalCache(),
  notes: loadNotes(), // keyed by normalized FEN
  coachNotes: loadCoachNotes(), // keyed by normalized FEN
  classifications: {}, // keyed by main-line ply (1..N)
  settings: loadSettings(),

  // Active network control
  evalDebounceId: null,
  evalAbort: null,
  evalSeq: 0,
  scanAbort: null,
  scanning: false,
  toastTimer: null,
};

// ---------- DOM References ----------
const el = {
  openingName: document.getElementById('opening-name'),
  turnIndicator: document.getElementById('turn-indicator'),
  btnInstallApp: document.getElementById('btn-install-app'),
  btnScanGame: document.getElementById('btn-scan-game'),
  offlineBanner: document.getElementById('offline-banner'),
  iosInstallModal: document.getElementById('ios-install-modal'),
  btnCloseIosModal: document.getElementById('btn-close-ios-modal'),

  scratchBanner: document.getElementById('scratch-banner'),
  scratchDetail: document.getElementById('scratch-detail'),
  btnBackToGame: document.getElementById('btn-back-to-game'),

  evalScoreSingle: document.getElementById('eval-score-single'),
  evalDepth: document.getElementById('eval-depth'),
  evalStatus: document.getElementById('eval-status'),
  evalTrack: document.getElementById('eval-track'),
  evalFillWhite: document.getElementById('eval-fill-white'),

  playerTopName: document.getElementById('player-top-name'),
  playerTopCaptured: document.getElementById('player-top-captured'),
  playerTopLead: document.getElementById('player-top-lead'),
  playerBottomName: document.getElementById('player-bottom-name'),
  playerBottomCaptured: document.getElementById('player-bottom-captured'),
  playerBottomLead: document.getElementById('player-bottom-lead'),

  boardStage: document.getElementById('board-stage'),
  chessboard: document.getElementById('chessboard'),
  arrowGroup: document.getElementById('arrow-group'),
  promoOverlay: document.getElementById('promotion-overlay'),
  promoChoices: document.getElementById('promotion-choices'),
  btnCancelPromo: document.getElementById('btn-cancel-promotion'),

  pvEval1: document.getElementById('pv-eval-1'),
  pvMoves1: document.getElementById('pv-moves-1'),
  pvEval2: document.getElementById('pv-eval-2'),
  pvMoves2: document.getElementById('pv-moves-2'),

  btnFirst: document.getElementById('btn-first'),
  btnPrev: document.getElementById('btn-prev'),
  btnNext: document.getElementById('btn-next'),
  btnLast: document.getElementById('btn-last'),
  btnFlip: document.getElementById('btn-flip'),
  btnToggleArrows: document.getElementById('btn-toggle-arrows'),
  btnReeval: document.getElementById('btn-reeval'),
  btnToggleSound: document.getElementById('btn-toggle-sound'),

  scanBar: document.getElementById('scan-bar'),
  scanStatus: document.getElementById('scan-status'),
  btnStopScan: document.getElementById('btn-stop-scan'),

  gamePlayers: document.getElementById('game-players'),
  plyCounter: document.getElementById('ply-counter'),
  moveList: document.getElementById('move-list'),
  evalGraphWrap: document.getElementById('eval-graph-wrap'),
  evalGraph: document.getElementById('eval-graph'),
  moveSummaryBar: document.getElementById('move-summary-bar'),
  moveClassSummary: document.getElementById('move-class-summary'),

  tabBtnAnalysis: document.getElementById('tab-btn-analysis'),
  tabBtnNotes: document.getElementById('tab-btn-notes'),
  tabBtnKeys: document.getElementById('tab-btn-keys'),
  tabPanelAnalysis: document.getElementById('tab-panel-analysis'),
  tabPanelNotes: document.getElementById('tab-panel-notes'),
  tabPanelKeys: document.getElementById('tab-panel-keys'),

  analysisMoveLabel: document.getElementById('analysis-move-label'),
  analysisProviderMeta: document.getElementById('analysis-provider-meta'),
  btnExplain: document.getElementById('btn-explain'),
  coachOutput: document.getElementById('coach-output'),
  systemPromptInput: document.getElementById('system-prompt-input'),
  btnResetPrompt: document.getElementById('btn-reset-prompt'),
  promptSaveStatus: document.getElementById('prompt-save-status'),

  notesTargetLabel: document.getElementById('notes-target-label'),
  notesSaveStatus: document.getElementById('notes-save-status'),
  moveNoteInput: document.getElementById('move-note-input'),
  notesCountMeta: document.getElementById('notes-count-meta'),
  btnClearNote: document.getElementById('btn-clear-note'),

  providerGemini: document.getElementById('provider-gemini'),
  providerGroq: document.getElementById('provider-groq'),
  geminiFields: document.getElementById('gemini-fields'),
  groqFields: document.getElementById('groq-fields'),
  geminiKeyInput: document.getElementById('gemini-key-input'),
  geminiModelInput: document.getElementById('gemini-model-input'),
  btnToggleGeminiKey: document.getElementById('btn-toggle-gemini-key'),
  groqKeyInput: document.getElementById('groq-key-input'),
  groqModelInput: document.getElementById('groq-model-input'),
  btnToggleGroqKey: document.getElementById('btn-toggle-groq-key'),
  engineDepthInput: document.getElementById('engine-depth-input'),
  engineDepthValue: document.getElementById('engine-depth-value'),
  btnClearKeys: document.getElementById('btn-clear-keys'),
  settingsSaveStatus: document.getElementById('settings-save-status'),

  pgnInput: document.getElementById('pgn-input'),
  pgnError: document.getElementById('pgn-error'),
  pgnFileInput: document.getElementById('pgn-file-input'),
  btnLoadPgn: document.getElementById('btn-load-pgn'),
  btnOpenPgn: document.getElementById('btn-open-pgn'),
  btnSamplePgn: document.getElementById('btn-sample-pgn'),
  btnNewGame: document.getElementById('btn-new-game'),
  btnCopyPgn: document.getElementById('btn-copy-pgn'),
  btnCopyFen: document.getElementById('btn-copy-fen'),
  btnDownloadPgn: document.getElementById('btn-download-pgn'),

  toast: document.getElementById('toast'),
};

// ---------- Helpers ----------
function getActiveFen() {
  if (state.scratch.active && state.scratch.moves.length > 0) {
    return state.scratch.moves[state.scratch.moves.length - 1].fen;
  }
  return state.fens[state.ply] || state.fens[0];
}

function getActiveChess() {
  return new Chess(getActiveFen());
}

function getActiveLastMove() {
  if (state.scratch.active && state.scratch.moves.length > 0) {
    const m = state.scratch.moves[state.scratch.moves.length - 1];
    return { from: m.from, to: m.to };
  }
  if (state.ply > 0 && state.moves[state.ply - 1]) {
    const m = state.moves[state.ply - 1];
    return { from: m.from, to: m.to };
  }
  return null;
}

function getActiveSanHistory() {
  const mainSans = state.moves.slice(0, state.scratch.active ? state.scratch.basePly : state.ply).map((m) => m.san);
  if (state.scratch.active) {
    return [...mainSans, ...state.scratch.moves.map((m) => m.san)];
  }
  return mainSans;
}

function getActivePositionLabel() {
  if (state.scratch.active && state.scratch.moves.length > 0) {
    const m = state.scratch.moves[state.scratch.moves.length - 1];
    return `Scratch · ${m.moveNumber}${m.turn === 'w' ? '.' : '...'} ${m.san}`;
  }
  if (state.ply > 0 && state.moves[state.ply - 1]) {
    const m = state.moves[state.ply - 1];
    const cls = classificationSymbol(state.classifications[state.ply]);
    return `${m.moveNumber}${m.turn === 'w' ? '.' : '...'} ${m.san}${cls ? ` ${cls}` : ''}`;
  }
  return 'Starting Position';
}

function getCachedEval(fen) {
  return state.evalCache[normalizeFen(fen)] || null;
}

function storeCachedEval(fen, record) {
  state.evalCache[normalizeFen(fen)] = record;
  state.evalCache = saveEvalCache(state.evalCache);
}

function getActiveArrows() {
  if (!state.showArrows) return [];
  const rec = getCachedEval(getActiveFen());
  if (!rec || !Array.isArray(rec.lines)) return [];
  return rec.lines.slice(0, 2).map((line, idx) => ({
    rank: idx + 1,
    from: line.from,
    to: line.to,
  }));
}

function showToast(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 2400);
}

function recomputeClassifications() {
  const next = {};
  for (let ply = 1; ply <= state.moves.length; ply += 1) {
    // Skip opening theory phase (plies 1 to 10) so standard opening book moves are not flagged
    if (ply <= 10) continue;

    const before = getCachedEval(state.fens[ply - 1]);
    const after = getCachedEval(state.fens[ply]);
    if (before && after) {
      const movedBy = state.moves[ply - 1].turn;
      const cls = classifyMove(before, after, movedBy);
      if (cls) next[ply] = cls;
    }
  }
  state.classifications = next;
}

// ---------- Board Instance ----------
const boardView = new BoardView(
  {
    stage: el.boardStage,
    board: el.chessboard,
    arrowGroup: el.arrowGroup,
    promoOverlay: el.promoOverlay,
    promoChoices: el.promoChoices,
    cancelPromoBtn: el.btnCancelPromo,
  },
  {
    getChess: () => getActiveChess(),
    getLastMove: () => getActiveLastMove(),
    isFlipped: () => state.flipped,
    getArrows: () => getActiveArrows(),
    onMoveAttempt: (from, to, promotion) => handleBoardMove(from, to, promotion),
  }
);

function triggerSoundForMove(moved) {
  if (!state.soundEnabled || !moved) return;
  const san = moved.san || '';
  playMoveSound({
    isCapture: san.includes('x'),
    isCheck: san.includes('+') || san.includes('#'),
    isCastle: san === 'O-O' || san === 'O-O-O',
  });
}

// ---------- Move & Navigation Handlers ----------
function handleBoardMove(from, to, promotion) {
  const chess = getActiveChess();
  const turn = chess.turn();
  const moveNumber = chess.moveNumber();
  const moved = chess.move({ from, to, promotion });
  if (!moved) return;

  triggerSoundForMove(moved);

  // If the user plays the exact next main-line move while not in scratch mode, simply advance!
  if (
    !state.scratch.active &&
    state.ply < state.moves.length &&
    state.moves[state.ply].san === moved.san
  ) {
    goToPly(state.ply + 1, { silent: true });
    return;
  }

  if (!state.scratch.active) {
    state.scratch.active = true;
    state.scratch.basePly = state.ply;
    state.scratch.moves = [];
  }

  state.scratch.moves.push({
    san: moved.san,
    uci: `${moved.from}${moved.to}${moved.promotion || ''}`,
    from: moved.from,
    to: moved.to,
    turn,
    moveNumber,
    fen: chess.fen(),
  });

  renderAll();
  scheduleEvaluation();
}

function exitScratchMode() {
  if (!state.scratch.active) return;
  state.scratch.active = false;
  state.scratch.moves = [];
  state.ply = state.scratch.basePly;
  boardView.clearSelection();
  boardView.hidePromotionPicker();
  renderAll();
  scheduleEvaluation();
}

function goToPly(targetPly, opts = {}) {
  const prevPly = state.ply;
  const clamped = Math.max(0, Math.min(state.moves.length, targetPly));
  state.scratch.active = false;
  state.scratch.moves = [];
  state.ply = clamped;
  savePly(clamped);
  boardView.clearSelection();
  boardView.hidePromotionPicker();
  if (!opts.silent && clamped !== prevPly) {
    if (clamped > prevPly && state.moves[clamped - 1]) {
      triggerSoundForMove(state.moves[clamped - 1]);
    } else if (state.soundEnabled) {
      playMoveSound({});
    }
  }
  renderAll();
  scheduleEvaluation();
}

function jumpToPvLine(line, moveIndex) {
  if (!line || !Array.isArray(line.continuationSan) || !line.continuationSan[moveIndex]) return;
  const chess = getActiveChess();

  const newScratchMoves = state.scratch.active ? [...state.scratch.moves] : [];
  const basePly = state.scratch.active ? state.scratch.basePly : state.ply;

  for (let i = 0; i <= moveIndex; i += 1) {
    const step = line.continuationSan[i];
    const turn = chess.turn();
    const moveNumber = chess.moveNumber();
    const from = step.uci.slice(0, 2);
    const to = step.uci.slice(2, 4);
    const promotion = step.uci.length > 4 ? step.uci[4].toLowerCase() : undefined;
    const moved = chess.move({ from, to, promotion });
    if (!moved) break;
    newScratchMoves.push({
      san: moved.san,
      uci: `${moved.from}${moved.to}${moved.promotion || ''}`,
      from: moved.from,
      to: moved.to,
      turn,
      moveNumber,
      fen: chess.fen(),
    });
  }

  state.scratch.active = true;
  state.scratch.basePly = basePly;
  state.scratch.moves = newScratchMoves;
  if (newScratchMoves.length > 0) {
    triggerSoundForMove(newScratchMoves[newScratchMoves.length - 1]);
  }
  boardView.clearSelection();
  boardView.hidePromotionPicker();
  renderAll();
  scheduleEvaluation();
}

function loadPgnGame(pgnText, targetPly = 0, showSuccessToast = true) {
  stopScan();
  el.pgnError.hidden = true;
  try {
    const parsed = parsePgnToGame(pgnText);
    state.headers = parsed.headers || {};
    state.fens = parsed.fens;
    state.moves = parsed.moves;
    state.ply = Math.max(0, Math.min(parsed.moves.length, targetPly));
    state.scratch.active = false;
    state.scratch.moves = [];
    savePgn(parsed.rawPgn);
    savePly(state.ply);
    el.pgnInput.value = parsed.rawPgn;
    boardView.clearSelection();
    boardView.hidePromotionPicker();
    recomputeClassifications();
    renderAll();
    scheduleEvaluation();
    if (showSuccessToast) {
      if (parsed.moves.length === 0 && parsed.headers?.FEN) {
        showToast('Loaded FEN position');
      } else {
        showToast(`Loaded ${parsed.moves.length} half-moves`);
      }
    }
  } catch (err) {
    el.pgnError.textContent = err?.message || 'Could not parse PGN or FEN.';
    el.pgnError.hidden = false;
  }
}

// ---------- Rendering ----------
function renderHeader() {
  const sans = getActiveSanHistory();
  el.openingName.textContent = lookupOpening(sans);

  const chess = getActiveChess();
  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'Black' : 'White';
    el.turnIndicator.textContent = `Checkmate · ${winner} wins`;
  } else if (chess.isDraw()) {
    el.turnIndicator.textContent = 'Draw';
  } else {
    el.turnIndicator.textContent = `${chess.turn() === 'w' ? 'White' : 'Black'} to move${
      chess.inCheck() ? ' · Check' : ''
    }`;
  }

  // Scratch Mode banner
  if (state.scratch.active) {
    el.scratchBanner.hidden = false;
    const seq = state.scratch.moves.map((m) => m.san).join(' ');
    el.scratchDetail.textContent = seq ? `(${seq})` : '';
  } else {
    el.scratchBanner.hidden = true;
  }

  // Toolbar toggles & nav disabled states
  el.btnToggleArrows.classList.toggle('btn-active', state.showArrows);
  el.btnToggleArrows.setAttribute('aria-pressed', String(state.showArrows));
  el.btnToggleSound.classList.toggle('btn-active', state.soundEnabled);
  el.btnToggleSound.setAttribute('aria-pressed', String(state.soundEnabled));
  el.btnToggleSound.textContent = state.soundEnabled ? 'Sound' : 'Muted';
  el.btnFirst.disabled = !state.scratch.active && state.ply === 0;
  el.btnPrev.disabled = !state.scratch.active && state.ply === 0;
  el.btnNext.disabled = state.scratch.active || state.ply >= state.moves.length;
  el.btnLast.disabled = state.scratch.active || state.ply >= state.moves.length;
}

const START_COUNTS = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const PIECE_WEIGHT = { q: 9, r: 5, b: 3, n: 3, p: 1 };
const CAPTURE_ORDER = ['q', 'r', 'b', 'n', 'p'];

function computeMaterialAndCaptures(chess) {
  const present = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
  };
  let whitePts = 0;
  let blackPts = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (!piece || piece.type === 'k') continue;
      present[piece.color][piece.type] += 1;
      const pts = PIECE_WEIGHT[piece.type] || 0;
      if (piece.color === 'w') whitePts += pts;
      else blackPts += pts;
    }
  }

  // Pieces captured BY White are missing Black pieces; vice versa
  const capturedByWhite = [];
  const capturedByBlack = [];
  for (const t of CAPTURE_ORDER) {
    const missingB = Math.max(0, START_COUNTS[t] - present.b[t]);
    for (let i = 0; i < missingB; i += 1) capturedByWhite.push({ color: 'b', type: t });
    const missingW = Math.max(0, START_COUNTS[t] - present.w[t]);
    for (let i = 0; i < missingW; i += 1) capturedByBlack.push({ color: 'w', type: t });
  }

  const diff = whitePts - blackPts;
  return {
    capturedByWhite,
    capturedByBlack,
    whiteLead: diff > 0 ? `+${diff}` : '',
    blackLead: diff < 0 ? `+${Math.abs(diff)}` : '',
  };
}

function renderPlayerStrips() {
  const chess = getActiveChess();
  const turn = chess.turn();
  const mat = computeMaterialAndCaptures(chess);

  const whiteName = state.headers.White ? `White · ${state.headers.White}` : 'White';
  const blackName = state.headers.Black ? `Black · ${state.headers.Black}` : 'Black';

  const topColor = state.flipped ? 'w' : 'b';
  const bottomColor = state.flipped ? 'b' : 'w';

  const populateStrip = (nameEl, capEl, leadEl, color) => {
    nameEl.textContent = color === 'w' ? whiteName : blackName;
    nameEl.classList.toggle('is-turn', turn === color && !chess.isGameOver());

    capEl.innerHTML = '';
    const list = color === 'w' ? mat.capturedByWhite : mat.capturedByBlack;
    for (const item of list) {
      const span = document.createElement('span');
      span.className = 'captured-icon';
      span.innerHTML = getPieceSvg(item.color, item.type);
      capEl.appendChild(span);
    }
    leadEl.textContent = color === 'w' ? mat.whiteLead : mat.blackLead;
  };

  populateStrip(el.playerTopName, el.playerTopCaptured, el.playerTopLead, topColor);
  populateStrip(el.playerBottomName, el.playerBottomCaptured, el.playerBottomLead, bottomColor);
}

function renderEvalAndVariations(overrideStatus = null, partialLines = null) {
  const fen = getActiveFen();
  const cached = getCachedEval(fen);
  const chess = getActiveChess();
  const lines = partialLines || (cached ? cached.lines : []);

  el.evalTrack.classList.toggle('is-flipped', state.flipped);

  if (cached && cached.gameOver) {
    const isMate = cached.outcome === 'checkmate';
    const whiteWins = isMate && chess.turn() === 'b';
    el.evalScoreSingle.textContent = isMate ? (whiteWins ? '1-0' : '0-1') : '1/2';
    el.evalDepth.textContent = isMate ? 'Checkmate' : 'Draw';
    el.evalStatus.textContent = 'Game over';
    const ratio = isMate ? (whiteWins ? 1 : 0) : 0.5;
    el.evalFillWhite.style.transform = `scaleX(${ratio.toFixed(3)})`;
    el.evalTrack.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  } else if (lines.length > 0) {
    const primary = lines[0];
    const wcWhite = getWhiteWinChance(primary);
    el.evalScoreSingle.textContent = formatEval(primary);
    el.evalDepth.textContent = `Depth ${primary.depth || '—'}`;
    el.evalStatus.textContent = overrideStatus || cached?.source || 'Ready';
    el.evalFillWhite.style.transform = `scaleX(${(wcWhite / 100).toFixed(3)})`;
    el.evalTrack.setAttribute('aria-valuenow', String(Math.round(wcWhite)));
  } else {
    el.evalScoreSingle.textContent = '—';
    el.evalDepth.textContent = 'Depth —';
    el.evalStatus.textContent = overrideStatus || 'Pending';
    el.evalFillWhite.style.transform = 'scaleX(0.5)';
    el.evalTrack.setAttribute('aria-valuenow', '50');
  }

  renderPvRow(el.pvEval1, el.pvMoves1, lines[0] || null, 1, cached?.gameOver);
  renderPvRow(el.pvEval2, el.pvMoves2, lines[1] || null, 2, cached?.gameOver);
}

function renderPvRow(evalEl, movesEl, line, rank, gameOver) {
  movesEl.innerHTML = '';
  if (gameOver) {
    evalEl.textContent = '—';
    const span = document.createElement('span');
    span.className = 'pv-placeholder';
    span.textContent = rank === 1 ? 'No legal moves remaining.' : '';
    movesEl.appendChild(span);
    return;
  }

  if (!line) {
    evalEl.textContent = '—';
    const span = document.createElement('span');
    span.className = 'pv-placeholder';
    span.textContent =
      rank === 1 ? 'Waiting for engine analysis…' : 'Second line unavailable for this position.';
    movesEl.appendChild(span);
    return;
  }

  evalEl.textContent = formatEval(line);
  const seq = line.continuationSan || [];
  if (seq.length === 0) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pv-move-btn is-first';
    btn.textContent = line.san || line.move;
    btn.addEventListener('click', () => {
      jumpToPvLine({ ...line, continuationSan: [{ uci: line.move, san: line.san }] }, 0);
    });
    movesEl.appendChild(btn);
    return;
  }

  seq.slice(0, 8).forEach((step, idx) => {
    if (step.turn === 'w') {
      const num = document.createElement('span');
      num.className = 'pv-move-num';
      num.textContent = `${step.moveNumber}.`;
      movesEl.appendChild(num);
    } else if (idx === 0) {
      const num = document.createElement('span');
      num.className = 'pv-move-num';
      num.textContent = `${step.moveNumber}...`;
      movesEl.appendChild(num);
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pv-move-btn${idx === 0 ? ' is-first' : ''}`;
    btn.textContent = step.san;
    btn.title = 'Click to explore this line in Scratch Mode';
    btn.addEventListener('click', () => jumpToPvLine(line, idx));
    movesEl.appendChild(btn);
  });
}

function renderMoveList() {
  const white = state.headers.White || '';
  const black = state.headers.Black || '';
  if (white || black) {
    el.gamePlayers.textContent = `${white || 'White'} vs ${black || 'Black'}`;
  } else {
    el.gamePlayers.textContent = state.moves.length > 0 ? 'Loaded game' : 'No PGN loaded';
  }

  el.plyCounter.textContent = `${state.ply} / ${state.moves.length}`;
  el.moveList.innerHTML = '';

  if (state.moves.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-inline';
    empty.textContent = 'Load a PGN below or play moves directly on the board.';
    el.moveList.appendChild(empty);
    el.moveSummaryBar.hidden = true;
    return;
  }

  // Group into pairs starting from each white move (supports games starting on Black's turn too)
  let i = 0;
  let activeBtn = null;
  while (i < state.moves.length) {
    const row = document.createElement('div');
    row.className = 'move-row';
    row.setAttribute('role', 'listitem');

    const numEl = document.createElement('span');
    numEl.className = 'move-num';
    numEl.textContent = `${state.moves[i].moveNumber}.`;
    row.appendChild(numEl);

    if (state.moves[i].turn === 'w') {
      const btnW = createMoveButton(i + 1, state.moves[i]);
      if (!state.scratch.active && state.ply === i + 1) activeBtn = btnW;
      row.appendChild(btnW);
      i += 1;

      if (i < state.moves.length && state.moves[i].turn === 'b') {
        const btnB = createMoveButton(i + 1, state.moves[i]);
        if (!state.scratch.active && state.ply === i + 1) activeBtn = btnB;
        row.appendChild(btnB);
        i += 1;
      } else {
        const spacer = document.createElement('span');
        row.appendChild(spacer);
      }
    } else {
      const spacer = document.createElement('span');
      spacer.className = 'move-num';
      spacer.textContent = '...';
      row.appendChild(spacer);

      const btnB = createMoveButton(i + 1, state.moves[i]);
      if (!state.scratch.active && state.ply === i + 1) activeBtn = btnB;
      row.appendChild(btnB);
      i += 1;
    }

    el.moveList.appendChild(row);
  }

  // Keep viewport stable without auto-scroll jumps


  // Classification counts summary
  let blunders = 0;
  let mistakes = 0;
  let inaccuracies = 0;
  for (const cls of Object.values(state.classifications)) {
    if (cls === 'blunder') blunders += 1;
    else if (cls === 'mistake') mistakes += 1;
    else if (cls === 'inaccuracy') inaccuracies += 1;
  }
  if (blunders + mistakes + inaccuracies > 0) {
    el.moveSummaryBar.hidden = false;
    el.moveClassSummary.textContent = `${blunders} ??  ·  ${mistakes} ?  ·  ${inaccuracies} ?!`;
  } else {
    el.moveSummaryBar.hidden = true;
  }

  renderEvalGraph();
}

function renderEvalGraph() {
  const svg = el.evalGraph;
  if (!svg || !el.evalGraphWrap) return;

  if (state.fens.length < 2) {
    el.evalGraphWrap.hidden = true;
    return;
  }

  // Build winChance array for cached plies
  const points = [];
  let cachedCount = 0;
  let lastWc = 50;
  for (let ply = 0; ply < state.fens.length; ply += 1) {
    const rec = getCachedEval(state.fens[ply]);
    let wc = lastWc;
    if (rec && (rec.gameOver || rec.lines?.length > 0 || typeof rec.winChance === 'number')) {
      wc = typeof rec.winChance === 'number' ? rec.winChance : getWhiteWinChance(rec.lines?.[0]);
      lastWc = wc;
      cachedCount += 1;
    }
    points.push({ ply, wc });
  }

  if (cachedCount < 2) {
    el.evalGraphWrap.hidden = true;
    return;
  }

  el.evalGraphWrap.hidden = false;
  const W = 300;
  const H = 44;
  const maxPly = Math.max(1, points.length - 1);
  const toX = (ply) => (ply / maxPly) * W;
  const toY = (wc) => H - (Math.max(4, Math.min(96, wc)) / 100) * H;

  const linePts = points.map((p) => `${toX(p.ply).toFixed(1)},${toY(p.wc).toFixed(1)}`).join(' ');
  const areaPts = `0,${H} ${linePts} ${W},${H}`;
  const activePly = state.scratch.active ? state.scratch.basePly : state.ply;
  const curX = toX(activePly).toFixed(1);

  let marksSvg = '';
  for (const [plyStr, cls] of Object.entries(state.classifications)) {
    const pIdx = Number(plyStr);
    const pt = points[pIdx];
    if (!pt) continue;
    const color = cls === 'blunder' ? '#d9464f' : cls === 'mistake' ? '#d4a04c' : '#9ca3af';
    marksSvg += `<circle cx="${toX(pIdx).toFixed(1)}" cy="${toY(pt.wc).toFixed(1)}" r="2.2" fill="${color}" />`;
  }

  svg.innerHTML = `
    <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#2e323b" stroke-width="1" stroke-dasharray="3,3" />
    <polygon points="${areaPts}" fill="rgba(215, 219, 224, 0.14)" />
    <polyline points="${linePts}" fill="none" stroke="#d7dbe0" stroke-width="1.4" />
    ${marksSvg}
    <line x1="${curX}" y1="0" x2="${curX}" y2="${H}" stroke="#d9464f" stroke-width="1.4" />
  `;
}

function createMoveButton(ply, move) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'move-btn';
  if (!state.scratch.active && state.ply === ply) {
    btn.classList.add('is-active');
  }

  const sanSpan = document.createElement('span');
  sanSpan.textContent = move.san;
  btn.appendChild(sanSpan);

  const cls = state.classifications[ply];
  const hasNote = Boolean((state.notes[normalizeFen(move.fen)] || '').trim());
  const hasCoach = Boolean((state.coachNotes[normalizeFen(move.fen)] || '').trim());

  if (cls || hasNote || hasCoach) {
    const marks = document.createElement('span');
    marks.className = 'move-marks';
    if (cls) {
      const sym = document.createElement('span');
      sym.className = `mark-${cls}`;
      sym.textContent = classificationSymbol(cls);
      marks.appendChild(sym);
    }
    if (hasNote) {
      const noteMark = document.createElement('span');
      noteMark.className = 'mark-note';
      noteMark.title = 'Has personal note';
      noteMark.textContent = 'N';
      marks.appendChild(noteMark);
    }
    btn.appendChild(marks);
  }

  btn.addEventListener('click', () => goToPly(ply));
  return btn;
}

function renderCoachText(text) {
  el.coachOutput.innerHTML = '';
  const cleaned = (text || '').trim();
  if (!cleaned) {
    const p = document.createElement('p');
    p.className = 'empty-copy';
    p.textContent =
      'Step to any move and tap Explain Move for a 3-part breakdown grounded strictly in Stockfish data.';
    el.coachOutput.appendChild(p);
    return;
  }

  const container = document.createElement('div');
  container.className = 'coach-lines';
  const rawLines = cleaned.split('\n').map((l) => l.trim()).filter(Boolean);

  for (const raw of rawLines) {
    const lineDiv = document.createElement('div');
    lineDiv.className = 'coach-line';
    const match = raw.match(/^[-•*]?\s*\*?\*?([^:]{2,28})\*?\*?:\s*(.+)$/);
    if (match) {
      const strong = document.createElement('strong');
      strong.textContent = `${match[1].trim()}: `;
      lineDiv.appendChild(strong);
      lineDiv.appendChild(document.createTextNode(match[2].trim()));
    } else {
      lineDiv.textContent = raw;
    }
    container.appendChild(lineDiv);
  }
  el.coachOutput.appendChild(container);
}

function renderTabsContent() {
  const posLabel = getActivePositionLabel();
  const fenKey = normalizeFen(getActiveFen());

  // Analysis tab
  el.analysisMoveLabel.textContent = posLabel;
  if (state.settings.provider === 'groq') {
    const hasKey = Boolean((state.settings.groqKey || '').trim());
    el.analysisProviderMeta.textContent = `Groq · ${hasKey ? 'Key saved' : 'Key not set'}`;
  } else {
    const hasKey = Boolean((state.settings.geminiKey || '').trim());
    el.analysisProviderMeta.textContent = `Gemini · ${hasKey ? 'Key saved' : 'Key not set'}`;
  }

  const savedCoach = state.coachNotes[fenKey] || '';
  renderCoachText(savedCoach);

  // Notes tab
  el.notesTargetLabel.textContent = posLabel;
  const activeNote = state.notes[fenKey] || '';
  if (el.moveNoteInput.value !== activeNote) {
    el.moveNoteInput.value = activeNote;
  }
  const annotatedCount = Object.values(state.notes).filter((v) => String(v || '').trim()).length;
  el.notesCountMeta.textContent = `${annotatedCount} annotated ${
    annotatedCount === 1 ? 'position' : 'positions'
  }`;
}

function renderSettingsControls() {
  const isGroq = state.settings.provider === 'groq';
  el.providerGemini.classList.toggle('is-active', !isGroq);
  el.providerGemini.setAttribute('aria-checked', String(!isGroq));
  el.providerGroq.classList.toggle('is-active', isGroq);
  el.providerGroq.setAttribute('aria-checked', String(isGroq));
  el.geminiFields.hidden = isGroq;
  el.groqFields.hidden = !isGroq;

  el.geminiKeyInput.value = state.settings.geminiKey || '';
  el.geminiModelInput.value = state.settings.geminiModel || 'gemini-2.5-flash';
  el.groqKeyInput.value = state.settings.groqKey || '';
  el.groqModelInput.value = state.settings.groqModel || 'llama-3.3-70b-versatile';
  el.engineDepthInput.value = String(state.settings.depth || 12);
  el.engineDepthValue.textContent = String(state.settings.depth || 12);
  el.systemPromptInput.value = state.settings.systemPrompt || DEFAULT_SYSTEM_PROMPT;
}

function renderAll() {
  renderHeader();
  renderPlayerStrips();
  renderEvalAndVariations();
  boardView.render();
  renderMoveList();
  renderTabsContent();
}

// ---------- Engine Auto-Evaluation ----------
function cancelPendingEval() {
  if (state.evalDebounceId) {
    clearTimeout(state.evalDebounceId);
    state.evalDebounceId = null;
  }
  if (state.evalAbort) {
    state.evalAbort.abort();
    state.evalAbort = null;
  }
}

function scheduleEvaluation(forceFresh = false) {
  cancelPendingEval();
  const fen = getActiveFen();
  const cached = getCachedEval(fen);

  if (cached && !forceFresh && (cached.gameOver || (cached.lines && cached.lines.length > 0))) {
    renderEvalAndVariations(cached.gameOver ? 'Game over' : cached.source || 'Cached');
    boardView.renderArrows();
    return;
  }

  renderEvalAndVariations('Evaluating…');
  const seq = (state.evalSeq += 1);
  state.evalDebounceId = setTimeout(async () => {
    const controller = new AbortController();
    state.evalAbort = controller;
    try {
      const result = await evaluateTopTwo(fen, {
        depth: Number(state.settings.depth) || 12,
        signal: controller.signal,
      });
      if (seq !== state.evalSeq || fen !== getActiveFen()) return;
      storeCachedEval(fen, result);
      recomputeClassifications();
      renderEvalAndVariations(result.gameOver ? 'Game over' : result.source || 'Done');
      boardView.renderArrows();
      renderMoveList();
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (seq !== state.evalSeq) return;
      renderEvalAndVariations('Engine offline');
      showToast(err?.message || 'Could not evaluate position');
    }
  }, forceFresh ? 0 : 180);
}

// ---------- Full-Game Sequential Scan ----------
function stopScan() {
  if (state.scanAbort) {
    state.scanAbort.abort();
    state.scanAbort = null;
  }
  state.scanning = false;
  el.btnScanGame.disabled = false;
  el.btnScanGame.textContent = 'Scan Game';
  el.scanBar.hidden = true;
}

async function startFullGameScan() {
  if (state.moves.length === 0) {
    showToast('Load a PGN first to scan the game.');
    return;
  }
  if (state.scanning) {
    stopScan();
    return;
  }

  state.scanning = true;
  const controller = new AbortController();
  state.scanAbort = controller;
  el.btnScanGame.disabled = true;
  el.btnScanGame.textContent = 'Scanning…';
  el.scanBar.hidden = false;

  const total = state.fens.length;
  const scanDepth = Math.min(Number(state.settings.depth) || 12, 12);

  try {
    for (let idx = 0; idx < total; idx += 1) {
      if (controller.signal.aborted) break;
      const fen = state.fens[idx];
      el.scanStatus.textContent = `Scanning ${idx + 1} / ${total}…`;

      const existing = getCachedEval(fen);
      if (existing && (existing.gameOver || existing.lines?.length > 0)) {
        continue;
      }

      const chess = new Chess(fen);
      if (chess.isGameOver()) {
        const isMate = chess.isCheckmate();
        const winner = chess.turn() === 'w' ? -1 : 1;
        storeCachedEval(fen, {
          lines: [],
          gameOver: true,
          outcome: isMate ? 'checkmate' : 'draw',
          eval: isMate ? null : 0,
          mate: isMate ? winner * 0 : null,
          winChance: isMate ? (winner > 0 ? 100 : 0) : 50,
          depth: 0,
          ts: Date.now(),
        });
      } else {
        const { line, source } = await fetchRestLine(fen, {
          depth: scanDepth,
          signal: controller.signal,
        });
        if (line) {
          storeCachedEval(fen, {
            lines: [line],
            source,
            gameOver: false,
            outcome: null,
            eval: line.eval,
            mate: line.mate,
            winChance: getWhiteWinChance(line),
            depth: line.depth,
            ts: Date.now(),
          });
        }
        await sleep(160, controller.signal);
      }

      recomputeClassifications();
      renderMoveList();
      if (normalizeFen(fen) === normalizeFen(getActiveFen())) {
        renderEvalAndVariations('Scanned');
        boardView.renderArrows();
      }
    }

    if (!controller.signal.aborted) {
      recomputeClassifications();
      renderMoveList();
      showToast('Game scan complete');
    }
  } catch (err) {
    if (err?.name !== 'AbortError') {
      showToast(err?.message || 'Scan stopped due to network error');
    }
  } finally {
    stopScan();
  }
}

// ---------- Tabs ----------
function switchTab(tab) {
  const map = {
    analysis: [el.tabBtnAnalysis, el.tabPanelAnalysis],
    notes: [el.tabBtnNotes, el.tabPanelNotes],
    keys: [el.tabBtnKeys, el.tabPanelKeys],
  };
  for (const [key, [btn, panel]] of Object.entries(map)) {
    const active = key === tab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
    panel.hidden = !active;
  }
}

// ---------- AI Coach Explanation ----------
async function handleExplainMove() {
  const provider = state.settings.provider === 'groq' ? 'groq' : 'gemini';
  const apiKey =
    provider === 'groq'
      ? (state.settings.groqKey || '').trim()
      : (state.settings.geminiKey || '').trim();
  if (!apiKey) {
    switchTab('keys');
    showToast(`Enter your ${provider === 'groq' ? 'Groq' : 'Gemini'} API key first.`);
    return;
  }

  const fen = getActiveFen();
  const fenKey = normalizeFen(fen);
  const evalAfter = getCachedEval(fen);

  // Grab evalBefore for main-line or scratch move if available
  let evalBefore = null;
  let lastMove = null;
  if (state.scratch.active && state.scratch.moves.length > 0) {
    const len = state.scratch.moves.length;
    lastMove = state.scratch.moves[len - 1];
    const prevFen = len >= 2 ? state.scratch.moves[len - 2].fen : state.fens[state.scratch.basePly];
    evalBefore = getCachedEval(prevFen);
  } else if (state.ply > 0) {
    lastMove = state.moves[state.ply - 1];
    evalBefore = getCachedEval(state.fens[state.ply - 1]);
  }

  const cls = !state.scratch.active && state.ply > 0 ? state.classifications[state.ply] : null;
  const userPayload = buildCoachPayload({
    openingName: lookupOpening(getActiveSanHistory()),
    playedSan: lastMove?.san || null,
    moveNumber: lastMove?.moveNumber || 1,
    movedBy: lastMove?.turn || getActiveChess().turn(),
    evalBefore: evalBefore || evalAfter,
    evalAfter,
    bestLine: evalBefore?.lines?.[0] || evalAfter?.lines?.[0] || null,
    secondLine: evalBefore?.lines?.[1] || evalAfter?.lines?.[1] || null,
    classification: cls,
  });

  el.btnExplain.disabled = true;
  el.btnExplain.textContent = 'Thinking…';
  el.coachOutput.innerHTML = '<p class="empty-copy">Requesting coach explanation…</p>';

  try {
    const explanation = await requestCoachExplanation({
      settings: state.settings,
      userPayload,
    });
    state.coachNotes[fenKey] = explanation;
    saveCoachNotes(state.coachNotes);
    renderCoachText(explanation);
    renderMoveList();
  } catch (err) {
    el.coachOutput.innerHTML = '';
    const errDiv = document.createElement('div');
    errDiv.className = 'inline-error';
    errDiv.textContent = err?.message || 'Could not reach AI provider.';
    el.coachOutput.appendChild(errDiv);
  } finally {
    el.btnExplain.disabled = false;
    el.btnExplain.textContent = 'Explain Move';
  }
}

// ---------- Export Helpers ----------
function buildCurrentAnnotatedPgn() {
  return exportAnnotatedPgn({
    headers: state.headers,
    history: state.moves.map((m, idx) => ({
      ...m,
      evalRecord: getCachedEval(state.fens[idx + 1]),
    })),
    getCoachNoteForPly: (ply) => state.coachNotes[normalizeFen(state.fens[ply])] || '',
    getUserNoteForPly: (ply) => state.notes[normalizeFen(state.fens[ply])] || '',
    getClassificationForPly: (ply) => state.classifications[ply] || null,
  });
}

async function copyAnnotatedPgn() {
  const text = buildCurrentAnnotatedPgn();
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error('Clipboard unavailable');
    }
    showToast('Annotated PGN copied');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast('Annotated PGN copied');
    } catch {
      showToast('Copy failed — use Download .pgn');
    }
    document.body.removeChild(ta);
  }
}

function downloadAnnotatedPgn() {
  const text = buildCurrentAnnotatedPgn();
  const blob = new Blob([text], { type: 'application/x-chess-pgn;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const white = (state.headers.White || 'game').replace(/[^a-z0-9]/gi, '_').toLowerCase();
  a.href = url;
  a.download = `cheai_${white}.pgn`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('Downloaded annotated PGN');
}

async function copyActiveFen() {
  const fen = getActiveFen();
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(fen);
      showToast('FEN copied');
      return;
    }
    throw new Error('Clipboard unavailable');
  } catch {
    showToast(fen);
  }
}

function resetToStartingBoard() {
  stopScan();
  state.headers = {};
  state.fens = [new Chess().fen()];
  state.moves = [];
  state.ply = 0;
  state.scratch.active = false;
  state.scratch.moves = [];
  state.classifications = {};
  savePgn('');
  savePly(0);
  el.pgnInput.value = '';
  el.pgnError.hidden = true;
  boardView.clearSelection();
  boardView.hidePromotionPicker();
  renderAll();
  scheduleEvaluation();
  showToast('Board reset');
}

// ---------- Event Listeners ----------
function bindEvents() {
  // Navigation & Board Controls
  el.btnFirst.addEventListener('click', () => goToPly(0));
  el.btnPrev.addEventListener('click', () => {
    if (state.scratch.active) {
      if (state.scratch.moves.length > 1) {
        state.scratch.moves.pop();
        renderAll();
        scheduleEvaluation();
      } else {
        exitScratchMode();
      }
      return;
    }
    goToPly(state.ply - 1);
  });
  el.btnNext.addEventListener('click', () => {
    if (!state.scratch.active) goToPly(state.ply + 1);
  });
  el.btnLast.addEventListener('click', () => {
    if (!state.scratch.active) goToPly(state.moves.length);
  });
  el.btnFlip.addEventListener('click', () => {
    state.flipped = !state.flipped;
    saveFlipped(state.flipped);
    renderPlayerStrips();
    boardView.render();
    renderEvalAndVariations();
  });
  el.btnToggleArrows.addEventListener('click', () => {
    state.showArrows = !state.showArrows;
    saveShowArrows(state.showArrows);
    renderHeader();
    boardView.renderArrows();
  });
  el.btnReeval.addEventListener('click', () => {
    scheduleEvaluation(true);
  });
  el.btnToggleSound.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    saveSoundEnabled(state.soundEnabled);
    renderHeader();
    if (state.soundEnabled) playMoveSound({});
  });
  el.btnBackToGame.addEventListener('click', exitScratchMode);

  el.evalGraph.addEventListener('click', (e) => {
    if (state.moves.length === 0) return;
    const rect = el.evalGraph.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetPly = Math.round(ratio * (state.fens.length - 1));
    goToPly(targetPly, { silent: true });
  });

  // Scan Game
  el.btnScanGame.addEventListener('click', startFullGameScan);
  el.btnStopScan.addEventListener('click', stopScan);

  // Keyboard Navigation
  document.addEventListener('keydown', (e) => {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      el.btnPrev.click();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      el.btnNext.click();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      goToPly(0);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      goToPly(state.moves.length);
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      el.btnFlip.click();
    } else if (e.key === 'Escape' && state.scratch.active) {
      exitScratchMode();
    }
  });

  // Tabs
  el.tabBtnAnalysis.addEventListener('click', () => switchTab('analysis'));
  el.tabBtnNotes.addEventListener('click', () => switchTab('notes'));
  el.tabBtnKeys.addEventListener('click', () => switchTab('keys'));

  // Analysis Tab
  el.btnExplain.addEventListener('click', handleExplainMove);
  el.systemPromptInput.addEventListener('input', () => {
    state.settings.systemPrompt = el.systemPromptInput.value;
    saveSettings(state.settings);
    el.promptSaveStatus.textContent = 'Saved';
  });
  el.btnResetPrompt.addEventListener('click', () => {
    state.settings.systemPrompt = DEFAULT_SYSTEM_PROMPT;
    el.systemPromptInput.value = DEFAULT_SYSTEM_PROMPT;
    saveSettings(state.settings);
    showToast('System prompt reset');
  });

  // Notes Tab (auto-save debounced)
  let noteSaveTimer = null;
  el.moveNoteInput.addEventListener('input', () => {
    const fenKey = normalizeFen(getActiveFen());
    const val = el.moveNoteInput.value;
    el.notesSaveStatus.textContent = 'Saving…';
    if (noteSaveTimer) clearTimeout(noteSaveTimer);
    noteSaveTimer = setTimeout(() => {
      if (val.trim()) state.notes[fenKey] = val;
      else delete state.notes[fenKey];
      saveNotes(state.notes);
      el.notesSaveStatus.textContent = 'Saved locally';
      renderMoveList();
      const count = Object.values(state.notes).filter((v) => String(v || '').trim()).length;
      el.notesCountMeta.textContent = `${count} annotated ${count === 1 ? 'position' : 'positions'}`;
    }, 220);
  });
  el.btnClearNote.addEventListener('click', () => {
    const fenKey = normalizeFen(getActiveFen());
    delete state.notes[fenKey];
    saveNotes(state.notes);
    el.moveNoteInput.value = '';
    el.notesSaveStatus.textContent = 'Cleared';
    renderMoveList();
    renderTabsContent();
  });

  // API Keys / Settings Tab
  const setProvider = (provider) => {
    state.settings.provider = provider;
    saveSettings(state.settings);
    renderSettingsControls();
    renderTabsContent();
  };
  el.providerGemini.addEventListener('click', () => setProvider('gemini'));
  el.providerGroq.addEventListener('click', () => setProvider('groq'));

  el.geminiKeyInput.addEventListener('input', () => {
    state.settings.geminiKey = el.geminiKeyInput.value.trim();
    saveSettings(state.settings);
    renderTabsContent();
  });
  el.geminiModelInput.addEventListener('input', () => {
    state.settings.geminiModel = el.geminiModelInput.value.trim();
    saveSettings(state.settings);
  });
  el.btnToggleGeminiKey.addEventListener('click', () => {
    const masked = el.geminiKeyInput.type === 'password';
    el.geminiKeyInput.type = masked ? 'text' : 'password';
    el.btnToggleGeminiKey.textContent = masked ? 'Hide' : 'Show';
  });

  el.groqKeyInput.addEventListener('input', () => {
    state.settings.groqKey = el.groqKeyInput.value.trim();
    saveSettings(state.settings);
    renderTabsContent();
  });
  el.groqModelInput.addEventListener('input', () => {
    state.settings.groqModel = el.groqModelInput.value.trim();
    saveSettings(state.settings);
  });
  el.btnToggleGroqKey.addEventListener('click', () => {
    const masked = el.groqKeyInput.type === 'password';
    el.groqKeyInput.type = masked ? 'text' : 'password';
    el.btnToggleGroqKey.textContent = masked ? 'Hide' : 'Show';
  });

  el.engineDepthInput.addEventListener('input', () => {
    const depth = Number(el.engineDepthInput.value);
    state.settings.depth = depth;
    el.engineDepthValue.textContent = String(depth);
    saveSettings(state.settings);
  });

  el.btnClearKeys.addEventListener('click', () => {
    state.settings.geminiKey = '';
    state.settings.groqKey = '';
    saveSettings(state.settings);
    renderSettingsControls();
    renderTabsContent();
    showToast('Saved API keys cleared');
  });

  // PGN / FEN Load / File / Sample / Reset / Export
  el.btnLoadPgn.addEventListener('click', () => loadPgnGame(el.pgnInput.value, 0, true));
  el.btnOpenPgn.addEventListener('click', () => el.pgnFileInput.click());
  el.pgnFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      loadPgnGame(content, 0, true);
    } catch {
      showToast('Could not read file');
    } finally {
      e.target.value = '';
    }
  });
  el.btnSamplePgn.addEventListener('click', () => loadPgnGame(SAMPLE_PGN, 0, true));
  el.btnNewGame.addEventListener('click', resetToStartingBoard);
  el.btnCopyPgn.addEventListener('click', copyAnnotatedPgn);
  el.btnCopyFen.addEventListener('click', copyActiveFen);
  el.btnDownloadPgn.addEventListener('click', downloadAnnotatedPgn);
}

// ---------- Initialization ----------
function init() {
  initPwa({
    installBtn: el.btnInstallApp,
    iosModal: el.iosInstallModal,
    iosCloseBtn: el.btnCloseIosModal,
    offlineBanner: el.offlineBanner,
    onToast: showToast,
  });

  renderSettingsControls();
  bindEvents();

  const savedPgn = loadPgn();
  const savedPly = loadPly();
  if (savedPgn && savedPgn.trim()) {
    loadPgnGame(savedPgn, savedPly, false);
  } else {
    // Load the classic Opera Game on first launch so the board & move list feel alive immediately
    loadPgnGame(SAMPLE_PGN, 0, false);
  }
}

init();

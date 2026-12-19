// Interactive chessboard module with drag-and-drop, tap-to-move,
// subtle legal-move indicators, flip-aware coordinates, promotion picker,
// and red (#1) / grey (#2) SVG best-move arrows.

import { getPieceSvg } from './pieces.js';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function squareToGrid(square, flipped) {
  const fileIdx = FILES.indexOf(square[0]);
  const rankIdx = RANKS.indexOf(square[1]);
  if (fileIdx < 0 || rankIdx < 0) return null;
  return {
    col: flipped ? 7 - fileIdx : fileIdx,
    row: flipped ? 7 - rankIdx : rankIdx,
  };
}

function gridToSquare(col, row, flipped) {
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;
  const file = flipped ? FILES[7 - col] : FILES[col];
  const rank = flipped ? RANKS[7 - row] : RANKS[row];
  return `${file}${rank}`;
}

function findCheckedKingSquare(chess) {
  if (!chess.inCheck()) return null;
  const turn = chess.turn();
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (piece && piece.type === 'k' && piece.color === turn) {
        return piece.square;
      }
    }
  }
  return null;
}

export class BoardView {
  constructor(elements, callbacks) {
    this.stage = elements.stage;
    this.boardEl = elements.board;
    this.arrowGroup = elements.arrowGroup;
    this.promoOverlay = elements.promoOverlay;
    this.promoChoices = elements.promoChoices;
    this.cancelPromoBtn = elements.cancelPromoBtn;

    this.callbacks = callbacks; // { getChess, getLastMove, isFlipped, getArrows, onMoveAttempt }

    this.selectedSquare = null;
    this.legalTargets = new Map(); // square -> { isCapture, isPromotion }
    this.pendingPromotion = null;
    this.dragState = null;

    this.squareEls = new Map();
    this.bindEvents();
  }

  bindEvents() {
    this.stage.addEventListener('pointerdown', (e) => this.handlePointerDown(e));
    window.addEventListener('pointermove', (e) => this.handlePointerMove(e));
    window.addEventListener('pointerup', (e) => this.handlePointerUp(e));
    window.addEventListener('pointercancel', () => this.clearDrag());

    this.cancelPromoBtn.addEventListener('click', () => {
      this.hidePromotionPicker();
    });
  }

  clearSelection() {
    this.selectedSquare = null;
    this.legalTargets.clear();
  }

  hidePromotionPicker() {
    this.pendingPromotion = null;
    this.promoOverlay.hidden = true;
    this.promoChoices.innerHTML = '';
  }

  showPromotionPicker(from, to, color) {
    this.pendingPromotion = { from, to };
    this.promoChoices.innerHTML = '';
    const pieces = ['q', 'r', 'b', 'n'];
    for (const p of pieces) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-btn';
      btn.setAttribute('aria-label', `Promote to ${p.toUpperCase()}`);
      btn.innerHTML = getPieceSvg(color, p);
      btn.addEventListener('click', () => {
        const move = this.pendingPromotion;
        this.hidePromotionPicker();
        if (move) {
          this.clearSelection();
          this.callbacks.onMoveAttempt(move.from, move.to, p);
        }
      });
      this.promoChoices.appendChild(btn);
    }
    this.promoOverlay.hidden = false;
  }

  selectSquare(square) {
    const chess = this.callbacks.getChess();
    const piece = chess.get(square);
    if (!piece || piece.color !== chess.turn()) {
      this.clearSelection();
      this.render();
      return false;
    }

    this.selectedSquare = square;
    this.legalTargets.clear();
    const moves = chess.moves({ square, verbose: true });
    for (const m of moves) {
      const existing = this.legalTargets.get(m.to);
      this.legalTargets.set(m.to, {
        isCapture: Boolean(m.captured) || m.flags.includes('e') || existing?.isCapture,
        isPromotion: Boolean(m.promotion) || existing?.isPromotion,
      });
    }
    this.render();
    return true;
  }

  getSquareFromPoint(clientX, clientY) {
    const rect = this.boardEl.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
    const col = Math.floor((x / rect.width) * 8);
    const row = Math.floor((y / rect.height) * 8);
    return gridToSquare(col, row, this.callbacks.isFlipped());
  }

  tryMove(from, to) {
    const chess = this.callbacks.getChess();
    const moves = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (moves.length === 0) return false;

    const needsPromo = moves.some((m) => Boolean(m.promotion));
    if (needsPromo) {
      const piece = chess.get(from);
      this.showPromotionPicker(from, to, piece ? piece.color : chess.turn());
      return true;
    }

    this.clearSelection();
    this.callbacks.onMoveAttempt(from, to);
    return true;
  }

  handlePointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!this.promoOverlay.hidden) return;

    const square = this.getSquareFromPoint(e.clientX, e.clientY);
    if (!square) return;

    const chess = this.callbacks.getChess();
    const piece = chess.get(square);

    // If a piece is already selected and user taps a legal target square, execute immediately
    if (this.selectedSquare && this.selectedSquare !== square && this.legalTargets.has(square)) {
      e.preventDefault();
      this.tryMove(this.selectedSquare, square);
      return;
    }

    // If tapping own piece, select & begin potential drag
    if (piece && piece.color === chess.turn()) {
      e.preventDefault();
      const wasSameSelected = this.selectedSquare === square;
      this.selectSquare(square);

      this.dragState = {
        pointerId: e.pointerId,
        from: square,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        wasSameSelected,
        ghost: null,
        overSquare: null,
        color: piece.color,
        type: piece.type,
      };
      return;
    }

    // Tapping empty or opponent non-legal square clears selection
    if (this.selectedSquare) {
      this.clearSelection();
      this.render();
    }
  }

  handlePointerMove(e) {
    const drag = this.dragState;
    if (!drag || e.pointerId !== drag.pointerId) return;

    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    if (!drag.active && dist >= 6) {
      drag.active = true;
      const ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.innerHTML = getPieceSvg(drag.color, drag.type);
      document.body.appendChild(ghost);
      drag.ghost = ghost;

      const srcEl = this.squareEls.get(drag.from);
      if (srcEl) srcEl.classList.add('is-drag-source');
    }

    if (drag.active && drag.ghost) {
      drag.ghost.style.left = `${e.clientX}px`;
      drag.ghost.style.top = `${e.clientY}px`;

      const overSq = this.getSquareFromPoint(e.clientX, e.clientY);
      if (overSq !== drag.overSquare) {
        if (drag.overSquare && this.squareEls.has(drag.overSquare)) {
          this.squareEls.get(drag.overSquare).classList.remove('is-drag-over');
        }
        if (overSq && this.squareEls.has(overSq) && this.legalTargets.has(overSq)) {
          this.squareEls.get(overSq).classList.add('is-drag-over');
        }
        drag.overSquare = overSq;
      }
    }
  }

  handlePointerUp(e) {
    const drag = this.dragState;
    if (!drag || e.pointerId !== drag.pointerId) return;

    const { from, active, wasSameSelected } = drag;
    const dropSquare = this.getSquareFromPoint(e.clientX, e.clientY);
    this.clearDrag();

    if (active) {
      if (dropSquare && dropSquare !== from && this.legalTargets.has(dropSquare)) {
        this.tryMove(from, dropSquare);
      } else {
        this.render();
      }
      return;
    }

    // Plain tap on already-selected piece toggles selection off
    if (wasSameSelected) {
      this.clearSelection();
      this.render();
    }
  }

  clearDrag() {
    if (!this.dragState) return;
    const { ghost, from, overSquare } = this.dragState;
    if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
    const srcEl = this.squareEls.get(from);
    if (srcEl) srcEl.classList.remove('is-drag-source');
    if (overSquare && this.squareEls.has(overSquare)) {
      this.squareEls.get(overSquare).classList.remove('is-drag-over');
    }
    this.dragState = null;
  }

  render() {
    const chess = this.callbacks.getChess();
    const flipped = this.callbacks.isFlipped();
    const lastMove = this.callbacks.getLastMove();
    const checkedSquare = findCheckedKingSquare(chess);
    const board = chess.board();

    this.boardEl.innerHTML = '';
    this.squareEls.clear();

    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const boardRow = flipped ? 7 - row : row;
        const boardCol = flipped ? 7 - col : col;
        const squareName = `${FILES[boardCol]}${RANKS[boardRow]}`;
        const isLight = (boardRow + boardCol) % 2 === 0;
        const piece = board[boardRow][boardCol];

        const sqEl = document.createElement('div');
        sqEl.className = `square ${isLight ? 'is-light' : 'is-dark'}`;
        sqEl.dataset.square = squareName;
        sqEl.setAttribute('role', 'gridcell');
        sqEl.setAttribute(
          'aria-label',
          piece
            ? `${squareName} ${piece.color === 'w' ? 'White' : 'Black'} ${piece.type.toUpperCase()}`
            : squareName
        );

        if (lastMove && (lastMove.from === squareName || lastMove.to === squareName)) {
          sqEl.classList.add('is-last');
        }
        if (this.selectedSquare === squareName) {
          sqEl.classList.add('is-selected');
        }
        if (checkedSquare === squareName) {
          sqEl.classList.add('is-check');
        }

        // Edge coordinates
        if (col === 0) {
          const rankEl = document.createElement('span');
          rankEl.className = 'coord coord-rank';
          rankEl.textContent = RANKS[boardRow];
          sqEl.appendChild(rankEl);
        }
        if (row === 7) {
          const fileEl = document.createElement('span');
          fileEl.className = 'coord coord-file';
          fileEl.textContent = FILES[boardCol];
          sqEl.appendChild(fileEl);
        }

        // Piece SVG
        if (piece) {
          const pieceWrap = document.createElement('div');
          pieceWrap.className = 'piece';
          pieceWrap.innerHTML = getPieceSvg(piece.color, piece.type);
          sqEl.appendChild(pieceWrap);
        }

        // Subtle legal-move dot or capture ring
        const target = this.legalTargets.get(squareName);
        if (target) {
          const marker = document.createElement('span');
          marker.className = target.isCapture ? 'legal-ring' : 'legal-dot';
          marker.setAttribute('aria-hidden', 'true');
          sqEl.appendChild(marker);
        }

        this.boardEl.appendChild(sqEl);
        this.squareEls.set(squareName, sqEl);
      }
    }

    this.renderArrows();
  }

  renderArrows() {
    this.arrowGroup.innerHTML = '';
    const arrows = this.callbacks.getArrows();
    if (!arrows || arrows.length === 0) return;

    const flipped = this.callbacks.isFlipped();
    // Draw secondary arrow first so primary red arrow stays clearly on top
    const ordered = [...arrows].reverse();

    for (const arrow of ordered) {
      if (!arrow.from || !arrow.to || arrow.from === arrow.to) continue;
      const start = squareToGrid(arrow.from, flipped);
      const end = squareToGrid(arrow.to, flipped);
      if (!start || !end) continue;

      const x1 = start.col * 100 + 50;
      const y1 = start.row * 100 + 50;
      const x2 = end.col * 100 + 50;
      const y2 = end.row * 100 + 50;

      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;

      // Trim start slightly inside piece & end so arrowhead lands cleanly
      const startTrim = 20;
      const endTrim = 26;
      const ux = dx / len;
      const uy = dy / len;

      const sx = x1 + ux * startTrim;
      const sy = y1 + uy * startTrim;
      const ex = x2 - ux * endTrim;
      const ey = y2 - uy * endTrim;

      const isBest = arrow.rank === 1;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', sx.toFixed(1));
      line.setAttribute('y1', sy.toFixed(1));
      line.setAttribute('x2', ex.toFixed(1));
      line.setAttribute('y2', ey.toFixed(1));
      line.setAttribute('stroke', isBest ? '#e04848' : '#9ca3af');
      line.setAttribute('stroke-width', isBest ? '14' : '11');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-opacity', isBest ? '0.88' : '0.72');
      line.setAttribute('marker-end', isBest ? 'url(#arrowhead-best)' : 'url(#arrowhead-second)');
      this.arrowGroup.appendChild(line);
    }
  }
}

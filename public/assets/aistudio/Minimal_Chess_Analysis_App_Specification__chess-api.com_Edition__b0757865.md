# Minimal Local-First Chess Analysis App Specification (`chess-api.com` Edition)

## 1. Overview
A single-file, zero-build-step chess analysis web app designed for personal use on **OnePlus 11R 5G (Android portrait)** and **Linux laptop (i3 tiling desktop)**. It pairs **chess-api.com** (remote Stockfish 19 REST API) for exact engine truth with a **BYO API Key LLM** (Gemini or Groq) for concise, grounded natural-language move explanations.

---

## 2. Core Constraints & Hard Exclusions
- **Single self-contained file:** `index.html` (no bundler, no backend server, no `.wasm` binary, no Web Workers).
- **Online-only:** Relies on `chess-api.com` for evaluations and Gemini/Groq for move explanations.
- **No free chat (v1):** Strictly a manual, low-token 3-line explanation per move.
- **No nested variation tree:** Replaced by a lightweight **Scratch Mode** for "what if" exploration.
- **No multi-game library:** Only the current game is auto-saved in `localStorage`.
- **UI exclusions:** No light/dark toggle, no rounded corners (`border-radius: 0`), no shadows, no animations, no legal-move dots, no board arrows, no sound effects, no move timers, no accuracy percentages, no opening explorer tables.

---

## 3. Architecture & Stack
| Layer | Choice | Reason |
| :--- | :--- | :--- |
| **App Container** | Single `index.html` (HTML + CSS + Vanilla JS) | Zero build step; works cleanly via `file://` or any static host |
| **Chess Logic** | `chess.js` (via CDN) | Legal moves, FEN/PGN parsing, SAN formatting |
| **Board UI** | `Chessground` or minimal flat SVG board (via CDN) | Supports drag-and-drop + tap-to-move; crisp `cburnett` pieces |
| **Chess Engine** | `POST https://chess-api.com/v1` (Stockfish 19) | Zero local CPU/Worker setup; evaluates any position (not just cached openings) |
| **Opening Context** | Compact embedded JSON dictionary (`lichess-org/chess-openings` subset) | Instant opening name injection into LLM prompt |
| **AI Coach** | BYO API Key (`localStorage`) — **Gemini** or **Groq** | Manual, low-token plain-English coaching grounded strictly in engine data |
| **Persistence** | `localStorage` | Stores active PGN, cached evals for that game, API keys, provider choice, and custom prompt |

---

## 4. Visual Design System (Kindle-Inspired)
- **Background:** `#FFFFFF` (primary) / `#F5F5F5` (subtle panel separation if needed)
- **Foreground / Borders:** `#000000` (1px solid crisp borders, `0px` border-radius)
- **Single Accent Color:** `#722F37` (wine red) — strictly for:
  - Active move highlight in move list
  - Blunder (`??`) / Mistake (`?`) / Inaccuracy (`?!`) flags
  - Primary action states (`Explain`, `Scan Game`)
- **Responsive Layout:**
  - **Phone Portrait:** Stacked vertical (Eval readout + Board → Controls → Move List → Coach Panel → Prompt Drawer)
  - **Desktop / i3 Tiling:** Two-column grid (Left: Board + numeric eval + nav buttons; Right: Tabs/panels for Move List, Engine Line, and AI Coach)
- **Evaluation Display:** Plain numeric text readout above/beside the board (e.g., `+1.20`, `-3.45`, `#M3`). No graphical vertical eval bar.

---

## 5. Engine Integration (`chess-api.com`)

### Endpoint & Request
- **URL:** `POST https://chess-api.com/v1`
- **Headers:** `Content-Type: application/json`
- **Request Body:**
  ```json
  {
    "fen": "<CURRENT_FEN>",
    "depth": 12
  }
  ```
  *(Depth 12 returns ~2350 Elo analysis quickly; bump to 16–18 for deep single-position re-checks.)*

### Key Response Fields Used
- `eval` — Numeric evaluation (negative = Black winning).
- `winChance` — Already computed using the exact **Lichess sigmoid formula** (`50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)`).
- `mate` — Forced mate move count (negative = Black mating).
- `san` — Best move in Standard Algebraic Notation (e.g., `"Nf3"`, `"b8=Q+"`).
- `continuationArr` — Array of best-line follow-up moves in UCI notation (e.g., `["a6b8","d7b7","b4c5"]`). Convert to SAN via `chess.js` for display.
- `text` — Engine's built-in summary string.

### Full-Game Scan & Move Classification
- **Zero AI tokens:** Loops sequentially through every half-move in the loaded PGN with a small delay between requests (to stay polite with rate limits).
- **Caching:** Stores results per FEN in memory + `localStorage` so re-visiting moves doesn't re-hit the API.
- **Lichess-Style Thresholds (using `winChance` drop from move *n-1* to *n*):**
  - `winChance` drop ≥ 20% → **`??` Blunder** (highlighted in `#722F37`)
  - `winChance` drop ≥ 10% → **`?` Mistake**
  - `winChance` drop ≥ 5% → **`?!` Inaccuracy**

---

## 6. Game Flow & Controls
1. **PGN Input:** `<textarea>` + `Load PGN` button.
2. **Navigation:** `|<` (Start), `<` (Prev), `>` (Next), `>|` (End), plus clickable moves in the move list.
3. **Scratch Mode:** Playing any legal move on the board enters Scratch Mode (shows a sharp banner: `SCRATCH MODE — [Back to Game]`). Explore freely without altering the main line; tap `Back to Game` to snap straight back to the exact main-line ply.
4. **Export Annotated PGN:** Downloads/copies the PGN with `{[eval] ...}` and AI coach notes embedded as standard PGN `{comments}`.

---

## 7. AI Coach (BYO API Key — Strictly Manual)
- **Trigger:** Only fires when the user explicitly taps **`Explain This Move`**.
- **Provider Toggle:** Switch cleanly between **Gemini Free API** and **Groq API** inside a collapsed `Settings` drawer.
- **Default System Prompt (Editable in `View / Edit Prompt` drawer):**
  ```text
  You are a concise, blunt chess coach. Explain why the played move is good or bad using ONLY the provided Stockfish data and opening context. Do NOT invent moves, threats, or lines not supported by the continuation.

  Respond in this exact 3-part format:
  - What went wrong: (1 sentence)
  - Threat / punishment: (exact SAN line from Stockfish)
  - Better plan: (1–2 sentences)
  ```
- **Context Payload Sent:**
  - Opening name (if matched)
  - Move played vs. Stockfish best move (`san`)
  - Eval swing (`evalBefore` → `evalAfter`) and `winChance` drop
  - Forced mate indicator (if present)
  - Converted SAN continuation line from `continuationArr`

---

## 8. Minimal Build Milestones
1. **M1 — Board & PGN Shell:** Single `index.html`, Kindle CSS theme, `chess.js` + board UI, PGN paste box, prev/next buttons, and `localStorage` auto-save.
2. **M2 — Scratch Mode:** Branch off the main line on move input, display `Back to Game` reset control.
3. **M3 — `chess-api.com` Engine & Full-Game Scan:** Single-position eval, sequential scan queue, `winChance` drop classifier (`?!`, `?`, `??`), and SAN continuation line display.
4. **M4 — AI Coach & Prompt Drawer:** Settings drawer (Gemini/Groq key + toggle), `View / Edit Prompt` `<details>` block, manual `Explain` button, and 3-line response renderer.
5. **M5 — Annotated PGN Export:** Inject engine evals and saved coach notes into `{comments}` on export.
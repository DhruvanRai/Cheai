import express from 'express';
import { createServer as createHttpServer } from 'http';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;

function cpToWinChance(cp: number): number {
  const clamped = Math.max(-2000, Math.min(2000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

function normalizeLichessPv(pv: any, depth: number) {
  const movesStr = typeof pv?.moves === 'string' ? pv.moves.trim() : '';
  const pvUci = movesStr ? movesStr.split(/\s+/) : [];
  const bestUci = pvUci[0] || '';
  if (bestUci.length < 4) return null;

  const mate = typeof pv?.mate === 'number' && pv.mate !== 0 ? Number(pv.mate) : null;
  const cp = typeof pv?.cp === 'number' ? Number(pv.cp) : null;
  const evalNum = mate !== null ? null : cp !== null ? cp / 100 : 0;
  const winChance =
    mate !== null
      ? mate > 0
        ? 100
        : 0
      : cpToWinChance(cp !== null ? cp : 0);

  return {
    type: 'move',
    eval: evalNum,
    centipawns: cp !== null ? String(cp) : null,
    depth: Number(depth) || 20,
    mate,
    winChance,
    san: bestUci,
    move: bestUci,
    from: bestUci.slice(0, 2),
    to: bestUci.slice(2, 4),
    promotion: bestUci.length > 4 ? bestUci[4] : '',
    continuationArr: pvUci,
  };
}

function normalizeChessApiLine(raw: any) {
  if (!raw || raw.type === 'error') return null;
  const from = raw.from || (typeof raw.move === 'string' ? raw.move.slice(0, 2) : '');
  const to = raw.to || (typeof raw.move === 'string' ? raw.move.slice(2, 4) : '');
  if (!from || !to) return null;

  const uci = raw.move || `${from}${to}${raw.promotion || ''}`;
  const mate =
    raw.mate !== null && raw.mate !== undefined && Number(raw.mate) !== 0
      ? Number(raw.mate)
      : null;
  const evalNum =
    mate !== null
      ? null
      : typeof raw.eval === 'number'
        ? raw.eval
        : typeof raw.centipawns === 'string' || typeof raw.centipawns === 'number'
          ? Number(raw.centipawns) / 100
          : 0;

  return {
    type: 'move',
    eval: evalNum,
    centipawns: evalNum !== null ? String(Math.round(evalNum * 100)) : null,
    depth: Number(raw.depth) || 12,
    mate,
    winChance:
      typeof raw.winChance === 'number'
        ? raw.winChance
        : mate !== null
          ? mate > 0
            ? 100
            : 0
          : cpToWinChance((evalNum ?? 0) * 100),
    san: raw.san || uci,
    move: uci,
    from,
    to,
    promotion: uci.length > 4 ? uci[4] : '',
    continuationArr: Array.isArray(raw.continuationArr) ? raw.continuationArr : [uci],
  };
}

async function queryLichessCloudEval(fen: string, multiPv: number) {
  const url = `https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=${multiPv}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return null;

  const rawText = await res.text();
  let data: any;
  try {
    data = JSON.parse(rawText);
  } catch {
    return null;
  }

  if (!data || !Array.isArray(data.pvs) || data.pvs.length === 0) {
    return null;
  }

  const depth = Number(data.depth) || 20;
  const lines = data.pvs
    .slice(0, multiPv)
    .map((pv: any) => normalizeLichessPv(pv, depth))
    .filter(Boolean);

  return lines.length > 0 ? lines : null;
}

async function postChessApi(body: Record<string, any>) {
  const res = await fetch('https://chess-api.com/v1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return null;
  const rawText = await res.text();
  try {
    const data = JSON.parse(rawText);
    return normalizeChessApiLine(data);
  } catch {
    return null;
  }
}

async function queryChessApiTopTwo(fen: string, depth: number, multiPv: number, legalUcis: string[]) {
  const clampedDepth = Math.max(8, Math.min(16, Number(depth) || 12));
  const first = await postChessApi({
    fen,
    depth: clampedDepth,
    maxThinkingTime: 90,
  });
  if (!first) return null;

  const lines = [first];
  if (multiPv >= 2 && legalUcis.length >= 2) {
    const altUcis = legalUcis.filter((u) => u !== first.move);
    if (altUcis.length > 0) {
      const second = await postChessApi({
        fen,
        depth: Math.min(clampedDepth, 12),
        maxThinkingTime: 70,
        searchmoves: altUcis.join(' '),
      });
      if (second && second.move !== first.move) {
        lines.push(second);
      }
    }
  }
  return lines;
}

async function startServer() {
  const app = express();
  const httpServer = createHttpServer(app);
  app.use(express.json({ limit: '1mb' }));

  // 3-tier engine proxy: Lichess Cloud Eval (MultiPV=2) -> chess-api.com -> client local search
  app.post('/api/engine', async (req, res) => {
    try {
      const { fen, depth = 12, multiPv = 2, legalUcis = [] } = req.body || {};
      if (!fen) {
        return res.status(400).json({ type: 'error', text: 'Missing FEN string' });
      }

      // Tier 1: Lichess Cloud Eval (fast high-depth MultiPV cache)
      try {
        const cloudLines = await queryLichessCloudEval(fen, Math.min(5, Math.max(1, Number(multiPv) || 2)));
        if (cloudLines && cloudLines.length > 0) {
          return res.json({ source: 'Cloud', lines: cloudLines });
        }
      } catch {
        // Proceed to Tier 2
      }

      // Tier 2: chess-api.com (live Stockfish calculation for uncached positions)
      try {
        const stockfishLines = await queryChessApiTopTwo(
          fen,
          Number(depth) || 12,
          Number(multiPv) || 2,
          Array.isArray(legalUcis) ? legalUcis : []
        );
        if (stockfishLines && stockfishLines.length > 0) {
          return res.json({ source: 'Stockfish', lines: stockfishLines });
        }
      } catch {
        // Proceed to Tier 3 client local tactical search
      }

      return res.json({ source: 'Local', lines: [] });
    } catch (err: any) {
      console.error('Engine proxy error:', err);
      return res.json({ source: 'Local', lines: [] });
    }
  });

  // Server-side Gemini API route for AI coach explanations
  app.post('/api/ai/explain', async (req, res) => {
    try {
      const { userPayload, systemPrompt } = req.body || {};
      if (!userPayload) {
        return res.status(400).json({ error: 'Missing userPayload' });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'Built-in Gemini API key is not configured in Settings > Secrets.',
        });
      }

      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: userPayload,
        system_instruction: systemPrompt || 'You are a concise, blunt chess coach.',
        store: false,
      });

      const text = interaction.output_text?.trim() || '';
      if (!text) {
        return res.status(502).json({ error: 'Gemini returned an empty response. Try again.' });
      }
      return res.json({ text });
    } catch (err: any) {
      console.error('AI coach server error:', err);
      return res.status(500).json({ error: err?.message || 'AI generation failed' });
    }
  });

  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const prodPath = path.resolve(__dirname, 'dist', '.well-known', 'assetlinks.json');
    const devPath = path.resolve(__dirname, 'public', '.well-known', 'assetlinks.json');
    res.type('application/json');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(isProduction ? prodPath : devPath);
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist'), { dotfiles: 'allow' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  httpServer.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

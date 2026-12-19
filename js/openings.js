// Compact embedded opening dictionary keyed by move-sequence SAN prefix
// derived from standard ECO classifications (lichess-org/chess-openings subset).

const OPENINGS = [
  ['e4', "B00 King's Pawn Game"],
  ['e4 e5', "C20 Open Game"],
  ['e4 e5 Nf3', "C40 King's Knight Opening"],
  ['e4 e5 Nf3 Nc6', "C44 King's Pawn Game"],
  ['e4 e5 Nf3 Nc6 Bb5', "C60 Ruy Lopez"],
  ['e4 e5 Nf3 Nc6 Bb5 a6', "C68 Ruy Lopez: Morphy Defense"],
  ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6', "C78 Ruy Lopez: Closed"],
  ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O', "C84 Ruy Lopez: Closed"],
  ['e4 e5 Nf3 Nc6 Bb5 a6 Bxc6', "C68 Ruy Lopez: Exchange Variation"],
  ['e4 e5 Nf3 Nc6 Bb5 Nf6', "C65 Ruy Lopez: Berlin Defense"],
  ['e4 e5 Nf3 Nc6 Bc4', "C50 Italian Game"],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5', "C53 Giuoco Piano"],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5 c3', "C53 Giuoco Piano: Classical"],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4', "C54 Giuoco Piano: Main Line"],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5 d3', "C50 Giuoco Pianissimo"],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5 b4', "C51 Evans Gambit"],
  ['e4 e5 Nf3 Nc6 Bc4 Nf6', "C55 Two Knights Defense"],
  ['e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5', "C57 Two Knights Defense: Knight Attack"],
  ['e4 e5 Nf3 Nc6 d4', "C44 Scotch Game"],
  ['e4 e5 Nf3 Nc6 d4 exd4 Nxd4', "C45 Scotch Game"],
  ['e4 e5 Nf3 Nc6 Nc3', "C46 Three Knights Opening"],
  ['e4 e5 Nf3 Nc6 Nc3 Nf6', "C47 Four Knights Game"],
  ['e4 e5 Nf3 Nf6', "C42 Petrov Defense"],
  ['e4 e5 Nf3 d6', "C41 Philidor Defense"],
  ['e4 e5 f4', "C30 King's Gambit"],
  ['e4 e5 Nc3', "C25 Vienna Game"],
  ['e4 e5 Bc4', "C23 Bishop's Opening"],
  ['e4 c5', "B20 Sicilian Defense"],
  ['e4 c5 Nf3', "B27 Sicilian Defense"],
  ['e4 c5 Nf3 d6', "B50 Sicilian Defense"],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3', "B54 Sicilian Defense: Open"],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', "B90 Sicilian Defense: Najdorf Variation"],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6', "B70 Sicilian Defense: Dragon Variation"],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6', "B80 Sicilian Defense: Scheveningen Variation"],
  ['e4 c5 Nf3 Nc6', "B30 Sicilian Defense: Old Sicilian"],
  ['e4 c5 Nf3 Nc6 d4 cxd4 Nxd4', "B32 Sicilian Defense: Open"],
  ['e4 c5 Nf3 Nc6 Bb5', "B30 Sicilian Defense: Rossolimo Variation"],
  ['e4 c5 Nf3 e6', "B40 Sicilian Defense: French Variation"],
  ['e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6', "B44 Sicilian Defense: Taimanov Variation"],
  ['e4 c5 c3', "B22 Sicilian Defense: Alapin Variation"],
  ['e4 c5 Nc3', "B23 Sicilian Defense: Closed"],
  ['e4 c5 d4 cxd4 c3', "B21 Sicilian Defense: Smith-Morra Gambit"],
  ['e4 e6', "C00 French Defense"],
  ['e4 e6 d4 d5', "C01 French Defense"],
  ['e4 e6 d4 d5 Nc3', "C10 French Defense: Paulsen Variation"],
  ['e4 e6 d4 d5 Nc3 Nf6', "C11 French Defense: Classical Variation"],
  ['e4 e6 d4 d5 Nc3 Bb4', "C15 French Defense: Winawer Variation"],
  ['e4 e6 d4 d5 Nd2', "C03 French Defense: Tarrasch Variation"],
  ['e4 e6 d4 d5 e5', "C02 French Defense: Advance Variation"],
  ['e4 e6 d4 d5 exd5', "C01 French Defense: Exchange Variation"],
  ['e4 c6', "B10 Caro-Kann Defense"],
  ['e4 c6 d4 d5', "B12 Caro-Kann Defense"],
  ['e4 c6 d4 d5 Nc3', "B15 Caro-Kann Defense"],
  ['e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5', "B18 Caro-Kann Defense: Classical Variation"],
  ['e4 c6 d4 d5 e5', "B12 Caro-Kann Defense: Advance Variation"],
  ['e4 c6 d4 d5 exd5', "B13 Caro-Kann Defense: Exchange Variation"],
  ['e4 d5', "B01 Scandinavian Defense"],
  ['e4 d6', "B07 Pirc Defense"],
  ['e4 d6 d4 Nf6 Nc3 g6', "B07 Pirc Defense"],
  ['e4 g6', "B06 Modern Defense"],
  ['e4 Nf6', "B02 Alekhine Defense"],
  ['d4', "A40 Queen's Pawn Game"],
  ['d4 d5', "D00 Queen's Pawn Game"],
  ['d4 d5 c4', "D06 Queen's Gambit"],
  ['d4 d5 c4 e6', "D30 Queen's Gambit Declined"],
  ['d4 d5 c4 e6 Nc3 Nf6', "D35 Queen's Gambit Declined"],
  ['d4 d5 c4 e6 Nc3 Nf6 Bg5', "D50 Queen's Gambit Declined"],
  ['d4 d5 c4 c6', "D10 Slav Defense"],
  ['d4 d5 c4 c6 Nf3 Nf6 Nc3', "D15 Slav Defense"],
  ['d4 d5 c4 c6 Nf3 Nf6 Nc3 e6', "D43 Semi-Slav Defense"],
  ['d4 d5 c4 dxc4', "D20 Queen's Gambit Accepted"],
  ['d4 d5 Nf3 Nf6 Bf4', "D02 London System"],
  ['d4 d5 Bf4', "D00 London System"],
  ['d4 Nf6', "A45 Indian Defense"],
  ['d4 Nf6 c4', "A50 Indian Defense"],
  ['d4 Nf6 c4 e6', "E00 Indian Defense"],
  ['d4 Nf6 c4 e6 Nc3 Bb4', "E20 Nimzo-Indian Defense"],
  ['d4 Nf6 c4 e6 Nf3 b6', "E12 Queen's Indian Defense"],
  ['d4 Nf6 c4 e6 g3', "E01 Catalan Opening"],
  ['d4 Nf6 c4 g6', "E60 King's Indian Defense"],
  ['d4 Nf6 c4 g6 Nc3 Bg7', "E61 King's Indian Defense"],
  ['d4 Nf6 c4 g6 Nc3 Bg7 e4 d6', "E62 King's Indian Defense"],
  ['d4 Nf6 c4 g6 Nc3 d5', "D80 Grünfeld Defense"],
  ['d4 Nf6 c4 c5', "A56 Benoni Defense"],
  ['d4 f5', "A80 Dutch Defense"],
  ['c4', "A10 English Opening"],
  ['c4 e5', "A20 English Opening: Reversed Sicilian"],
  ['c4 c5', "A30 English Opening: Symmetrical Variation"],
  ['Nf3', "A04 Réti Opening"],
  ['Nf3 d5 c4', "A09 Réti Opening"],
  ['Nf3 d5 g3', "A07 King's Indian Attack"],
  ['f4', "A02 Bird Opening"],
  ['b3', "A01 Nimzo-Larsen Attack"],
];

const OPENING_MAP = new Map(OPENINGS);

/**
 * Finds the deepest matching opening name for a list of SAN moves.
 * @param {string[]} sanMoves
 * @returns {string}
 */
export function lookupOpening(sanMoves) {
  if (!sanMoves || sanMoves.length === 0) {
    return 'Starting Position';
  }
  const limit = Math.min(sanMoves.length, 16);
  for (let len = limit; len >= 1; len -= 1) {
    const key = sanMoves.slice(0, len).join(' ');
    const found = OPENING_MAP.get(key);
    if (found) return found;
  }
  return 'Unclassified Position';
}

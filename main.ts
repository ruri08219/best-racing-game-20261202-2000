// Cinder Loop Grand Prix — hand-in program (Node 22, standard library only).
//
// It stages the entry in the output directory the grader provides:
//   1. copy game/ and screenshots/ from beside this file,
//   2. write dossier.json with the kit's vendored library,
//   3. leave every output file at mode 0644 and byte-identical across runs.
//
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps, so a local run fails exactly where the gate would:
// at most 4 screenshots of 256 KiB, game/ at most 993 entries / 48 MiB,
// paths under game/ at most 1000 bytes, dossier text at most 160 KiB.
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function walkFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walkFiles(path));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

function stage() {
  mkdirSync(outDir, { recursive: true });
  cpSync(join(here, 'game'), join(outDir, 'game'), { recursive: true });
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });
  if (existsSync(join(here, 'screenshots'))) {
    cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
  }
  // Deterministic modes: cpSync keeps the source modes, but an output the
  // grader refuses for mode 0600 is not worth the risk — set 0644 outright.
  for (const file of walkFiles(outDir)) chmodSync(file, 0o644);
  writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, caps));
  chmodSync(join(outDir, 'dossier.json'), 0o644);
}

try {
  stage();
  const gameFiles = walkFiles(join(outDir, 'game')).length;
  const shotFiles = readdirSync(join(outDir, 'screenshots')).filter((n) => !n.startsWith('.'));
  console.log(`handed in: ${gameFiles} game files, ${shotFiles.length} screenshots, dossier.json`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}

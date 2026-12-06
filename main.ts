// Token Radar: the entrypoint for bounty token-radar-01.
//
// What this file does, in order:
//   1. Find the sealed snapshot (a file, or snapshot.json inside a directory).
//   2. Score every pre-token protocol with the radar-2 model in lib/model.ts.
//   3. Refuse to continue if the scored board breaks the gate's shape.
//   4. Write the ranked board and the dashboard's data, copy the static
//      dashboard and the screenshots into the output directory, and finish
//      by writing the dossier the judge rebuilds and compares byte for byte.
//
// The program never fetches anything and never writes outside the output
// directory it is given. Outside the grader, MAKEFUN_OUTPUT_DIR stands in
// for /output, so a local run looks like:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { boardIssue, buildRadar, dataScript, parseSnapshot } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

// Where this file lives, so the dashboard and screenshots can be found
// next to it no matter which directory the program is started from.
const repoRoot = fileURLToPath(new URL("./", import.meta.url));

// The dossier's text budget, in UTF-8 bytes. Only this cap shapes the
// dossier's bytes; the screenshot and dashboard caps below only refuse.
const DOSSIER_TEXT_BUDGET = 65_536;

// How many screenshots the dossier will accept, and how large each may be.
const SHOT_ALLOWANCE = { max: 4, max_bytes: 524_288 };

// A screenshot name the dossier accepts: a letter, digit or underscore
// first, then letters, digits, dots, underscores and dashes, at most 128.
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

// How many dashboard files the dossier will accept, and their total size.
const DASHBOARD_ALLOWANCE = { max_files: 400, max_bytes: 4_194_304 };

// Print a message to standard error and leave with the given status.
function abort(message: string, status: number): never {
  process.stderr.write(message + "\n");
  process.exit(status);
}

// The value after `--flag value`, or inside `--flag=value`, or a fallback
// when the flag is absent. The first spelling found on the command line wins.
function flagValue(flag: string, fallback: string): string {
  const argv = process.argv;
  const wanted = "--" + flag;
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i] as string;
    if (token === wanted && i + 1 < argv.length) {
      return argv[i + 1] as string;
    }
    if (token.startsWith(wanted + "=")) {
      return token.slice(wanted.length + 1);
    }
  }
  return fallback;
}

// Resolve the snapshot's location. A path ending in .json is the file
// itself; anything else is a directory holding snapshot.json.
function snapshotPath(): string {
  const given = flagValue("input", "/input");
  if (given.endsWith(".json")) {
    return given;
  }
  return path.join(given, "snapshot.json");
}

const snapshotFile = snapshotPath();
if (!fs.existsSync(snapshotFile)) {
  abort(
    "token radar: no snapshot at " +
      snapshotFile +
      ": pass --input <snapshot.json|directory> or mount the sealed /input",
    2,
  );
}

// The output directory: --output wins, then MAKEFUN_OUTPUT_DIR, then /output.
const outDir = flagValue("output", process.env.MAKEFUN_OUTPUT_DIR ?? "/output");

// Score the snapshot. buildRadar returns the ranked board and the data the
// dashboard reads; boardIssue returns a reason when the board breaks the
// gate, or null when the board is shaped the way the gate expects.
const snapshot = parseSnapshot(fs.readFileSync(snapshotFile, "utf8"));
const scored = buildRadar(snapshot);
const board = scored.board;
const radar = scored.radar;
const boardProblem = boardIssue(board, snapshot);
if (boardProblem !== null) {
  abort("token radar: the model wrote a board the gate refuses: " + boardProblem, 1);
}

// Write the board first: one JSON object, {"rows": [...]}, plus a newline.
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "board.json"), JSON.stringify({ rows: board }) + "\n");

// Write the dashboard's data beside it, from the same scored radar.
fs.writeFileSync(path.join(outDir, "data.js"), dataScript(radar));

// Copy every regular file out of one directory into another, skipping
// anything whose name starts with a dot, and report the names copied.
function copyDirectory(source: string, target: string): string[] {
  if (!fs.existsSync(source)) {
    return [];
  }
  fs.mkdirSync(target, { recursive: true });
  const copied: string[] = [];
  for (const entryName of fs.readdirSync(source)) {
    if (entryName.startsWith(".")) {
      continue;
    }
    const sourcePath = path.join(source, entryName);
    if (!fs.statSync(sourcePath).isFile()) {
      continue;
    }
    fs.copyFileSync(sourcePath, path.join(target, entryName));
    copied.push(entryName);
  }
  return copied;
}

// The static dashboard goes to output/dashboard, three files.
copyDirectory(path.join(repoRoot, "dashboard"), path.join(outDir, "dashboard"));

// The screenshots go to output/screenshots. The entry hands in three: the
// board, a detail view, and a filtered view, so fewer than three is an error.
const shotNames = copyDirectory(path.join(repoRoot, "screenshots"), path.join(outDir, "screenshots"));
if (shotNames.length < 3) {
  const plural = shotNames.length === 1 ? "" : "s";
  abort(
    "token radar: screenshots/ holds " +
      shotNames.length +
      " image" +
      plural +
      ": hand in 3, the board, a detail view and a filtered view",
    1,
  );
}
for (const shotName of shotNames) {
  if (!SHOT_NAME.test(shotName)) {
    abort(
      "token radar: screenshots/" +
        shotName +
        ": a name is letters, digits and . _ -, 1 to 128 characters",
      1,
    );
  }
}

// The dossier goes last, because the scorer rebuilds it from this output
// and compares the bytes: it must be written from exactly these files.
fs.writeFileSync(
  path.join(outDir, "dossier.json"),
  buildDossier(outDir, {
    text_max_bytes: DOSSIER_TEXT_BUDGET,
    screenshots: SHOT_ALLOWANCE,
    dashboard: DASHBOARD_ALLOWANCE,
  }),
);

// A short summary of what was scored and where it was written.
process.stdout.write(
  "token radar: " +
    snapshot.protocols.length +
    " protocols, " +
    snapshot.watchlist.length +
    " on the watchlist, " +
    board.length +
    " rows scored (" +
    radar.early_size +
    " early, " +
    radar.live_size +
    " live set aside)\n" +
    "token radar: wrote " +
    path.join(outDir, "board.json") +
    ", " +
    path.join(outDir, "data.js") +
    ", " +
    path.join(outDir, "dashboard") +
    " (3 files), " +
    path.join(outDir, "screenshots") +
    " (" +
    shotNames.length +
    " images) and " +
    path.join(outDir, "dossier.json") +
    "\n",
);

// Ember Ridge Rally -- the entrypoint handed to make.fun.
// Copies game/ and screenshots/ from this repository into the output
// directory and writes dossier.json there with buildDossier from the kit.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

mkdirSync(outputDir, { recursive: true });
rmSync(join(outputDir, "game"), { recursive: true, force: true });
rmSync(join(outputDir, "screenshots"), { recursive: true, force: true });
rmSync(join(outputDir, "dossier.json"), { force: true });

cpSync(join(root, "game"), join(outputDir, "game"), { recursive: true });
cpSync(join(root, "screenshots"), join(outputDir, "screenshots"), { recursive: true });

const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});

// The bytes must be a well-formed dossier before they are written out.
const parsed = JSON.parse(new TextDecoder().decode(dossier));
if (parsed.schema !== "makefun/dossier/v1") {
  throw new Error("buildDossier wrote a dossier with an unexpected schema");
}
const digest = createHash("sha256").update(dossier).digest("hex");

writeFileSync(join(outputDir, "dossier.json"), dossier);
console.log(`Wrote dossier.json (${dossier.length} bytes, sha256 ${digest}) to ${outputDir}`);

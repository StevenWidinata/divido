// Puts the on-device receipt reader's files in public/, so phones load them
// from this site instead of a CDN. Runs before `dev` and `build`.
import { cpSync, mkdirSync, rmSync } from "node:fs";

const out = "public/ocr/v1";
rmSync("public/ocr", { recursive: true, force: true });
mkdirSync(out, { recursive: true });

cpSync("node_modules/tesseract.js/dist/worker.min.js", `${out}/worker.min.js`);
// The browser picks one of these, depending on what its CPU supports.
for (const core of ["lstm", "simd-lstm", "relaxedsimd-lstm"]) {
  cpSync(`node_modules/tesseract.js-core/tesseract-core-${core}.wasm.js`, `${out}/tesseract-core-${core}.wasm.js`);
}
// English reads Indonesian receipts better than the Indonesian data does, prices above all.
cpSync("node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", `${out}/eng.traineddata.gz`);

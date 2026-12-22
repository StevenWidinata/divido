import { checkDistance, checkReceipt, type Receipt } from "./receipt";
import { receiptFromText } from "./receipt-text";

/** Copied there by scripts/copy-ocr.mjs. Bump the version with the packages: these files are cached for good. */
const BASE = "/ocr/v1";
// Letters need some pixels to be readable, so tiny images are enlarged.
const MIN_WIDTH = 1500;
const TIMEOUT_MS = 90_000;

function enlarged(photo: HTMLCanvasElement): HTMLCanvasElement {
  const scale = Math.min(3, Math.max(1, MIN_WIDTH / photo.width));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(photo.width * scale);
  canvas.height = Math.round(photo.height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Browser ini tidak bisa memproses foto.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Evens out shadows, in place. Helps photos of paper, but hurts clean and dark-mode screenshots. */
function evenLight(canvas: HTMLCanvasElement) {
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  // The same photo, tiny and stretched back, is a cheap map of how bright the paper is.
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(w / 48));
  small.height = Math.max(1, Math.round(h / 48));
  const sctx = small.getContext("2d");
  const light = document.createElement("canvas");
  light.width = w;
  light.height = h;
  const lctx = light.getContext("2d", { willReadFrequently: true });
  if (!ctx || !sctx || !lctx) return;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(canvas, 0, 0, small.width, small.height);
  lctx.imageSmoothingQuality = "high";
  lctx.drawImage(small, 0, 0, w, h);

  const px = ctx.getImageData(0, 0, w, h);
  const bg = lctx.getImageData(0, 0, w, h).data;
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const b = 0.299 * bg[i] + 0.587 * bg[i + 1] + 0.114 * bg[i + 2];
    d[i] = d[i + 1] = d[i + 2] = Math.min(255, (v / Math.max(b, 24)) * 215);
  }
  ctx.putImageData(px, 0, 0);
}

/** How far a reading is from adding up to its own total; without items or a total there is no telling. */
function doubt(r: Receipt) {
  return r.items.length > 0 && r.total !== null ? checkDistance(checkReceipt(r)) : Infinity;
}

/** The reading that found more items; if that's equal, the one closer to adding up. */
function better(a: Receipt, b: Receipt) {
  if (a.items.length !== b.items.length) return b.items.length > a.items.length ? b : a;
  return doubt(b) < doubt(a) ? b : a;
}

/** Reads a receipt in this browser. Nothing is uploaded. */
export async function readOnDevice(photo: HTMLCanvasElement, signal: AbortSignal): Promise<Receipt> {
  const { createWorker, OEM, PSM } = await import("tesseract.js");
  signal.throwIfAborted();
  const canvas = enlarged(photo);

  let stop: (e: Error) => void = () => undefined;
  const stopped = new Promise<never>((_, reject) => (stop = reject));
  stopped.catch(() => undefined);
  const onAbort = () => stop(new DOMException("Aborted", "AbortError"));
  signal.addEventListener("abort", onAbort);
  const timer = setTimeout(() => stop(new Error("Membaca struk terlalu lama. Coba lagi, atau ketik sendiri.")), TIMEOUT_MS);

  const starting = createWorker("eng", OEM.LSTM_ONLY, {
    workerPath: `${BASE}/worker.min.js`,
    corePath: BASE,
    langPath: BASE,
    workerBlobURL: false,
    errorHandler: () => stop(new Error("Pembaca struk gagal dimuat. Cek koneksi lalu coba lagi.")),
  });
  let running: Promise<unknown> = Promise.resolve();
  try {
    const worker = await Promise.race([starting, stopped]);
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    // Straightening a tilted photo can cut off its edges, and evening out the light can
    // blur clean print, so each is only one of the tries. Stop once a reading adds up.
    const tries = [{ straighten: true }, { straighten: false }, { straighten: true, even: true }];
    let best: Receipt | null = null;
    for (const t of tries) {
      if (t.even) evenLight(canvas);
      const pass = worker.recognize(canvas, { rotateAuto: t.straighten });
      running = pass.catch(() => undefined);
      const { data } = await Promise.race([pass, stopped]);
      const reading = receiptFromText(data.text);
      if (reading.items.length > 0 && reading.total !== null && checkReceipt(reading).ok) return reading;
      best = best ? better(best, reading) : reading;
    }
    return best!;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    // Free its memory, also when it only finishes starting after a cancel.
    // The library throws if it is shut down halfway through a pass, so give that a moment to end.
    const settled = Promise.race([running, new Promise((r) => setTimeout(r, 10_000))]);
    starting.then((w) => settled.then(() => w.terminate())).catch(() => undefined);
  }
}

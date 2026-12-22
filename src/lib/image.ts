// Shrinks a phone photo before upload. Receipts are tall and their text is
// small, so we cap total pixels rather than just the long edge.
const MAX_LONG_EDGE = 2400;
const MAX_PIXELS = 3_500_000;
const QUALITY = 0.86;

export type PreparedImage = {
  base64: string;
  mediaType: "image/jpeg";
  previewUrl: string;
  /** the same picture before JPEG compression, for reading on the device */
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
};

export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!file.type.startsWith("image/") && !/\.(heic|heif)$/i.test(file.name)) {
    throw new Error("Pilih file gambar (foto struk).");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(
      "Format foto ini tidak bisa dibuka di browser. Ambil foto langsung dari kamera, atau simpan sebagai JPG.",
    );
  }

  const { width: w0, height: h0 } = bitmap;
  let scale = Math.min(1, MAX_LONG_EDGE / Math.max(w0, h0));
  scale = Math.min(scale, Math.sqrt(MAX_PIXELS / (w0 * h0)));
  const width = Math.round(w0 * scale);
  const height = Math.round(h0 * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser ini tidak bisa memproses foto.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Foto gagal diproses."))),
      "image/jpeg",
      QUALITY,
    ),
  );

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("Foto gagal dibaca."));
    reader.readAsDataURL(blob);
  });

  return {
    base64,
    mediaType: "image/jpeg",
    previewUrl: URL.createObjectURL(blob),
    canvas,
    width,
    height,
  };
}

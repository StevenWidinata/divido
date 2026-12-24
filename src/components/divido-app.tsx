"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ImageUp,
  Minus,
  PenLine,
  Plus,
  RotateCcw,
} from "lucide-react";
import { BRAND, PAGE, Rolling, Shell, cx } from "./ui";
import { prepareImage, type PreparedImage } from "@/lib/image";
import { readOnDevice } from "@/lib/ocr";
import { billFromReceipt, emptyBill, newId } from "@/lib/bill";
import { MAX_PEOPLE } from "@/lib/people";
import type { Receipt, ReceiptCheck } from "@/lib/receipt";
import {
  loadLastPeople,
  loadSession,
  loadTransferInfo,
  newSession,
  saveSession,
  saveTransferInfo,
  type Session,
} from "@/lib/session";
import { historyEnabled, loadHistory, saveHistory } from "@/lib/history-client";
import { HistoryView, useHistory } from "./history";
import { Home, PlateButton } from "./home";
import { BillView } from "./bill-view";

type View =
  | { kind: "home" }
  | { kind: "reading"; preview: string; startedAt: number; onDevice: boolean }
  | { kind: "result" }
  | { kind: "history" }
  | { kind: "error"; message: string; preview?: string };

type ScanResponse = { receipt: Receipt; check: ReceiptCheck; attempts: number } | { error: string };

/** The AI reader is off, busy or down: the phone can still try. */
class ReaderUnavailable extends Error {}

async function readWithAI(image: PreparedImage, signal: AbortSignal): Promise<Receipt> {
  let res: Response;
  try {
    res = await fetch("/api/scan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ image: image.base64, mediaType: image.mediaType }),
      signal,
    });
  } catch {
    // Offline, or something (an ad blocker, say) stopped the bot check that wraps this call.
    throw new ReaderUnavailable("Tidak tersambung ke server. Cek koneksi lalu coba lagi.");
  }
  let data: ScanResponse;
  try {
    data = (await res.json()) as ScanResponse;
  } catch {
    throw new ReaderUnavailable("Server tidak menjawab dengan benar. Coba lagi.");
  }
  if (!res.ok || "error" in data) {
    const message = "error" in data ? data.error : "Gagal membaca struk. Coba lagi.";
    throw res.status === 429 || res.status >= 500 ? new ReaderUnavailable(message) : new Error(message);
  }
  return data.receipt;
}

export function DividoApp({ aiScan }: { aiScan: boolean }) {
  const [view, setView] = useState<View>({ kind: "home" });
  const [session, setSession] = useState<Session | null>(null);
  const [count, setCount] = useState(2);
  const [transferInfo, setTransferInfo] = useState("");
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const countRef = useRef(count);
  useEffect(() => {
    countRef.current = count;
  }, [count]);
  const history = useHistory();
  const { reload: reloadHistory } = history;
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  // A bill typed in by hand opens straight onto its first, empty item.
  const [firstItem, setFirstItem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- reading this device's saved state once, after hydration */
    const saved = loadSession();
    const last = loadLastPeople();
    setTransferInfo(loadTransferInfo());
    if (last) setCount(last.length);
    if (saved) {
      setSession(saved);
      setView({ kind: "result" });
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (session) saveSession(session);
  }, [session]);

  // Every bill also goes to this browser's history, a moment after the last change.
  const savedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!session || !historyEnabled || session.bill.items.length === 0) return;
    const key = JSON.stringify(session);
    if (savedKey.current === key) return;
    const t = setTimeout(() => {
      saveHistory(session)
        .then((r) => {
          if (r !== null) savedKey.current = key;
        })
        .catch(() => undefined);
    }, 1200);
    return () => clearTimeout(t);
  }, [session]);

  // Fresh history whenever Home or the list is shown.
  useEffect(() => {
    if (view.kind === "home" || view.kind === "history") void reloadHistory();
  }, [view.kind, reloadHistory]);

  const toTop = () => scrollRef.current?.scrollTo({ top: 0 });

  const scan = useCallback(
    async (file: File) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      let preview: string | undefined;
      try {
        const image = await prepareImage(file);
        preview = image.previewUrl;
        if (controller.signal.aborted) return;
        setView({ kind: "reading", preview, startedAt: Date.now(), onDevice: !aiScan });
        toTop();
        let receipt: Receipt | null = null;
        if (aiScan) {
          try {
            receipt = await readWithAI(image, controller.signal);
          } catch (e) {
            if (controller.signal.aborted || !(e instanceof ReaderUnavailable)) throw e;
            setView({ kind: "reading", preview, startedAt: Date.now(), onDevice: true });
          }
        }
        if (!receipt) {
          receipt = await readOnDevice(image.canvas, controller.signal);
          receipt.unreadable_notes.push(
            "Dibaca di perangkat ini tanpa AI, jadi bisa salah. Cocokkan tiap baris dengan struknya.",
          );
          if (receipt.total === null) {
            receipt.unreadable_notes.push("Total struk tidak terbaca. Ketuk Total dan isi angkanya supaya bisa dicocokkan.");
          }
        }
        if (controller.signal.aborted) return;
        const bill = billFromReceipt(receipt);
        if (bill.items.length === 0) {
          throw new Error("Tidak ada item yang terbaca. Foto lebih dekat dan lurus, atau ketik sendiri.");
        }
        setSession(newSession(bill, countRef.current, loadLastPeople()));
        setView({ kind: "result" });
        toTop();
      } catch (e) {
        if (controller.signal.aborted) return;
        const message =
          e instanceof TypeError
            ? "Tidak tersambung ke internet. Cek koneksi lalu coba lagi."
            : e instanceof Error
              ? e.message
              : "Gagal membaca struk. Coba lagi.";
        setView({ kind: "error", message, preview });
      }
    },
    [aiScan],
  );

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void scan(file);
  };

  // Laptop: drop or paste a photo anywhere.
  useEffect(() => {
    if (view.kind === "reading") return;
    const onDrop = (e: DragEvent) => {
      setDragging(false);
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      e.preventDefault();
      void scan(file);
    };
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      setDragging(true);
    };
    // No related target means the pointer left the window.
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false);
    };
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (file) void scan(file);
    };
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("paste", onPaste);
    };
  }, [view.kind, scan]);

  const pickCamera = () => cameraRef.current?.click();
  const pickGallery = () => galleryRef.current?.click();
  const startManual = () => {
    abortRef.current?.abort();
    const first = { id: newId("i"), name: "", quantity: 1, lineTotal: 0 };
    setSession(newSession({ ...emptyBill(), items: [first] }, countRef.current, loadLastPeople()));
    setFirstItem(first.id);
    setOpenError(null);
    setView({ kind: "result" });
    toTop();
  };
  const goHome = () => {
    abortRef.current?.abort();
    setFirstItem(null);
    setOpenError(null);
    setView({ kind: "home" });
    toTop();
  };

  const goHistory = () => {
    abortRef.current?.abort();
    setFirstItem(null);
    setOpenError(null);
    setView({ kind: "history" });
    toTop();
  };

  const openBill = async (id: string) => {
    if (opening) return;
    if (session?.id === id) {
      setView({ kind: "result" });
      toTop();
      return;
    }
    setOpening(id);
    setOpenError(null);
    try {
      // Don't lose edits to the bill on screen that haven't been saved yet.
      if (session && savedKey.current !== JSON.stringify(session)) await saveHistory(session).catch(() => undefined);
      const loaded = await loadHistory(id);
      if (!loaded) throw new Error("not found");
      savedKey.current = JSON.stringify(loaded);
      setSession(loaded);
      setView({ kind: "result" });
      toTop();
    } catch {
      setOpenError("Tagihan belum bisa dibuka. Cek koneksi lalu coba lagi.");
    } finally {
      setOpening(null);
    }
  };

  // A bill deleted from history is also forgotten on this device.
  const onDeleted = (id: string) => {
    if (session?.id !== id) return;
    setSession(null);
    saveSession(null);
  };

  return (
    <Shell
      brand={
        <button type="button" onClick={goHome} className={BRAND}>
          Divido
        </button>
      }
      nav={
        <>
          {historyEnabled && (
            <button
              type="button"
              onClick={goHistory}
              aria-current={view.kind === "history" ? "page" : undefined}
              className={cx(
                "h-10 rounded-[10px] px-4 text-[15px] last:-mr-4 transition-colors duration-150 hover:bg-ink/8",
                view.kind === "history" ? "text-ink" : "text-ink/70 hover:text-ink",
              )}
            >
              Riwayat
            </button>
          )}
          {view.kind !== "home" && (
            <button
              type="button"
              onClick={goHome}
              className="flex h-10 items-center gap-2 rounded-[10px] bg-ink/10 px-4 text-[15px] font-medium transition-colors duration-150 hover:bg-ink/15"
            >
              <Plus aria-hidden className="size-4" strokeWidth={1.75} />
              Tagihan baru
            </button>
          )}
        </>
      }
    >
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={onFile}
      />
      <input ref={galleryRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden onChange={onFile} />

      {dragging && view.kind !== "reading" && (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-40 grid place-items-center bg-sun">
          <p className="title md:text-[64px] md:leading-[64px]">Lepas fotonya di sini</p>
        </div>
      )}

      {view.kind === "result" && session ? (
        <BillView
          key={session.id}
          session={session}
          setSession={setSession}
          transferInfo={transferInfo}
          onTransfer={(v) => {
            setTransferInfo(v);
            saveTransferInfo(v);
          }}
          onBack={goHome}
          onNewScan={pickCamera}
          firstItem={firstItem}
          scrollRef={scrollRef}
        />
      ) : (
        <div ref={scrollRef} className="absolute inset-0 z-10 overflow-y-auto overscroll-contain">
          <div className={PAGE}>
            {view.kind === "home" && (
              <Home
                aiScan={aiScan}
                session={session}
                history={history.state}
                onRetryHistory={() => void reloadHistory()}
                onOpen={openBill}
                opening={opening}
                openError={openError}
                onAll={goHistory}
                onCamera={pickCamera}
                onGallery={pickGallery}
                onManual={startManual}
                onResume={() => setView({ kind: "result" })}
              />
            )}
            {view.kind === "history" && (
              <>
                <HistoryView history={history} onOpen={openBill} onBack={goHome} onDeleted={onDeleted} />
                {openError && (
                  <p role="alert" className="mt-3 px-1 text-[14px] leading-5 text-warn">
                    {openError}
                  </p>
                )}
              </>
            )}
            {view.kind === "reading" && (
              <Reading
                key={view.startedAt}
                preview={view.preview}
                startedAt={view.startedAt}
                onDevice={view.onDevice}
                count={count}
                onCount={setCount}
                onCancel={goHome}
              />
            )}
            {view.kind === "error" && (
              <ErrorView
                message={view.message}
                preview={view.preview}
                onCamera={pickCamera}
                onGallery={pickGallery}
                onManual={startManual}
                onBack={goHome}
              />
            )}
          </div>
        </div>
      )}
    </Shell>
  );
}

/* ---------------------------------------------------------------- reading */

function Reading({
  preview,
  startedAt,
  onDevice,
  count,
  onCount,
  onCancel,
}: {
  preview: string;
  startedAt: number;
  onDevice: boolean;
  count: number;
  onCount: (n: number) => void;
  onCancel: () => void;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  return (
    <div className="rise" role="status" aria-live="polite">
      <p className="cap tabular">Membaca struk, {seconds} dtk</p>
      <h1 className="mt-0.5 title">Sebentar, sedang dihitung</h1>

      <div className="md:mt-6 md:grid md:grid-cols-[minmax(0,1fr)_minmax(300px,400px)] md:items-start md:gap-8">
        <div className="gls mt-5 rounded-[12px] p-2 md:mt-0">
          <div className="relative overflow-hidden rounded-[6px] bg-ink/10">
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
            <img
              src={preview}
              alt="Foto struk yang sedang dibaca"
              className="mx-auto max-h-[40dvh] w-full object-contain md:max-h-[calc(100dvh_-_260px)]"
            />
            <div aria-hidden className="scan-line pointer-events-none absolute inset-0">
              <div className="h-[3px] bg-sun" />
            </div>
          </div>
        </div>
        <div>
          <p className="mt-3 px-1 text-[14px] leading-5 text-ink/70 md:mt-0 md:px-0 md:text-[15px]">
            {onDevice
              ? "Dibaca di perangkat ini, tanpa mengirim foto. Yang pertama kali agak lama karena pembacanya diunduh dulu."
              : "Biasanya 10 sampai 30 detik. Kalau totalnya tidak cocok, struk dibaca sekali lagi."}
          </p>

          <div className="gls mt-4 rounded-[12px] p-5">
            <p className="text-[17px] leading-5 font-medium">Berapa orang yang ikut makan?</p>
            <p className="mt-1 text-[14px] leading-5 text-ink/70">Nama bisa diisi setelah struk terbaca</p>
            <div className="mt-4 flex items-center justify-between" role="group" aria-label="Jumlah orang">
              <button
                type="button"
                className="cb bg-ink/10 hover:bg-ink/15 disabled:opacity-40"
                onClick={() => onCount(Math.max(1, count - 1))}
                disabled={count <= 1}
                aria-label="Kurangi satu orang"
              >
                <Minus aria-hidden className="size-[18px]" strokeWidth={1.75} />
              </button>
              <output aria-live="polite" className="flex items-baseline gap-2">
                <Rolling text={String(count)} className="figure" />
                <span className="text-[16px] text-ink/70">orang</span>
              </output>
              <button
                type="button"
                className="cb bg-ink !text-paper hover:bg-ink-soft disabled:opacity-40"
                onClick={() => onCount(Math.min(MAX_PEOPLE, count + 1))}
                disabled={count >= MAX_PEOPLE}
                aria-label="Tambah satu orang"
              >
                <Plus aria-hidden className="size-[18px]" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="mx-auto mt-4 flex h-11 items-center rounded-[22px] px-5 text-[16px] text-ink/70 transition-colors duration-150 hover:text-ink"
          >
            Batal
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- error */

function ErrorView({
  message,
  preview,
  onCamera,
  onGallery,
  onManual,
  onBack,
}: {
  message: string;
  preview?: string;
  onCamera: () => void;
  onGallery: () => void;
  onManual: () => void;
  onBack: () => void;
}) {
  return (
    <div className="rise max-w-[560px]">
      <button type="button" onClick={onBack} aria-label="Kembali" className="cb gls md:hidden">
        <ChevronLeft aria-hidden className="size-5" strokeWidth={1.75} />
      </button>
      <h1 className="mt-4 md:mt-0 title">Struknya belum terbaca</h1>
      <div className="gls mt-5 flex gap-3 rounded-[12px] p-5" role="alert">
        <AlertTriangle aria-hidden className="mt-0.5 size-[18px] flex-none text-warn" strokeWidth={1.75} />
        <p className="text-[16px] leading-[22px]">{message}</p>
      </div>
      {preview && (
        <div className="gls mt-2 rounded-[12px] p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          <img src={preview} alt="Foto yang dikirim" className="mx-auto max-h-[180px] rounded-[6px] object-contain opacity-80" />
        </div>
      )}
      <p className="mt-3 px-1 text-[14px] leading-5 text-ink/70">
        Paling mudah terbaca: struk diratakan di meja, difoto dari atas, cukup terang, dan seluruh kertas masuk ke foto.
      </p>
      <button
        type="button"
        onClick={onCamera}
        className="sun mt-4 flex md:hidden h-20 w-full items-center gap-3 rounded-[12px] px-5 text-left transition-transform duration-150 active:scale-[0.98]"
      >
        <span className="grid size-11 flex-none place-items-center rounded-full bg-ink text-paper">
          <RotateCcw aria-hidden className="size-5" strokeWidth={1.75} />
        </span>
        <span className="flex-1 text-[18px] font-medium">Foto ulang</span>
      </button>
      <button
        type="button"
        onClick={onGallery}
        className="sun mt-6 hidden h-14 w-full items-center justify-center gap-2 rounded-[10px] text-[17px] font-medium transition-transform duration-150 active:scale-[0.98] md:flex"
      >
        <ImageUp aria-hidden className="size-[18px]" strokeWidth={1.75} />
        Pilih foto lain
      </button>
      <PlateButton
        className="md:hidden"
        onClick={onGallery}
        icon={<ImageUp aria-hidden className="size-[18px]" strokeWidth={1.75} />}
        title="Pilih dari galeri"
        meta="Foto atau screenshot struk"
      />
      <PlateButton
        onClick={onManual}
        icon={<PenLine aria-hidden className="size-[18px]" strokeWidth={1.75} />}
        title="Ketik sendiri"
        meta="Isi item dan harganya tanpa foto"
      />
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Camera,
  Check,
  ChevronLeft,
  ImageUp,
  Minus,
  Pencil,
  PenLine,
  Plus,
  ReceiptText,
  RotateCcw,
  Send,
} from "lucide-react";
import { BRAND, BigButton, Mark, PAGE, Rolling, Segment, Sheet, Shell, cx } from "./ui";
import { ChargeForm, ItemForm, MerchantForm, PersonForm, ShareForm, TotalForm } from "./sheets";
import { prepareImage, type PreparedImage } from "@/lib/image";
import { readOnDevice } from "@/lib/ocr";
import { billFromReceipt, billTotals, emptyBill, newId, type Bill } from "@/lib/bill";
import { amount, money } from "@/lib/money";
import { nextDefaultName, type Person } from "@/lib/people";
import type { Receipt, ReceiptCheck } from "@/lib/receipt";
import { computeSplit, type SplitResult } from "@/lib/split";
import { SAMPLE_BILL, SAMPLE_SPLIT } from "@/lib/sample";
import {
  loadLastPeople,
  loadSession,
  loadTransferInfo,
  newSession,
  saveSession,
  saveTransferInfo,
  type Session,
} from "@/lib/session";
import { shareText } from "@/lib/share-text";
import { buildSnapshot } from "@/lib/shared";
import { ShareError, createShare, fetchShared, markPaid, shareUrl, updateShare } from "@/lib/shared-client";
import { historyEnabled, loadHistory, saveHistory } from "@/lib/history-client";
import { HistoryRow, HistoryView, OwedCard, OwedCardPlaceholder, useHistory, type HistoryState } from "./history";

type View =
  | { kind: "home" }
  | { kind: "reading"; preview: string; startedAt: number; onDevice: boolean }
  | { kind: "result" }
  | { kind: "history" }
  | { kind: "error"; message: string; preview?: string };

type ScanResponse = { receipt: Receipt; check: ReceiptCheck; attempts: number } | { error: string };

type EditTarget =
  | { kind: "item"; id: string }
  | { kind: "charge"; id: string }
  | { kind: "total" }
  | { kind: "merchant" }
  | { kind: "person"; id: string };

const MAX_PEOPLE = 30;

const dayFmt = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long" });
const shortFmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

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
  const [today, setToday] = useState<string | null>(null);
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
    setToday(dayFmt.format(new Date()));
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
                "h-10 rounded-[10px] px-4 text-[14px] last:-mr-4 transition-colors duration-150 hover:bg-ink/8",
                view.kind === "history" ? "text-ink" : "text-ink/65 hover:text-ink",
              )}
            >
              Riwayat
            </button>
          )}
          {view.kind !== "home" && (
            <button
              type="button"
              onClick={goHome}
              className="flex h-10 items-center gap-2 rounded-[10px] bg-ink/10 px-4 text-[14px] font-medium transition-colors duration-150 hover:bg-ink/15"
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

      {view.kind === "result" && session ? (
        <Result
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
                today={today}
                session={session}
                history={history.state}
                onRetryHistory={() => void reloadHistory()}
                onOpen={openBill}
                opening={opening}
                openError={openError}
                onAll={goHistory}
                dragging={dragging}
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
                  <p role="alert" className="mt-3 px-1 text-[13px] leading-5 text-warn">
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

/* ---------------------------------------------------------------- home */

function Home({
  aiScan,
  today,
  session,
  history,
  onRetryHistory,
  onOpen,
  opening,
  openError,
  onAll,
  onCamera,
  onGallery,
  onManual,
  onResume,
  dragging,
}: {
  aiScan: boolean;
  today: string | null;
  session: Session | null;
  history: HistoryState;
  onRetryHistory: () => void;
  onOpen: (id: string) => void;
  opening: string | null;
  openError: string | null;
  onAll: () => void;
  onCamera: () => void;
  onGallery: () => void;
  onManual: () => void;
  onResume: () => void;
  dragging: boolean;
}) {
  const s = SAMPLE_SPLIT;
  const entries = history.status === "ready" ? history.entries : [];
  const recent = entries.slice(0, 3);
  // The bill on this device is usually the newest in history: no need to show it twice.
  const showResume = session && !recent.some((e) => e.id === session.id);
  return (
    <div className="rise md:grid md:grid-cols-[minmax(0,1fr)_minmax(300px,400px)] md:grid-rows-[auto_1fr] md:gap-x-8 lg:gap-x-16">
      <div>
        <p className="cap min-h-5">{today ?? ""}</p>
        <h1 className="mt-0.5 text-[26px] leading-8 font-medium tracking-[-0.8px] md:hidden">Divido</h1>
        <h1 className="mt-2 hidden max-w-[16ch] text-[36px] leading-[42px] font-medium tracking-[-1.2px] text-balance md:block lg:text-[48px] lg:leading-[54px] lg:tracking-[-1.8px]">
          {entries.length > 0 ? "Bagi tagihan baru" : "Foto struknya, tahu bagian tiap orang"}
        </h1>
      </div>

      <div className="md:col-start-2 md:row-span-2 md:row-start-1">
        {history.status === "ready" && entries.length > 0 ? (
          <OwedCard owed={history.owed} openBills={history.openBills} />
        ) : history.status === "loading" || history.status === "error" ? (
          <OwedCardPlaceholder failed={history.status === "error"} onRetry={onRetryHistory} />
        ) : (
          <>
            <SampleReceipt />
            <section aria-label="Contoh hasil" className="gls mt-5 rounded-[20px] p-5 md:hidden">
              <div className="flex items-center justify-between text-[13px] leading-4 text-ink/60">
                <span>Contoh: makan berempat</span>
                <span className="flex h-6 items-center rounded-xl bg-lime/14 px-2.5 text-[12px] font-medium text-lime">
                  Per item
                </span>
              </div>
              <p className="mt-2 text-[52px] leading-[60px] font-light tracking-[-2.4px] tabular">{money(s.payable)}</p>
              <p className="mt-1 text-[14px] leading-5 text-ink/60">{SAMPLE_BILL.merchant}, pajak dan service ikut dibagi</p>
              <ShareBar split={s} />
              <ul className="mt-4 flex flex-col gap-2.5">
                {s.shares.map((sh, i) => (
                  <li key={sh.person.id} className="flex items-center gap-3">
                    <Mark name={sh.person.name} index={i} size={28} />
                    <span className="flex-1 text-[14px] text-ink/80">{sh.person.name}</span>
                    <span className="font-mono text-[14px] tabular">{amount(sh.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>

      <div className="min-w-0 md:col-start-1 md:mt-8">
        <button
          type="button"
          onClick={onGallery}
          className={cx(
            "lime hidden min-h-[232px] w-full flex-col items-start justify-between rounded-[20px] p-6 text-left outline-2 outline-offset-4 transition-[outline-color,transform] duration-150 active:scale-[0.99] md:flex",
            dragging ? "outline-lime" : "outline-transparent focus-visible:outline-lime",
          )}
        >
          <ImageUp aria-hidden className="size-7" strokeWidth={1.5} />
          <span>
            <span className="block text-[24px] leading-8 font-medium tracking-[-0.5px]">
              {dragging ? "Lepas fotonya di sini" : "Pilih atau tarik foto struk ke sini"}
            </span>
            <span className="mt-1 block text-[14px] leading-5 text-screen/70">
              Screenshot juga bisa, tempel dengan{" "}
              <kbd className="rounded-md bg-screen/10 px-1.5 py-0.5 font-mono text-[12px]">Ctrl V</kbd>
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={onCamera}
          className="lime mt-4 flex md:hidden h-24 w-full items-center gap-3 rounded-[20px] px-5 text-left transition-transform duration-150 active:scale-[0.98]"
        >
          <span className="grid size-11 flex-none place-items-center rounded-full bg-screen text-lime">
            <Camera aria-hidden className="size-5" strokeWidth={1.75} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] leading-4 text-[var(--on-lime-60)]">Pakai kamera HP</span>
            <span className="mt-0.5 block text-[20px] leading-6 font-medium">Foto struk</span>
          </span>
          <span className="grid size-10 flex-none place-items-center rounded-full bg-[var(--on-lime-08)]">
            <ArrowUpRight aria-hidden className="size-[18px]" strokeWidth={1.75} />
          </span>
        </button>

        <PlateButton
          onClick={onGallery}
          icon={<ImageUp aria-hidden className="size-[18px]" strokeWidth={1.75} />}
          className="md:hidden"
          title="Pilih dari galeri"
          meta="Foto atau screenshot struk"
        />

        <PlateButton
          onClick={onManual}
          icon={<PenLine aria-hidden className="size-[18px]" strokeWidth={1.75} />}
          title="Ketik sendiri"
          meta="Tanpa foto, isi item dan harganya"
        />

        {showResume && (
          <PlateButton
            onClick={onResume}
            icon={<ReceiptText aria-hidden className="size-[18px]" strokeWidth={1.75} />}
            title={session.bill.merchant || "Struk terakhir"}
            meta="Lanjutkan pembagian terakhir"
            right={
              <span className="font-mono text-[15px] tabular">
                {amount(billTotals(session.bill).payable, session.bill.currency)}
              </span>
            }
          />
        )}

        {recent.length > 0 && (
          <>
            <div className="mt-6 flex items-center justify-between gap-3">
              <p className="cap">Riwayat</p>
              <button
                type="button"
                onClick={onAll}
                className="-mr-3 flex h-11 items-center rounded-[22px] px-3 text-[13px] text-ink/60 transition-colors duration-150 hover:text-ink"
              >
                Lihat semua
              </button>
            </div>
            <ul className="@container mt-1 flex flex-col gap-2" aria-busy={opening !== null}>
              {recent.map((e) => (
                <HistoryRow key={e.id} entry={e} onOpen={onOpen} />
              ))}
            </ul>
            {openError && (
              <p role="alert" className="mt-3 px-1 text-[13px] leading-5 text-warn">
                {openError}
              </p>
            )}
          </>
        )}

        <p className="mt-5 px-1 text-[13px] leading-5 text-ink/55">
          {aiScan
            ? "Struk dibaca AI lalu dicek ke totalnya. Tetap lihat sekilas sebelum transfer."
            : "Struk dibaca langsung di perangkat ini, fotonya tidak dikirim ke mana pun. Screenshot terbaca paling baik; struk kertas perlu dicek lagi."}
        </p>
      </div>
    </div>
  );
}

function PlateButton({
  onClick,
  icon,
  title,
  meta,
  right,
  className,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  meta: string;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "gls mt-2 flex h-20 w-full items-center gap-3 rounded-[20px] px-5 text-left transition-[background-color,transform] duration-150 active:scale-[0.98]",
        className,
      )}
    >
      <span className="grid size-11 flex-none place-items-center rounded-full bg-ink/10">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] leading-5 font-medium">{title}</span>
        <span className="mt-0.5 block truncate text-[12px] leading-4 text-ink/60">{meta}</span>
      </span>
      {right}
    </button>
  );
}

/** The example on a larger screen: the receipt itself, with who ate what beside each line. */
function SampleReceipt() {
  const { shares, payable } = SAMPLE_SPLIT;
  const eaters = (name: string) => shares.filter((sh) => sh.lines.some((l) => l.name === name)).map((sh) => sh.person.name);
  return (
    <section aria-label="Contoh hasil" className="hidden md:block">
      <p className="cap mb-3">Contoh: makan berempat</p>
      <div className="paper px-6 pt-6">
        <p className="text-[18px] leading-6 font-medium">{SAMPLE_BILL.merchant}</p>
        <ul className="mt-5 flex flex-col gap-3">
          {SAMPLE_BILL.items.map((it) => (
            <li key={it.id} className="flex items-center gap-3 text-[14px] leading-5">
              <span className="min-w-0 flex-1">
                {it.quantity > 1 && `${it.quantity}x `}
                {it.name}
              </span>
              <span className="flex flex-none -space-x-1" role="img" aria-label={`Dimakan ${eaters(it.name).join(", ")}`}>
                {eaters(it.name).map((n, i) => (
                  <span key={n} className="rounded-full ring-2 ring-ink">
                    <Mark name={n} index={i} size={24} inverted />
                  </span>
                ))}
              </span>
              <span className="w-14 flex-none text-right font-mono tabular">{amount(it.lineTotal)}</span>
            </li>
          ))}
        </ul>
        <ul className="mt-4 flex flex-col gap-1 border-t border-dashed border-screen/25 pt-4 text-[13px] leading-5 text-screen/65">
          {SAMPLE_BILL.charges.map((c) => (
            <li key={c.id} className="flex justify-between">
              <span>{c.label}</span>
              <span className="font-mono tabular">{amount(c.amount)}</span>
            </li>
          ))}
        </ul>
        <ul className="mt-4 flex flex-col gap-2 border-t border-dashed border-screen/25 pt-4">
          {shares.map((sh) => (
            <li key={sh.person.id} className="flex items-baseline justify-between text-[16px] leading-6 font-medium">
              <span>{sh.person.name}</span>
              <span className="font-mono tabular">{amount(sh.amount)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 flex items-baseline justify-between border-t border-dashed border-screen/25 py-4 text-[14px]">
          <span>Terkumpul</span>
          <span className="font-mono tabular">{money(payable)}</span>
        </p>
      </div>
    </section>
  );
}

function ShareBar({ split }: { split: SplitResult }) {
  const tones = ["bg-lime", "bg-ink", "bg-ink/25"];
  return (
    <div aria-hidden className="mt-5 flex gap-1">
      {split.shares.map((s, i) => (
        <i
          key={s.person.id}
          className={cx("h-1.5 rounded-full transition-[flex-grow] duration-500", tones[i % 3])}
          style={{ flexGrow: Math.max(s.amount, 1), flexBasis: 0 }}
        />
      ))}
    </div>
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
      <h1 className="mt-0.5 text-[26px] leading-8 font-medium tracking-[-0.8px]">Sebentar, sedang dihitung</h1>

      <div className="md:mt-6 md:grid md:grid-cols-[minmax(0,1fr)_minmax(300px,400px)] md:items-start md:gap-8">
        <div className="gls mt-5 rounded-[20px] p-2 md:mt-0">
          <div className="relative overflow-hidden rounded-[12px] bg-black/40">
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
            <img
              src={preview}
              alt="Foto struk yang sedang dibaca"
              className="mx-auto max-h-[40dvh] w-full object-contain md:max-h-[calc(100dvh_-_260px)]"
            />
            <div aria-hidden className="scan-line pointer-events-none absolute inset-0">
              <div className="h-[3px] bg-lime" />
            </div>
          </div>
        </div>
        <div>
          <p className="mt-3 px-1 text-[13px] leading-5 text-ink/60 md:mt-0 md:px-0 md:text-[14px]">
            {onDevice
              ? "Dibaca di perangkat ini, tanpa mengirim foto. Yang pertama kali agak lama karena pembacanya diunduh dulu."
              : "Biasanya 10 sampai 30 detik. Kalau totalnya tidak cocok, struk dibaca sekali lagi."}
          </p>

          <div className="gls mt-4 rounded-[20px] p-5">
            <p className="text-[16px] leading-5 font-medium">Berapa orang yang ikut makan?</p>
            <p className="mt-1 text-[12px] leading-4 text-ink/60">Nama bisa diisi setelah struk terbaca</p>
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
                <Rolling text={String(count)} className="text-[44px] leading-[48px] font-light tracking-[-2px] tabular" />
                <span className="text-[15px] text-ink/60">orang</span>
              </output>
              <button
                type="button"
                className="cb bg-ink !text-screen hover:bg-white disabled:opacity-40"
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
            className="mx-auto mt-4 flex h-11 items-center rounded-[22px] px-5 text-[15px] text-ink/60 transition-colors duration-150 hover:text-ink"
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
      <h1 className="mt-4 md:mt-0 text-[26px] leading-8 font-medium tracking-[-0.8px]">Struknya belum terbaca</h1>
      <div className="gls mt-5 flex gap-3 rounded-[20px] p-5" role="alert">
        <AlertTriangle aria-hidden className="mt-0.5 size-[18px] flex-none text-warn" strokeWidth={1.75} />
        <p className="text-[15px] leading-[22px]">{message}</p>
      </div>
      {preview && (
        <div className="gls mt-2 rounded-[20px] p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          <img src={preview} alt="Foto yang dikirim" className="mx-auto max-h-[180px] rounded-[12px] object-contain opacity-80" />
        </div>
      )}
      <p className="mt-3 px-1 text-[13px] leading-5 text-ink/60">
        Paling mudah terbaca: struk diratakan di meja, difoto dari atas, cukup terang, dan seluruh kertas masuk ke foto.
      </p>
      <button
        type="button"
        onClick={onCamera}
        className="lime mt-4 flex md:hidden h-20 w-full items-center gap-3 rounded-[20px] px-5 text-left transition-transform duration-150 active:scale-[0.98]"
      >
        <span className="grid size-11 flex-none place-items-center rounded-full bg-screen text-lime">
          <RotateCcw aria-hidden className="size-5" strokeWidth={1.75} />
        </span>
        <span className="flex-1 text-[18px] font-medium">Foto ulang</span>
      </button>
      <button
        type="button"
        onClick={onGallery}
        className="lime mt-6 hidden h-14 w-full items-center justify-center gap-2 rounded-[14px] text-[16px] font-medium transition-transform duration-150 active:scale-[0.98] md:flex"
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

/* ---------------------------------------------------------------- result */

function Result({
  session,
  setSession,
  transferInfo,
  onTransfer,
  onBack,
  onNewScan,
  firstItem,
  scrollRef,
}: {
  session: Session;
  setSession: React.Dispatch<React.SetStateAction<Session | null>>;
  transferInfo: string;
  onTransfer: (v: string) => void;
  onBack: () => void;
  onNewScan: () => void;
  firstItem: string | null;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { bill, people, mode, assignments, payerId, roundTo } = session;
  const cur = bill.currency;
  const [activeId, setActiveId] = useState<string>(people[0].id);
  // Open on the empty first item of a typed-in bill, but only while it is still empty.
  const [edit, setEdit] = useState<EditTarget | null>(() => {
    const it = firstItem ? session.bill.items.find((i) => i.id === firstItem) : undefined;
    return it && !it.name && it.lineTotal === 0 ? { kind: "item", id: it.id } : null;
  });
  const [lastEdit, setLastEdit] = useState<EditTarget | null>(edit);
  const [shareOpen, setShareOpen] = useState(false);

  const active = people.find((p) => p.id === activeId) ?? people[0];
  const totals = billTotals(bill);
  const split = useMemo(
    () => computeSplit({ bill, people, mode, assignments, roundTo }),
    [bill, people, mode, assignments, roundTo],
  );
  const payer = people.find((p) => p.id === payerId) ?? null;
  const shared = useSharedBill(session, split, transferInfo, setSession);
  // A shared link keeps its own list (friends tick themselves there); otherwise this device's.
  const paidIds = session.share ? shared.paid : (session.paid ?? []);
  const togglePaid = (personId: string) => {
    const on = !paidIds.includes(personId);
    if (session.share) shared.setPaidFor(personId, on);
    else patch({ paid: on ? [...paidIds, personId] : paidIds.filter((id) => id !== personId) });
  };
  const indexOf = (id: string) => people.findIndex((p) => p.id === id);

  // Functional updates, so async work (sharing) never writes over newer edits.
  const patch = (next: Partial<Session>) => setSession((s) => (s ? { ...s, ...next } : s));
  const patchBill = (next: Partial<Bill>) => setSession((s) => (s ? { ...s, bill: { ...s.bill, ...next } } : s));

  const openEdit = (t: EditTarget) => {
    setShareOpen(false);
    setEdit(t);
    setLastEdit(t);
  };
  const closeEdit = () => setEdit(null);
  const openShare = () => {
    setEdit(null);
    setShareOpen(true);
    void shared.ensure();
  };
  const closeShare = useCallback(() => setShareOpen(false), []);

  const toggle = (itemId: string) => {
    const owners = assignments[itemId] ?? [];
    const next = owners.includes(active.id) ? owners.filter((id) => id !== active.id) : [...owners, active.id];
    patch({ assignments: { ...assignments, [itemId]: next } });
  };

  const addPerson = () => {
    if (people.length >= MAX_PEOPLE) return;
    const p: Person = { id: newId("p"), name: nextDefaultName(people) };
    patch({ people: [...people, p] });
    setActiveId(p.id);
    openEdit({ kind: "person", id: p.id });
  };
  const removePerson = (id: string) => {
    const rest = people.filter((p) => p.id !== id);
    if (rest.length === 0) return;
    const nextAssign = Object.fromEntries(Object.entries(assignments).map(([k, v]) => [k, v.filter((x) => x !== id)]));
    patch({ people: rest, assignments: nextAssign, payerId: payerId === id ? rest[0].id : payerId });
    if (activeId === id) setActiveId(rest[0].id);
    closeEdit();
  };
  const tapPerson = (p: Person) => {
    if (mode === "items" && activeId !== p.id) setActiveId(p.id);
    else openEdit({ kind: "person", id: p.id });
  };

  const addItem = () => {
    const item = { id: newId("i"), name: "", quantity: 1, lineTotal: 0 };
    patchBill({ items: [...bill.items, item] });
    openEdit({ kind: "item", id: item.id });
  };
  const addCharge = () => {
    const c = { id: newId("c"), label: "", kind: "tax" as const, amount: 0 };
    patchBill({ charges: [...bill.charges, c] });
    openEdit({ kind: "charge", id: c.id });
  };
  // A row that was added and then closed without a value goes away again.
  const dismissEdit = () => {
    const t = edit;
    closeEdit();
    if (t?.kind === "item") {
      const it = bill.items.find((i) => i.id === t.id);
      if (it && !it.name && it.lineTotal === 0) patchBill({ items: bill.items.filter((i) => i.id !== t.id) });
    }
    if (t?.kind === "charge") {
      const c = bill.charges.find((x) => x.id === t.id);
      if (c && !c.label && c.amount === 0) patchBill({ charges: bill.charges.filter((x) => x.id !== t.id) });
    }
  };

  const shown = edit ?? lastEdit;
  const editTitle =
    shown?.kind === "item"
      ? "Ubah item"
      : shown?.kind === "charge"
        ? "Pajak, service atau diskon"
        : shown?.kind === "total"
          ? "Total struk"
          : shown?.kind === "merchant"
            ? "Nama tagihan"
            : "Nama";
  // Typed in by hand, or a receipt without a printed total: nothing to check the lines against.
  const nothingPrinted = bill.printedTotal == null;

  const unassignedCount = split.unassigned.length;
  const perPerson = split.shares[0]?.amount ?? 0;
  const equalShares = split.shares.every((s) => s.amount === perPerson);

  return (
    <>
      <div ref={scrollRef} className="absolute inset-0 z-10 overflow-y-auto overscroll-contain">
        <div className={cx(PAGE, "max-md:pb-[calc(max(20px,env(safe-area-inset-bottom))_+_96px)]")}>
          <div className="mb-4 flex items-center justify-between md:hidden">
            <button type="button" onClick={onBack} aria-label="Kembali ke awal" className="cb gls">
              <ChevronLeft aria-hidden className="size-5" strokeWidth={1.75} />
            </button>
            <button type="button" onClick={onNewScan} aria-label="Foto struk baru" className="cb gls">
              <Camera aria-hidden className="size-[18px]" strokeWidth={1.75} />
            </button>
          </div>

          <p className="cap" suppressHydrationWarning>
            {shortFmt.format(new Date(bill.scannedAt))}
          </p>
          <h1 className="mt-0.5 text-[26px] leading-8 font-medium tracking-[-0.8px] md:text-[32px] md:leading-10">
            <button
              type="button"
              onClick={() => openEdit({ kind: "merchant" })}
              aria-label={`${bill.merchant || "Tagihan tanpa nama"}, ubah nama`}
              className="-mx-1 flex max-w-full items-center gap-2 rounded-xl px-1 text-left transition-colors duration-150 hover:text-ink/80"
            >
              <span className={cx("truncate", !bill.merchant && "text-ink/60")}>{bill.merchant || "Tagihan tanpa nama"}</span>
              <Pencil aria-hidden className="size-4 flex-none text-ink/55" strokeWidth={1.75} />
            </button>
          </h1>

          <div className="md:mt-6 md:grid md:grid-cols-[minmax(0,1fr)_minmax(300px,400px)] md:grid-rows-[auto_1fr] md:gap-x-8">
            {/* what each pays; on a larger screen, the right column */}
            <section className="gls mt-4 rounded-[20px] p-5 md:col-start-2 md:row-start-1 md:mt-0 md:p-6">
              <Segment
                label="Cara membagi"
                value={mode}
                onChange={(m) => patch({ mode: m })}
                options={[
                  { value: "equal", label: "Bagi rata" },
                  { value: "items", label: "Per item" },
                ]}
              />
              <div className="mt-6 flex items-center justify-between gap-3 text-[13px] leading-4 text-ink/60">
                <span>{mode === "equal" ? (people.length === 1 ? "Dibayar sendiri" : "Per orang") : "Total tagihan"}</span>
                <span
                  className={cx(
                    "flex h-6 items-center rounded-xl px-2.5 text-[12px] font-medium whitespace-nowrap",
                    mode === "items" && unassignedCount > 0 ? "bg-warn/15 text-warn" : "bg-lime/14 text-lime",
                  )}
                >
                  {mode === "items" && unassignedCount > 0 ? `${unassignedCount} item belum dipilih` : `${people.length} orang`}
                </span>
              </div>
              <Rolling
                text={money(mode === "equal" && equalShares ? perPerson : split.payable, cur)}
                className="mt-2 text-[52px] leading-[60px] font-light tracking-[-2.4px] tabular"
              />
              <p className="mt-1 text-[14px] leading-5 text-ink/60">
                {mode === "equal" ? `dari total ${money(split.payable, cur)}` : "pajak, service dan diskon dibagi sesuai pesanan"}
              </p>
              <ShareBar split={split} />
              <div className="mt-6 hidden md:block">
                <BigButton disabled={bill.items.length === 0} onClick={openShare}>
                  <Send aria-hidden className="size-[18px]" strokeWidth={1.75} />
                  Kirim tagihan ke grup
                </BigButton>
              </div>
            </section>

            <div className="min-w-0 md:col-start-1 md:row-span-2 md:row-start-1">
              {/* people */}
              <div className="mt-6 md:mt-0 flex items-baseline justify-between gap-3">
                <p className="cap">Yang ikut makan</p>
                <p className="text-right text-[12px] text-ink/55">
                  {mode === "items" ? "Ketuk lagi untuk ubah nama" : "Ketuk untuk ubah nama"}
                </p>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {people.map((p, i) => {
                  const on = mode === "items" && p.id === active.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => tapPerson(p)}
                      aria-pressed={mode === "items" ? on : undefined}
                      className={cx(
                        "flex h-11 items-center gap-2 rounded-[22px] pr-4 pl-1.5 text-[14px] transition-colors duration-150",
                        on ? "bg-ink font-medium text-screen" : "gls text-ink/85",
                      )}
                    >
                      <Mark name={p.name} index={i} size={32} inverted={on} />
                      {p.name}
                    </button>
                  );
                })}
                {people.length < MAX_PEOPLE && (
                  <button
                    type="button"
                    onClick={addPerson}
                    className="gls flex h-11 items-center gap-1.5 rounded-[22px] px-4 text-[14px] text-ink/70 transition-colors duration-150 hover:text-ink"
                  >
                    <Plus aria-hidden className="size-4" strokeWidth={1.75} />
                    Tambah
                  </button>
                )}
              </div>

              {/* items */}
              <div className="mt-6 flex items-baseline justify-between gap-3">
                <p className="cap truncate">{mode === "items" ? `Yang dimakan ${active.name}` : "Rincian struk"}</p>
                {mode === "items" && <p className="flex-none text-[12px] text-ink/55">Makan bareng? Pilih tiap orang</p>}
              </div>
              <div className="gls mt-2 rounded-[20px] p-2">
                {bill.items.length === 0 && (
                  <p className="px-3 pt-3 pb-1 text-[14px] leading-5 text-ink/60">
                    Belum ada item. Tambahkan yang dipesan satu per satu.
                  </p>
                )}
                <ul>
                  {bill.items.map((item) => {
                    const owners = (assignments[item.id] ?? []).filter((id) => indexOf(id) >= 0);
                    const mine = owners.includes(active.id);
                    const unit =
                      item.quantity !== 1 ? `${fmtQty(item.quantity)} x ${amount(item.lineTotal / item.quantity, cur)}` : null;
                    if (mode === "equal") {
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => openEdit({ kind: "item", id: item.id })}
                            aria-label={`Ubah ${item.name}, ${amount(item.lineTotal, cur)}`}
                            className="flex min-h-16 w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left transition-colors duration-150 hover:bg-white/5"
                          >
                            <span className="mk mk-2 size-10 font-mono text-[13px]">{fmtQty(item.quantity)}x</span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[15px] leading-5">{item.name || "Item"}</span>
                              {unit && <span className="mt-0.5 block font-mono text-[12px] leading-4 text-ink/55">{unit}</span>}
                            </span>
                            <span className="font-mono text-[15px] tabular">{amount(item.lineTotal, cur)}</span>
                          </button>
                        </li>
                      );
                    }
                    return (
                      <li key={item.id} className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggle(item.id)}
                          aria-pressed={mine}
                          className={cx(
                            "flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-[12px] px-3 py-2 text-left transition-colors duration-150",
                            mine ? "bg-white/8" : "hover:bg-white/5",
                          )}
                        >
                          <span className="flex w-11 flex-none justify-center">
                            {owners.length ? (
                              <span className="flex -space-x-1">
                                {owners.slice(0, owners.length > 2 ? 1 : 2).map((id) => (
                                  <span key={id} className="rounded-full ring-2 ring-surface">
                                    <Mark
                                      name={people[indexOf(id)].name}
                                      index={indexOf(id)}
                                      size={owners.length > 1 ? 24 : 36}
                                    />
                                  </span>
                                ))}
                                {owners.length > 2 && (
                                  <span className="mk size-6 bg-[#343833] text-[11px] text-ink ring-2 ring-surface">
                                    +{owners.length - 1}
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="mk size-9 font-mono text-[12px] text-ink/60 shadow-[inset_0_0_0_1px_rgba(243,242,233,.2)]">
                                {fmtQty(item.quantity)}x
                              </span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[15px] leading-5">{item.name || "Item"}</span>
                            <span className="mt-0.5 block truncate text-[12px] leading-4 text-ink/55">
                              {owners.length
                                ? owners.map((id) => people[indexOf(id)].name).join(", ") +
                                  (owners.length > 1 ? `, bagi ${owners.length}` : "")
                                : "Belum dipilih, dibagi ke semua"}
                            </span>
                          </span>
                          <span className="flex items-center gap-2">
                            <span className="font-mono text-[15px] tabular">{amount(item.lineTotal, cur)}</span>
                            <span
                              className={cx(
                                "grid size-5 place-items-center rounded-full transition-colors duration-150",
                                mine ? "bg-lime text-screen" : "shadow-[inset_0_0_0_1.5px_rgba(243,242,233,.25)]",
                              )}
                            >
                              {mine && <Check aria-hidden className="size-3" strokeWidth={3} />}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit({ kind: "item", id: item.id })}
                          aria-label={`Ubah ${item.name}`}
                          className="grid size-10 flex-none place-items-center rounded-full text-ink/55 transition-colors duration-150 hover:bg-white/5 hover:text-ink"
                        >
                          <Pencil aria-hidden className="size-4" strokeWidth={1.75} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <button
                  type="button"
                  onClick={addItem}
                  className="flex h-12 w-full items-center gap-2 rounded-[12px] px-3 text-[14px] text-ink/55 transition-colors duration-150 hover:bg-white/5 hover:text-ink"
                >
                  <Plus aria-hidden className="size-4" strokeWidth={1.75} />
                  {nothingPrinted ? "Tambah item" : "Tambah item yang terlewat"}
                </button>
              </div>

              {/* charges and total */}
              <div className="gls mt-2 rounded-[20px] p-2">
                <div className="flex h-11 items-center justify-between px-3 text-[14px] text-ink/60">
                  <span>Subtotal</span>
                  <span className="font-mono tabular">{amount(totals.itemsSum, cur)}</span>
                </div>
                {bill.charges.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openEdit({ kind: "charge", id: c.id })}
                    className="flex h-11 w-full items-center justify-between rounded-2xl px-3 text-[14px] text-ink/60 transition-colors duration-150 hover:bg-white/5"
                  >
                    <span>{c.label}</span>
                    <span className="font-mono tabular">{amount(c.amount, cur)}</span>
                  </button>
                ))}
                {bill.pricesIncludeTax && (
                  <p className="px-3 py-2 text-[12px] text-ink/55">Harga di struk sudah termasuk pajak</p>
                )}
                <button
                  type="button"
                  onClick={addCharge}
                  className="flex h-11 w-full items-center gap-2 rounded-2xl px-3 text-[14px] text-ink/55 transition-colors duration-150 hover:bg-white/5 hover:text-ink"
                >
                  <Plus aria-hidden className="size-4" strokeWidth={1.75} />
                  Pajak, service atau diskon
                </button>
                <div className="mx-3 my-1 h-px bg-ink/10" />
                <button
                  type="button"
                  onClick={() => openEdit({ kind: "total" })}
                  className="flex h-14 w-full items-center justify-between rounded-[12px] px-3 transition-colors duration-150 hover:bg-white/5"
                >
                  <span className="text-[16px] font-medium">{bill.printedTotal == null ? "Total (dihitung)" : "Total"}</span>
                  <span className="font-mono text-[17px] text-lime tabular">{money(totals.payable, cur)}</span>
                </button>
                <div className="px-3 pt-1 pb-3 text-[12px] leading-[18px]">
                  {nothingPrinted ? (
                    <p className="text-ink/55">Dihitung dari semua baris di atas. Ketuk total kalau struknya berbeda.</p>
                  ) : totals.diff === 0 ? (
                    <p className="flex items-center gap-2 text-ink/55">
                      <Check aria-hidden className="size-3.5 flex-none" strokeWidth={2} />
                      Semua baris cocok dengan total struk
                    </p>
                  ) : (
                    <p className="flex gap-2 text-warn">
                      <AlertTriangle aria-hidden className="mt-0.5 size-3.5 flex-none" strokeWidth={1.75} />
                      <span>
                        Baris yang terbaca berjumlah {money(totals.computed, cur)}, selisih {money(Math.abs(totals.diff), cur)}{" "}
                        dari total struk. Ketuk baris yang salah. Yang dibagi tetap total struk.
                      </span>
                    </p>
                  )}
                  {bill.notes.map((n, i) => (
                    <p key={i} className="mt-1.5 flex gap-2 text-warn">
                      <AlertTriangle aria-hidden className="mt-0.5 size-3.5 flex-none" strokeWidth={1.75} />
                      <span>{n}</span>
                    </p>
                  ))}
                </div>
              </div>
            </div>

            {/* shares */}
            <div className="min-w-0 md:col-start-2 md:row-start-2">
              <div className="mt-6 flex items-baseline justify-between gap-3">
                <p className="cap">Tagihan per orang</p>
                {people.length > 1 && (
                  <p className="text-[12px] text-ink/55 tabular">
                    {paidIds.filter((id) => id !== payerId && indexOf(id) >= 0).length} dari {people.length - (payer ? 1 : 0)}{" "}
                    sudah transfer
                  </p>
                )}
              </div>
              <ul className="mt-2 flex flex-col gap-2">
                {split.shares.map((sh, i) => {
                  const isPayer = payer?.id === sh.person.id && people.length > 1;
                  const hasPaid = !isPayer && paidIds.includes(sh.person.id);
                  const canTick = !isPayer && people.length > 1;
                  const meta = hasPaid
                    ? "Sudah transfer"
                    : mode === "equal"
                      ? "Bagi rata"
                      : `${sh.lines.length} item${sh.lines.some((l) => l.sharedBy > 1) ? ", ada yang dibagi" : ""}`;
                  const body = (
                    <>
                      {isPayer ? (
                        <span className="grid size-11 flex-none place-items-center rounded-full bg-screen text-lime">
                          <Check aria-hidden className="size-5" strokeWidth={2} />
                        </span>
                      ) : (
                        <Mark name={sh.person.name} index={i} size={44} />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[16px] leading-5 font-medium">{sh.person.name}</span>
                        <span
                          className={cx(
                            "mt-0.5 block truncate text-[12px] leading-4",
                            isPayer ? "text-[var(--on-lime-60)]" : hasPaid ? "text-lime" : "text-ink/60",
                          )}
                        >
                          {isPayer ? "Bayar ke kasir, menerima transfer" : meta}
                        </span>
                      </span>
                      <Rolling
                        text={amount(sh.amount, cur)}
                        className={cx("font-mono text-[15px] tabular", hasPaid && "text-ink/55 line-through")}
                      />
                      {canTick && (
                        <span
                          aria-hidden
                          className={cx(
                            "grid size-5 flex-none place-items-center rounded-full transition-colors duration-150",
                            hasPaid ? "bg-lime text-screen" : "shadow-[inset_0_0_0_1.5px_rgba(243,242,233,.25)]",
                          )}
                        >
                          {hasPaid && <Check className="size-3" strokeWidth={3} />}
                        </span>
                      )}
                    </>
                  );
                  return (
                    <li key={sh.person.id}>
                      {canTick ? (
                        <button
                          type="button"
                          onClick={() => togglePaid(sh.person.id)}
                          aria-pressed={hasPaid}
                          aria-label={`${sh.person.name}, ${amount(sh.amount, cur)}, ${hasPaid ? "sudah transfer" : "belum transfer"}`}
                          className="gls flex min-h-20 md:min-h-[72px] w-full items-center gap-3 rounded-[20px] px-5 py-3 text-left transition-[background-color,transform] duration-150 active:scale-[0.99]"
                        >
                          {body}
                        </button>
                      ) : (
                        <div
                          className={cx(
                            "flex min-h-20 md:min-h-[72px] items-center gap-3 rounded-[20px] px-5 py-3",
                            isPayer ? "lime" : "gls",
                          )}
                        >
                          {body}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {people.length > 1 && (
                <p className="mt-3 px-1 text-[13px] leading-5 text-ink/55">
                  Ketuk nama yang sudah transfer, misalnya yang bayar tunai.
                  {session.share ? " Teman juga bisa menandai sendiri lewat link." : ""}
                </p>
              )}
              {split.over > 0 && (
                <p className="mt-2 px-1 text-[13px] leading-5 text-ink/55">
                  Dibulatkan ke atas per {money(split.roundTo, cur)}, terkumpul {money(split.over, cur)} lebih dari tagihan.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-screen from-55% to-transparent px-5 pt-8 pb-[max(20px,env(safe-area-inset-bottom))] md:hidden">
        <div className="pointer-events-auto mx-auto max-w-[520px]">
          <BigButton disabled={bill.items.length === 0} onClick={openShare}>
            <Send aria-hidden className="size-[18px]" strokeWidth={1.75} />
            Kirim tagihan ke grup
          </BigButton>
        </div>
      </div>

      <Sheet open={edit !== null} onClose={dismissEdit} title={editTitle}>
        {shown?.kind === "item" &&
          (() => {
            const item = bill.items.find((i) => i.id === shown.id);
            return item ? (
              <ItemForm
                key={item.id}
                item={item}
                currency={cur}
                onSave={(it) => {
                  patchBill({ items: bill.items.map((x) => (x.id === it.id ? it : x)) });
                  closeEdit();
                }}
                onRemove={() => {
                  patchBill({ items: bill.items.filter((x) => x.id !== item.id) });
                  closeEdit();
                }}
              />
            ) : null;
          })()}
        {shown?.kind === "charge" &&
          (() => {
            const c = bill.charges.find((x) => x.id === shown.id);
            return c ? (
              <ChargeForm
                key={c.id}
                charge={c}
                currency={cur}
                onSave={(nc) => {
                  patchBill({ charges: bill.charges.map((x) => (x.id === nc.id ? nc : x)) });
                  closeEdit();
                }}
                onRemove={() => {
                  patchBill({ charges: bill.charges.filter((x) => x.id !== c.id) });
                  closeEdit();
                }}
              />
            ) : null;
          })()}
        {shown?.kind === "merchant" && (
          <MerchantForm
            key={`merchant-${bill.merchant ?? ""}`}
            merchant={bill.merchant}
            onSave={(m) => {
              patchBill({ merchant: m });
              closeEdit();
            }}
          />
        )}
        {shown?.kind === "total" && (
          <TotalForm
            key={`total-${totals.payable}`}
            value={totals.payable}
            currency={cur}
            onSave={(v) => {
              patchBill({ printedTotal: v });
              closeEdit();
            }}
          />
        )}
        {shown?.kind === "person" &&
          (() => {
            const p = people.find((x) => x.id === shown.id);
            return p ? (
              <PersonForm
                key={p.id}
                person={p}
                canRemove={people.length > 1}
                onSave={(np) => {
                  patch({ people: people.map((x) => (x.id === np.id ? np : x)) });
                  closeEdit();
                }}
                onRemove={() => removePerson(p.id)}
              />
            ) : null;
          })()}
      </Sheet>

      <Sheet open={shareOpen} onClose={closeShare} title="Kirim tagihan" tone="lime">
        <ShareForm
          total={split.payable}
          currency={cur}
          subtitle={`${people.length} orang${bill.merchant ? `, ${bill.merchant}` : ""}`}
          people={people}
          payerId={payerId}
          roundTo={roundTo}
          transferInfo={transferInfo}
          onPayer={(id) => patch({ payerId: id })}
          onRound={(r) => patch({ roundTo: r })}
          onTransfer={onTransfer}
          link={shared.link}
          linkState={shared.state}
          linkError={shared.error}
          onRetryLink={shared.ensure}
          getText={() => shareText({ bill, split, payer, transferInfo, link: shared.link })}
        />
      </Sheet>
    </>
  );
}

function fmtQty(q: number) {
  return Number.isInteger(q) ? String(q) : q.toFixed(2).replace(".", ",");
}

type LinkState = "none" | "creating" | "ready" | "error";

/**
 * Keeps a shared bill in step with this browser: creates the link on demand,
 * sends edits to it, and polls who has marked themselves as paid.
 */
function useSharedBill(
  session: Session,
  split: SplitResult,
  transferInfo: string,
  setSession: React.Dispatch<React.SetStateAction<Session | null>>,
) {
  const share = session.share ?? null;
  const [state, setState] = useState<LinkState>("none");
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState<string[]>([]);
  const snapshot = useMemo(() => buildSnapshot(session, split, transferInfo), [session, split, transferInfo]);
  const snapshotKey = JSON.stringify(snapshot);
  const sentKey = useRef<string | null>(null);
  const creating = useRef(false);

  const ensure = useCallback(async () => {
    if (share || creating.current) return;
    creating.current = true;
    setState("creating");
    setError(null);
    try {
      const created = await createShare(snapshot, session.paid ?? []);
      sentKey.current = snapshotKey;
      setPaid(session.paid ?? []);
      setSession((s) => (s ? { ...s, share: created } : s));
      setState("ready");
    } catch (e) {
      setState("error");
      setError(e instanceof ShareError ? e.message : "Link gagal dibuat.");
    } finally {
      creating.current = false;
    }
  }, [share, snapshot, snapshotKey, setSession, session.paid]);

  // Send edits to the shared page, a moment after the last change.
  useEffect(() => {
    if (!share || sentKey.current === snapshotKey) return;
    const t = setTimeout(() => {
      updateShare(share, JSON.parse(snapshotKey))
        .then(() => {
          sentKey.current = snapshotKey;
        })
        .catch((e) => {
          // The link expired or isn't ours any more: forget it; the next share makes a new one.
          if (e instanceof ShareError && (e.status === 404 || e.status === 403)) {
            setSession((s) => (s ? { ...s, share: null } : s));
          }
        });
    }, 800);
    return () => clearTimeout(t);
  }, [share, snapshotKey, setSession]);

  // Who has paid: on open, when the tab comes back, and every 20 seconds.
  useEffect(() => {
    if (!share) return;
    let alive = true;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      fetchShared(share.slug)
        .then((b) => {
          if (!alive) return;
          setPaid(b.paid);
          // Keep this device's copy too, so history still knows after the link expires.
          setSession((s) => {
            if (!s) return s;
            const same = (s.paid ?? []).length === b.paid.length && b.paid.every((id) => s.paid?.includes(id));
            return same ? s : { ...s, paid: b.paid };
          });
        })
        .catch(() => undefined);
    };
    load();
    const t = setInterval(load, 20000);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, [share, setSession]);

  /** Tick someone on the shared link; shown at once, undone if the server refuses. */
  const setPaidFor = useCallback(
    (personId: string, on: boolean) => {
      if (!share) return;
      const apply = (v: boolean) =>
        setPaid((p) => (v ? (p.includes(personId) ? p : [...p, personId]) : p.filter((id) => id !== personId)));
      apply(on);
      markPaid(share.slug, personId, on).catch(() => apply(!on));
    },
    [share],
  );

  return {
    state: share ? ("ready" as const) : state,
    error,
    link: share ? shareUrl(share.slug) : null,
    paid: share ? paid : [],
    setPaidFor,
    ensure,
  };
}

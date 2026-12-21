"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, ImageUp, RotateCcw, X } from "lucide-react";
import { ReceiptPaper } from "./receipt-paper";
import { PeopleStepper, Stubs } from "./stubs";
import { prepareImage } from "@/lib/image";
import {
  billFromReceipt,
  billTotals,
  loadSaved,
  save,
  type Bill,
} from "@/lib/bill";
import type { Receipt, ReceiptCheck } from "@/lib/receipt";
import { SAMPLE_BILL } from "@/lib/sample";
import { money } from "@/lib/money";
import { splitEqually } from "@/lib/split";

type View =
  | { kind: "idle" }
  | { kind: "reading"; preview: string; startedAt: number }
  | { kind: "result"; bill: Bill; fresh: boolean }
  | { kind: "error"; message: string; preview?: string };

type ScanResponse = { receipt: Receipt; check: ReceiptCheck; attempts: number } | { error: string };

export function DividoApp() {
  const [view, setView] = useState<View>({ kind: "idle" });
  const [people, setPeople] = useState(2);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Bring back the last bill after a reload, so nobody has to scan twice.
  useEffect(() => {
    const saved = loadSaved();
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading localStorage once on mount
      setPeople(saved.people);
      setView({ kind: "result", bill: saved.bill, fresh: false });
    }
  }, []);

  useEffect(() => {
    if (view.kind === "result") save({ bill: view.bill, people });
  }, [view, people]);

  const scan = useCallback(async (file: File) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    let preview: string | undefined;
    try {
      const image = await prepareImage(file);
      preview = image.previewUrl;
      setView({ kind: "reading", preview, startedAt: Date.now() });
      window.scrollTo({ top: 0 });

      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image: image.base64, mediaType: image.mediaType }),
        signal: controller.signal,
      });
      let data: ScanResponse;
      try {
        data = (await res.json()) as ScanResponse;
      } catch {
        throw new Error(
          res.status === 413
            ? "Fotonya terlalu besar. Coba foto ulang."
            : "Server tidak menjawab dengan benar. Coba lagi.",
        );
      }
      if (!res.ok || "error" in data) {
        throw new Error("error" in data ? data.error : "Gagal membaca struk. Coba lagi.");
      }
      const bill = billFromReceipt(data.receipt);
      if (bill.items.length === 0) {
        throw new Error("Tidak ada item yang terbaca. Foto lebih dekat dan pastikan seluruh struk terlihat.");
      }
      setView({ kind: "result", bill, fresh: true });
      window.scrollTo({ top: 0 });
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
  }, []);

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void scan(file);
  };

  const reset = () => {
    abortRef.current?.abort();
    save(null);
    setView({ kind: "idle" });
  };

  // Desktop: drop or paste a photo anywhere on the page.
  useEffect(() => {
    if (view.kind === "reading") return;
    const onDrop = (e: DragEvent) => {
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      e.preventDefault();
      void scan(file);
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (file) void scan(file);
    };
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("paste", onPaste);
    };
  }, [view.kind, scan]);

  const pickCamera = () => cameraRef.current?.click();
  const pickGallery = () => galleryRef.current?.click();

  return (
    <div className="mx-auto flex min-h-svh max-w-[1180px] flex-col px-5 sm:px-8">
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
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={onFile}
      />

      <header className="flex h-16 items-center justify-between">
        <button
          type="button"
          onClick={view.kind === "reading" ? undefined : reset}
          className="rounded-md text-[19px] font-semibold tracking-[-0.01em]"
          aria-label="Divido, kembali ke awal"
        >
          Divido
        </button>
        {view.kind === "result" && (
          <button
            type="button"
            onClick={pickCamera}
            className="flex h-9 items-center gap-2 rounded-full bg-tray-600 px-4 text-[14px] text-chalk transition-colors duration-150 hover:bg-tray-500"
          >
            <Camera aria-hidden className="size-4" strokeWidth={1.75} />
            Struk baru
          </button>
        )}
      </header>

      <main className="flex flex-1 flex-col pb-16">
        {view.kind === "idle" && <Hero onCamera={pickCamera} onGallery={pickGallery} />}
        {view.kind === "reading" && (
          <Reading
            preview={view.preview}
            startedAt={view.startedAt}
            people={people}
            onPeople={setPeople}
            onCancel={reset}
          />
        )}
        {view.kind === "error" && (
          <ErrorView
            message={view.message}
            preview={view.preview}
            onCamera={pickCamera}
            onGallery={pickGallery}
          />
        )}
        {view.kind === "result" && (
          <Result
            bill={view.bill}
            fresh={view.fresh}
            people={people}
            onPeople={setPeople}
            onBill={(bill) => setView({ kind: "result", bill, fresh: false })}
          />
        )}
      </main>
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
}: {
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-12 items-center justify-center gap-2.5 rounded-full bg-paper px-6 text-[16px] font-medium text-ink shadow-[0_1px_0_rgb(255_255_255/0.4)_inset,0_6px_16px_rgb(0_0_0/0.18)] transition-[transform,background-color] duration-150 hover:bg-white active:scale-[0.97]"
    >
      {children}
    </button>
  );
}

function SecondaryButton({
  children,
  onClick,
}: {
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-12 items-center justify-center gap-2.5 rounded-full px-5 text-[16px] text-chalk ring-1 ring-chalk/20 transition-[transform,background-color] duration-150 ring-inset hover:bg-tray-600 active:scale-[0.97]"
    >
      {children}
    </button>
  );
}

function Hero({ onCamera, onGallery }: { onCamera: () => void; onGallery: () => void }) {
  return (
    <section className="grid flex-1 items-center gap-12 pt-6 lg:grid-cols-[1fr_380px] lg:gap-20 lg:pt-0">
      <div className="max-w-[38rem]">
        <h1 className="text-[40px] leading-[1.04] font-semibold tracking-[-0.025em] text-balance sm:text-[56px] lg:text-[64px]">
          Foto struknya, langsung tahu siapa bayar berapa
        </h1>
        <p className="mt-5 max-w-[30rem] text-[18px] leading-7 text-chalk-2">
          Divido membaca setiap item, pajak dan service dari foto struk, mengecek totalnya, lalu
          membagi tagihan ke semua yang ikut makan. Tanpa mengetik satu angka pun.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <PrimaryButton onClick={onCamera}>
            <Camera aria-hidden className="size-5" strokeWidth={1.75} />
            Foto struk
          </PrimaryButton>
          <SecondaryButton onClick={onGallery}>
            <ImageUp aria-hidden className="size-5" strokeWidth={1.5} />
            Pilih dari galeri
          </SecondaryButton>
        </div>
        <p className="mt-4 hidden text-[14px] text-chalk-3 lg:block">
          Di laptop, tarik foto struk ke halaman ini atau tempel dengan Ctrl+V.
        </p>
      </div>

      <div aria-label="Contoh hasil" role="img" className="mx-auto w-full max-w-[380px] select-none">
        <PrintedReceipt bill={SAMPLE_BILL} animate />
        <div className="mt-5 px-1">
          <Stubs total={billTotals(SAMPLE_BILL).payable} people={4} currency="IDR" delayMs={1700} />
        </div>
      </div>
    </section>
  );
}

/** The paper feeding out of the printer slot. */
function PrintedReceipt({
  bill,
  animate,
  editable,
  onChange,
}: {
  bill: Bill;
  animate: boolean;
  editable?: boolean;
  onChange?: (b: Bill) => void;
}) {
  return (
    <div>
      <div className="slot relative z-10 mx-[-10px] h-3 rounded-full" aria-hidden />
      <div className="-mt-1.5 overflow-hidden px-1 pb-6">
        <div className={animate ? "feed" : undefined}>
          <div className="paper-shadow">
            <div className="tear-bottom">
              <ReceiptPaper bill={bill} editable={editable} onChange={onChange} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Reading({
  preview,
  startedAt,
  people,
  onPeople,
  onCancel,
}: {
  preview: string;
  startedAt: number;
  people: number;
  onPeople: (n: number) => void;
  onCancel: () => void;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  return (
    <section className="grid flex-1 items-center gap-10 pt-4 lg:grid-cols-[380px_1fr] lg:gap-20">
      <div className="relative mx-auto w-full max-w-[380px] overflow-hidden rounded-xl bg-tray-900">
        {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
        <img
          src={preview}
          alt="Foto struk yang sedang dibaca"
          className="max-h-[38svh] w-full object-contain opacity-90 lg:max-h-[70svh]"
        />
        <div aria-hidden className="print-head pointer-events-none absolute inset-0">
          <div className="h-10 border-b-2 border-paper/80 bg-gradient-to-b from-transparent to-paper/15" />
        </div>
      </div>

      <div className="rise max-w-[30rem]" role="status" aria-live="polite">
        <h1 className="text-[32px] leading-[1.1] font-semibold tracking-[-0.02em] sm:text-[40px]">
          Membaca struk
        </h1>
        <p className="mt-3 text-[16px] leading-6 text-chalk-2">
          Biasanya 10 sampai 30 detik. Kalau angkanya tidak cocok, struk dibaca sekali lagi.
          <span className="ml-2 text-chalk-3 tabular">{seconds} dtk</span>
        </p>

        <div className="mt-10">
          <p className="text-[16px] leading-6 font-medium">Sambil menunggu, berapa orang yang ikut makan?</p>
          <div className="mt-4">
            <PeopleStepper people={people} onChange={onPeople} />
          </div>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="mt-10 flex h-10 items-center gap-2 rounded-full px-3 text-[14px] text-chalk-2 transition-colors duration-150 hover:bg-tray-600 hover:text-chalk"
        >
          <X aria-hidden className="size-4" strokeWidth={1.75} />
          Batal
        </button>
      </div>
    </section>
  );
}

function ErrorView({
  message,
  preview,
  onCamera,
  onGallery,
}: {
  message: string;
  preview?: string;
  onCamera: () => void;
  onGallery: () => void;
}) {
  return (
    <section className="grid flex-1 items-center gap-10 pt-4 lg:grid-cols-[1fr_320px] lg:gap-20">
      <div className="rise max-w-[32rem]" role="alert">
        <h1 className="text-[32px] leading-[1.1] font-semibold tracking-[-0.02em] sm:text-[40px]">
          Struknya belum terbaca
        </h1>
        <p className="mt-3 text-[17px] leading-7 text-chalk-2">{message}</p>
        <p className="mt-3 text-[15px] leading-6 text-chalk-3">
          Paling mudah terbaca: struk diratakan di meja, difoto dari atas, cukup terang, seluruh kertas masuk
          ke foto.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <PrimaryButton onClick={onCamera}>
            <RotateCcw aria-hidden className="size-5" strokeWidth={1.75} />
            Foto ulang
          </PrimaryButton>
          <SecondaryButton onClick={onGallery}>
            <ImageUp aria-hidden className="size-5" strokeWidth={1.5} />
            Pilih dari galeri
          </SecondaryButton>
        </div>
      </div>
      {preview && (
        <div className="mx-auto w-full max-w-[320px] overflow-hidden rounded-xl bg-tray-900">
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          <img src={preview} alt="Foto yang dikirim" className="max-h-[50svh] w-full object-contain opacity-80" />
        </div>
      )}
    </section>
  );
}

function Result({
  bill,
  fresh,
  people,
  onPeople,
  onBill,
}: {
  bill: Bill;
  fresh: boolean;
  people: number;
  onPeople: (n: number) => void;
  onBill: (b: Bill) => void;
}) {
  const totals = billTotals(bill);
  const split = splitEqually(totals.payable, people, bill.currency);
  return (
    <section className="grid items-start gap-10 pt-2 lg:grid-cols-[400px_1fr] lg:gap-20">
      <div className="order-2 mx-auto w-full max-w-[400px] lg:order-1">
        <PrintedReceipt bill={bill} animate={fresh} editable onChange={onBill} />
        <p className="mt-1 px-1 text-[13px] leading-5 text-chalk-3">
          Ada yang salah baca? Ketuk barisnya untuk membetulkan.
        </p>
      </div>

      <div className="order-1 lg:sticky lg:top-8 lg:order-2 lg:max-w-[30rem]">
        <p className="text-[16px] leading-6 text-chalk-2">
          {split.people === 1 ? "Dibayar satu orang" : `Dibagi rata ${split.people} orang, masing-masing`}
        </p>
        <h1 className="mt-1 text-[44px] leading-[1.05] font-semibold tracking-[-0.025em] tabular sm:text-[56px]">
          {money(split.share, bill.currency)}
        </h1>
        {totals.diff !== 0 && (
          <p className="mt-3 flex max-w-[28rem] gap-2 text-[14px] leading-5 text-stamp-soft">
            <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
            Item yang terbaca selisih {money(Math.abs(totals.diff), bill.currency)} dari total struk. Dibagi
            pakai total struk; cek rinciannya kalau mau memastikan.
          </p>
        )}
        <div className="mt-6">
          <PeopleStepper people={people} onChange={onPeople} />
        </div>
        <div className="mt-8">
          <Stubs
            total={totals.payable}
            people={people}
            currency={bill.currency}
            animate={fresh}
            delayMs={fresh ? 1500 : 0}
          />
        </div>
      </div>
    </section>
  );
}

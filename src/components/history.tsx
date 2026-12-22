"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { Mark, cx } from "./ui";
import { UNNAMED, unpaid, type HistoryEntry, type HistoryPage, type Owed } from "@/lib/history";
import { deleteHistory, hasHistory, listHistory } from "@/lib/history-client";
import { amount, money } from "@/lib/money";

const rowDate = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export type HistoryState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      entries: HistoryEntry[];
      owed: Owed[];
      openBills: number;
      next: string | null;
      loadingMore: boolean;
    };

/** This browser's saved bills. The app calls reload() whenever Home is shown. */
export function useHistory() {
  const [state, setState] = useState<HistoryState>({ status: "none" });
  const alive = useRef(true);

  const reload = useCallback(async () => {
    if (!hasHistory()) {
      setState({ status: "none" });
      return;
    }
    setState((s) => (s.status === "ready" ? s : { status: "loading" }));
    try {
      const page = await listHistory(null);
      if (!alive.current) return;
      setState(page ? fromPage(page) : { status: "none" });
    } catch {
      if (alive.current) setState((s) => (s.status === "ready" ? s : { status: "error" }));
    }
  }, []);

  const more = useCallback(async () => {
    if (state.status !== "ready" || !state.next || state.loadingMore) return;
    const cursor = state.next;
    setState({ ...state, loadingMore: true });
    try {
      const page = await listHistory(cursor);
      if (!alive.current) return;
      setState((s) =>
        s.status === "ready"
          ? { ...s, entries: [...s.entries, ...(page?.entries ?? [])], next: page?.next ?? null, loadingMore: false }
          : s,
      );
    } catch {
      if (alive.current) setState((s) => (s.status === "ready" ? { ...s, loadingMore: false } : s));
    }
  }, [state]);

  const remove = useCallback(
    async (id: string) => {
      await deleteHistory(id);
      await reload();
    },
    [reload],
  );

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  return { state, reload, more, remove };
}

function fromPage(page: HistoryPage): HistoryState {
  return {
    status: "ready",
    entries: page.entries,
    owed: page.owed?.friends ?? [],
    openBills: page.owed?.openBills ?? 0,
    next: page.next,
    loadingMore: false,
  };
}

/* ------------------------------------------------------------ owed card */

/**
 * The top card once there is history: what friends still have to transfer,
 * added up over every bill. Shown in the main currency; others are listed.
 */
export function OwedCard({ owed, openBills }: { owed: Owed[]; openBills: number }) {
  if (owed.length === 0) {
    return (
      <section aria-label="Belum transfer" className="gls mt-5 rounded-[20px] p-5 md:mt-0 md:p-6">
        <p className="text-[13px] leading-4 text-ink/60">Belum transfer</p>
        <p className="mt-2 text-[28px] leading-9 font-light tracking-[-0.8px]">Semua sudah lunas</p>
        <p className="mt-1 text-[14px] leading-5 text-ink/60">Semua tagihan di riwayat sudah ditransfer</p>
      </section>
    );
  }

  const main = owed[0].currency;
  const inMain = owed.filter((o) => o.currency === main);
  const total = inMain.reduce((a, o) => a + o.amount, 0);
  const shown = owed.slice(0, 5);
  const rest = owed.slice(5);
  const tones = ["bg-lime", "bg-ink", "bg-ink/25"];

  return (
    <section aria-label="Belum transfer" className="gls mt-5 rounded-[20px] p-5 md:mt-0 md:p-6">
      <div className="flex items-center justify-between text-[13px] leading-4 text-ink/60">
        <span>Belum transfer</span>
        <span className="flex h-6 items-center rounded-xl bg-lime/14 px-2.5 text-[12px] font-medium text-lime">
          {openBills} tagihan
        </span>
      </div>
      <p className="mt-2 text-[52px] leading-[60px] font-light tracking-[-2.4px] tabular">{money(total, main)}</p>
      <p className="mt-1 text-[14px] leading-5 text-ink/60">masih harus ditransfer ke yang bayar</p>
      <div aria-hidden className="mt-5 flex gap-1">
        {inMain.map((o, i) => (
          <i
            key={o.name}
            className={cx("h-1.5 rounded-full", o.name === UNNAMED ? "bg-ink/12" : tones[i % 3])}
            style={{ flexGrow: o.amount, flexBasis: 0 }}
          />
        ))}
      </div>
      <ul className="mt-4 flex flex-col gap-2.5">
        {shown.map((o, i) => (
          <li key={`${o.currency}:${o.name}`} className="flex items-center gap-3">
            <Mark name={o.name === UNNAMED ? "?" : o.name} index={o.name === UNNAMED ? 2 : i} size={28} />
            <span className="min-w-0 flex-1">
              <span className={cx("block truncate text-[14px] leading-5", o.name === UNNAMED ? "text-ink/55" : "text-ink/80")}>
                {o.name}
              </span>
            </span>
            <span className="flex-none text-[12px] text-ink/55 tabular">{o.bills} tagihan</span>
            <span className="w-[92px] flex-none text-right font-mono text-[14px] tabular">{amount(o.amount, o.currency)}</span>
          </li>
        ))}
      </ul>
      {rest.length > 0 && (
        <p className="mt-3 text-[13px] leading-5 text-ink/55">
          Dan {rest.length} orang lagi,{" "}
          {money(
            rest.filter((o) => o.currency === main).reduce((a, o) => a + o.amount, 0),
            main,
          )}
        </p>
      )}
    </section>
  );
}

export function OwedCardPlaceholder({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  return (
    <section
      aria-label="Belum transfer"
      aria-busy={!failed}
      className="gls mt-5 md:mt-0 flex h-[236px] flex-col rounded-[20px] p-5"
    >
      <p className="text-[13px] leading-4 text-ink/60">Belum transfer</p>
      {failed ? (
        <div className="mt-auto" role="alert">
          <p className="text-[15px] leading-[22px]">Riwayat belum bisa dimuat. Cek koneksi lalu coba lagi.</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 flex h-11 items-center rounded-[22px] bg-ink/10 px-5 text-[15px] transition-colors duration-150 hover:bg-ink/15"
          >
            Coba lagi
          </button>
        </div>
      ) : (
        <>
          <span className="mt-3 block h-[52px] w-2/3 rounded-2xl bg-ink/6" />
          <span className="mt-6 block h-1.5 rounded-full bg-ink/6" />
          <span className="mt-6 block h-4 w-1/2 rounded-lg bg-ink/6" />
          <span className="mt-3 block h-4 w-2/5 rounded-lg bg-ink/6" />
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------ rows */

function status(e: HistoryEntry) {
  const left = unpaid(e);
  if (e.people.length < 2) return { text: "Dibayar sendiri", done: true };
  if (left.length === 0) return { text: "Lunas", done: true };
  return { text: `${left.length} belum transfer, ${amount(e.outstanding, e.currency)}`, done: false };
}

export function HistoryRow({
  entry,
  onOpen,
  onDelete,
}: {
  entry: HistoryEntry;
  onOpen: (id: string) => void;
  onDelete?: (id: string) => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const s = status(entry);
  const title = entry.merchant || "Struk tanpa nama";

  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  return (
    <li className="gls flex min-h-20 items-center gap-1 rounded-[20px] pr-2">
      <button
        type="button"
        onClick={() => onOpen(entry.id)}
        className="flex min-h-20 min-w-0 flex-1 items-center gap-3 rounded-[20px] py-3 pl-5 text-left transition-colors duration-150 hover:bg-white/5"
      >
        <span className="min-w-0 flex-1 @2xl:grid @2xl:grid-cols-[1.4fr_1fr_1.4fr] @2xl:items-center @2xl:gap-4">
          <span className="block truncate text-[16px] leading-5 font-medium">{title}</span>
          <span
            className="mt-0.5 block truncate text-[12px] leading-4 text-ink/60 @2xl:mt-0 @2xl:text-[14px] @2xl:leading-5"
            suppressHydrationWarning
          >
            {rowDate.format(new Date(entry.scannedAt))}
          </span>
          <span
            className={cx(
              "mt-1 block truncate text-[12px] leading-4 @2xl:mt-0 @2xl:text-[14px] @2xl:leading-5",
              s.done ? "text-lime" : "text-ink/70",
            )}
          >
            {s.text}
          </span>
        </span>
        <span className="flex-none font-mono text-[15px] tabular">{amount(entry.total, entry.currency)}</span>
        {!onDelete && <ChevronRight aria-hidden className="size-4 flex-none text-ink/35" strokeWidth={1.75} />}
      </button>
      {onDelete &&
        (confirming ? (
          <button
            type="button"
            disabled={deleting}
            onClick={async () => {
              setDeleting(true);
              try {
                await onDelete(entry.id);
              } catch {
                // stays in the list; the row is still there to try again
              } finally {
                setDeleting(false);
                setConfirming(false);
              }
            }}
            className="flex h-10 flex-none items-center rounded-[12px] bg-warn/15 px-3 text-[13px] font-medium text-warn transition-colors duration-150 hover:bg-warn/25 disabled:opacity-50"
          >
            {deleting ? "Menghapus" : "Hapus"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={`Hapus ${title} dari riwayat`}
            className="grid size-10 flex-none place-items-center rounded-full text-ink/55 transition-colors duration-150 hover:bg-white/5 hover:text-ink"
          >
            <Trash2 aria-hidden className="size-4" strokeWidth={1.75} />
          </button>
        ))}
    </li>
  );
}

/* ------------------------------------------------------------ full list */

export function HistoryView({
  history,
  onOpen,
  onBack,
  onDeleted,
}: {
  history: ReturnType<typeof useHistory>;
  onOpen: (id: string) => void;
  onBack: () => void;
  onDeleted: (id: string) => void;
}) {
  const { state, more, remove, reload } = history;
  return (
    <div className="rise">
      <button type="button" onClick={onBack} aria-label="Kembali" className="cb gls md:hidden">
        <ChevronLeft aria-hidden className="size-5" strokeWidth={1.75} />
      </button>
      <h1 className="mt-4 text-[26px] leading-8 font-medium tracking-[-0.8px] md:mt-0 md:text-[32px] md:leading-10">Riwayat</h1>
      <p className="mt-1 text-[14px] leading-5 text-ink/60">
        Tersimpan di browser ini. Kalau data situs dihapus, riwayat ikut hilang.
      </p>

      {state.status === "loading" && (
        <p className="mt-5 px-1 text-[14px] text-ink/60" role="status">
          Memuat riwayat
        </p>
      )}
      {state.status === "error" && (
        <div className="gls mt-5 rounded-[20px] p-5" role="alert">
          <p className="text-[15px] leading-[22px]">Riwayat belum bisa dimuat. Cek koneksi lalu coba lagi.</p>
          <button
            type="button"
            onClick={() => void reload()}
            className="mt-3 flex h-11 items-center rounded-[22px] bg-ink/10 px-5 text-[15px] transition-colors duration-150 hover:bg-ink/15"
          >
            Coba lagi
          </button>
        </div>
      )}
      {(state.status === "none" || (state.status === "ready" && state.entries.length === 0)) && (
        <p className="mt-5 px-1 text-[14px] leading-5 text-ink/60">Belum ada tagihan. Setiap struk yang difoto masuk ke sini.</p>
      )}
      {state.status === "ready" && state.entries.length > 0 && (
        <>
          <ul className="@container mt-5 flex flex-col gap-2">
            {state.entries.map((e) => (
              <HistoryRow
                key={e.id}
                entry={e}
                onOpen={onOpen}
                onDelete={async (id) => {
                  await remove(id);
                  onDeleted(id);
                }}
              />
            ))}
          </ul>
          {state.next && (
            <button
              type="button"
              onClick={() => void more()}
              disabled={state.loadingMore}
              className="mx-auto mt-4 flex h-11 items-center rounded-[22px] bg-ink/10 px-5 text-[15px] transition-colors duration-150 hover:bg-ink/15 disabled:opacity-50"
            >
              {state.loadingMore ? "Memuat" : "Muat lagi"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

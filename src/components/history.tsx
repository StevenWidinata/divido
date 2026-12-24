"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, Trash2 } from "lucide-react";
import { Stamp, cx } from "./ui";
import { UNNAMED, unpaid, type HistoryEntry, type HistoryPage, type Owed } from "@/lib/history";
import { deleteHistory, hasHistory, listHistory } from "@/lib/history-client";
import { amount, money } from "@/lib/money";

const rowDate = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" });
const monthFmt = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" });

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
      <section aria-label="Belum transfer" className="receipt">
        <div className="paper flex items-center justify-between gap-4 px-6 pt-6 pb-8 md:px-8">
          <div>
            <p className="title">Tidak ada utang</p>
            <p className="mt-1 text-[16px] leading-[22px] text-ink/70">Semua teman sudah transfer</p>
          </div>
          <Stamp />
        </div>
      </section>
    );
  }

  const main = owed[0].currency;
  const inMain = owed.filter((o) => o.currency === main);
  const total = inMain.reduce((a, o) => a + o.amount, 0);
  const shown = owed.slice(0, 5);
  const rest = owed.slice(5);

  return (
    <section aria-labelledby="owed-title" className="receipt">
      <div className="paper px-6 pt-5 pb-7 md:px-8 md:pt-7">
        <h2 id="owed-title" className="text-[16px] leading-5">
          Belum ditransfer, dari {openBills} tagihan
        </h2>
        <p className="figure mt-2">{money(total, main)}</p>
        <ul className="mt-4 border-t border-dashed border-ink/40 pt-3">
          {shown.map((o) => (
            <li key={`${o.currency}:${o.name}`} className="flex min-h-10 items-center gap-3 text-[17px] leading-[22px]">
              <span className={cx("min-w-0 flex-1 truncate", o.name === UNNAMED ? "text-ink/70" : "font-medium")}>{o.name}</span>
              {o.bills > 1 && <span className="flex-none text-[15px] text-ink/70">{o.bills} tagihan</span>}
              <span className="min-w-[80px] flex-none text-right">{amount(o.amount, o.currency)}</span>
            </li>
          ))}
        </ul>
        {rest.length > 0 && (
          <p className="mt-2 text-[15px] leading-5 text-ink/70">
            Dan {rest.length} orang lagi,{" "}
            {money(
              rest.filter((o) => o.currency === main).reduce((a, o) => a + o.amount, 0),
              main,
            )}
          </p>
        )}
      </div>
    </section>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert">
      <p className="text-[17px] leading-6">Riwayat belum bisa dimuat. Cek koneksi lalu coba lagi.</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 h-11 rounded-[8px] bg-ink/8 px-5 text-[16px] font-medium transition-colors duration-150 hover:bg-ink/12"
      >
        Coba lagi
      </button>
    </div>
  );
}

export function OwedCardPlaceholder({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  return (
    <section aria-label="Belum ditransfer" aria-busy={!failed} className="receipt">
      <div className={cx("paper px-6 pt-6 pb-8 md:px-8", !failed && "min-h-[256px]")}>
        {failed ? (
          <LoadFailed onRetry={onRetry} />
        ) : (
          <>
            <span className="sr-only">Memuat riwayat…</span>
            <span className="block h-5 w-1/2 rounded-[4px] bg-ink/6" />
            <span className="mt-3 block h-14 w-2/3 rounded-[4px] bg-ink/6" />
            <span className="mt-8 block h-5 rounded-[4px] bg-ink/6" />
            <span className="mt-4 block h-5 rounded-[4px] bg-ink/6" />
          </>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ rows */

function status(e: HistoryEntry) {
  const left = unpaid(e);
  if (e.people.length < 2) return { text: "Dibayar sendiri", done: true };
  if (left.length === 0) return { text: "Lunas", done: true };
  const names = left.length <= 2 ? left.map((p) => p.name).join(" dan ") : `${left.length} orang`;
  return { text: `${names} belum transfer`, done: false };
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
  const [failed, setFailed] = useState(false);
  const s = status(entry);
  const title = entry.merchant || "Tagihan tanpa nama";

  const remove = async () => {
    if (!onDelete) return;
    setDeleting(true);
    setFailed(false);
    try {
      await onDelete(entry.id);
    } catch {
      setFailed(true);
    } finally {
      setDeleting(false);
      setConfirming(false);
    }
  };

  return (
    <li>
      <div className="flex min-h-[76px] items-center">
        <button
          type="button"
          onClick={() => onOpen(entry.id)}
          className="flex min-h-[76px] min-w-0 flex-1 items-center gap-3 rounded-[12px] py-3 pr-4 pl-5 text-left -outline-offset-2 transition-colors duration-150 hover:bg-ink/5"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[17px] leading-[22px] font-medium">{title}</span>
            <span className={cx("mt-0.5 block text-[15px] leading-5", s.done ? "text-done" : "text-ink/70")}>{s.text}</span>
          </span>
          <span className="flex-none text-right">
            <span className="block text-[17px] leading-[22px]">{amount(entry.total, entry.currency)}</span>
            <span className="mt-0.5 block text-[15px] leading-5 text-ink/70" suppressHydrationWarning>
              {rowDate.format(new Date(entry.scannedAt))}
            </span>
          </span>
        </button>
        {onDelete && (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={`Hapus ${title} dari riwayat`}
            className={cx(
              "mr-1 grid size-11 flex-none place-items-center rounded-[8px] text-ink/70 transition-colors duration-150 hover:bg-ink/5 hover:text-ink",
              confirming && "invisible",
            )}
          >
            <Trash2 aria-hidden className="size-[18px]" strokeWidth={1.75} />
          </button>
        )}
      </div>
      {confirming && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 px-5 pb-3" role="group" aria-label={`Hapus ${title}`}>
          <p className="text-[15px] leading-5">Hapus dari riwayat? Tidak bisa dikembalikan.</p>
          <span className="-mx-3 flex">
            <button
              type="button"
              autoFocus
              disabled={deleting}
              onClick={() => setConfirming(false)}
              className="h-11 rounded-[8px] px-3 text-[16px] transition-colors duration-150 hover:bg-ink/5"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={remove}
              className="h-11 rounded-[8px] px-3 text-[16px] font-semibold text-warn transition-colors duration-150 hover:bg-warn/10 disabled:opacity-50"
            >
              {deleting ? "Menghapus…" : "Hapus"}
            </button>
          </span>
        </div>
      )}
      {failed && (
        <p role="alert" className="px-5 pb-3 text-[15px] leading-5 text-warn">
          Belum terhapus. Cek koneksi lalu coba lagi.
        </p>
      )}
    </li>
  );
}

/* ------------------------------------------------------------ full list */

/** Newest first already; split where the month changes. */
function byMonth(entries: HistoryEntry[]) {
  const months: { label: string; entries: HistoryEntry[] }[] = [];
  for (const e of entries) {
    const label = monthFmt.format(new Date(e.scannedAt));
    const last = months[months.length - 1];
    if (last?.label === label) last.entries.push(e);
    else months.push({ label, entries: [e] });
  }
  return months;
}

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
  const empty = state.status === "none" || (state.status === "ready" && state.entries.length === 0);
  return (
    <div className="rise max-w-[760px]">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Kembali ke awal" className="cb gls md:hidden">
          <ChevronLeft aria-hidden className="size-5" strokeWidth={1.75} />
        </button>
        <h1 className="title">Riwayat</h1>
      </div>

      {state.status === "loading" && (
        <div role="status" className="gls mt-6 divide-y divide-ink/10 rounded-[12px]">
          <span className="sr-only">Memuat riwayat…</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex h-[76px] items-center justify-between px-5">
              <span className="h-5 w-2/5 rounded-[4px] bg-ink/6" />
              <span className="h-5 w-16 rounded-[4px] bg-ink/6" />
            </div>
          ))}
        </div>
      )}
      {state.status === "error" && (
        <div className="gls mt-6 rounded-[12px] p-5">
          <LoadFailed onRetry={() => void reload()} />
        </div>
      )}
      {empty && (
        <div className="mt-4">
          <p className="max-w-[44ch] text-[18px] leading-[26px]">
            Belum ada tagihan. Setiap tagihan yang kamu bagi tersimpan di sini, lengkap dengan siapa yang belum transfer.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="sun mt-5 h-14 rounded-[10px] px-6 text-[18px] font-semibold transition-transform duration-150 active:scale-[0.98]"
          >
            Bagi tagihan pertama
          </button>
        </div>
      )}
      {state.status === "ready" && state.entries.length > 0 && (
        <>
          {byMonth(state.entries).map((m) => (
            <section key={m.label} aria-label={m.label} className="mt-6">
              <h2 className="cap">{m.label}</h2>
              <ul className="gls mt-3 divide-y divide-ink/10 rounded-[12px]">
                {m.entries.map((e) => (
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
            </section>
          ))}
          {state.next && (
            <button
              type="button"
              onClick={() => void more()}
              disabled={state.loadingMore}
              className="mt-4 h-12 w-full rounded-[10px] bg-ink/8 text-[16px] font-medium transition-colors duration-150 hover:bg-ink/12 disabled:opacity-50"
            >
              {state.loadingMore ? "Memuat…" : "Muat lagi"}
            </button>
          )}
          <p className="mt-6 max-w-[60ch] text-[15px] leading-[22px] text-ink/80">
            Tersimpan di browser ini. Kalau data situs dihapus, riwayat ikut hilang.
          </p>
        </>
      )}
    </div>
  );
}

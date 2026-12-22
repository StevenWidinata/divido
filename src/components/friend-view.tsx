"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Copy, Landmark, RotateCcw } from "lucide-react";
import { BRAND, BigButton, Mark, PAGE, Rolling, Shell, cx } from "./ui";
import { amount, money } from "@/lib/money";
import type { SharedBill } from "@/lib/shared";
import { ShareError, fetchShared, markPaid } from "@/lib/shared-client";

const dateFmt = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long" });

function Page({ children }: { children: React.ReactNode }) {
  return (
    <Shell
      brand={
        <Link href="/" className={BRAND}>
          Divido
        </Link>
      }
    >
      <div className="absolute inset-0 z-10 overflow-y-auto overscroll-contain">
        <div className={PAGE}>{children}</div>
      </div>
    </Shell>
  );
}

export function FriendLoading() {
  return (
    <Page>
      <div role="status" aria-live="polite" className="max-w-[560px]">
        <p className="cap">Membuka tagihan</p>
        <div className="mt-2 h-8 w-48 rounded-lg bg-ink/8" />
        <div className="gls mt-5 h-[220px] rounded-[20px]" />
        <div className="gls mt-4 h-20 rounded-[20px]" />
        <div className="gls mt-2 h-20 rounded-[20px]" />
      </div>
    </Page>
  );
}

export function FriendMissing({ reason }: { reason: "missing" | "error" }) {
  return (
    <Page>
      <div className="max-w-[560px]">
        <h1 className="text-[26px] leading-8 font-medium tracking-[-0.8px]">
          {reason === "missing" ? "Tagihan tidak ditemukan" : "Tagihan belum bisa dibuka"}
        </h1>
        <div className="gls mt-5 flex gap-3 rounded-[20px] p-5" role="alert">
          <AlertTriangle aria-hidden className="mt-0.5 size-[18px] flex-none text-warn" strokeWidth={1.75} />
          <p className="text-[15px] leading-[22px]">
            {reason === "missing"
              ? "Link ini salah ketik, sudah dihapus, atau lewat 90 hari. Minta link baru ke yang membagikan."
              : "Server sedang bermasalah. Coba buka lagi sebentar lagi."}
          </p>
        </div>
        <Link
          href="/"
          className="lime mt-4 flex h-14 items-center justify-center rounded-[14px] text-[16px] font-medium transition-transform duration-150 active:scale-[0.98]"
        >
          Bagi tagihanmu sendiri
        </Link>
      </div>
    </Page>
  );
}

const meKey = (slug: string) => `divido:me:${slug}`;

/** Copies a bank or e-wallet number: the longest run of digits, or the whole text. */
function accountNumber(info: string) {
  const runs = info.replace(/[\s-]/g, " ").match(/\d[\d ]{5,}\d/g) ?? [];
  const best = runs.map((r) => r.replace(/\s/g, "")).sort((a, b) => b.length - a.length)[0];
  return best ?? info;
}

export function FriendView({ slug, initial }: { slug: string; initial: SharedBill }) {
  const [bill, setBill] = useState(initial);
  const [meId, setMeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const s = bill.snapshot;
  const cur = s.currency;
  const payer = s.people.find((p) => p.id === s.payerId) ?? null;
  const me = s.people.find((p) => p.id === meId) ?? null;
  const meIsPayer = !!me && me.id === payer?.id;
  const iPaid = !!me && bill.paid.includes(me.id);
  const owing = s.people.filter((p) => p.id !== payer?.id);
  const paidCount = owing.filter((p) => bill.paid.includes(p.id)).length;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(meKey(slug));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring this device's choice after hydration
      if (saved && initial.snapshot.people.some((p) => p.id === saved)) setMeId(saved);
    } catch {
      // storage unavailable: the visitor picks their name again
    }
  }, [slug, initial]);

  const chooseMe = (id: string) => {
    setMeId(id);
    try {
      localStorage.setItem(meKey(slug), id);
    } catch {
      // ignore
    }
  };

  const refresh = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    fetchShared(slug)
      .then(setBill)
      .catch(() => undefined);
  }, [slug]);

  useEffect(() => {
    const t = setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refresh]);

  const togglePaid = async (personId: string, paid: boolean) => {
    setBusy(true);
    setError(null);
    const before = bill.paid;
    setBill((b) => ({ ...b, paid: paid ? [...new Set([...b.paid, personId])] : b.paid.filter((x) => x !== personId) }));
    try {
      await markPaid(slug, personId, paid);
    } catch (e) {
      setBill((b) => ({ ...b, paid: before }));
      setError(e instanceof ShareError ? e.message : "Gagal menyimpan. Coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  const copyAccount = async () => {
    try {
      await navigator.clipboard.writeText(accountNumber(s.transferInfo));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: the number is on screen to copy by hand
    }
  };

  return (
    <Page>
      <div className="rise">
        <p className="cap" suppressHydrationWarning>
          {dateFmt.format(new Date(s.scannedAt))}
        </p>
        <h1 className="mt-0.5 truncate text-[26px] leading-8 font-medium tracking-[-0.8px] md:text-[32px] md:leading-10">{s.merchant || "Patungan makan"}</h1>

        <div className="md:mt-6 md:grid md:grid-cols-2 md:items-start md:gap-6 lg:gap-8">
          <div className="min-w-0">
            <section className="gls mt-4 rounded-[20px] p-5 md:mt-0 md:p-6">
              <div className="flex items-center justify-between gap-3 text-[13px] leading-4 text-ink/60">
                <span>{me ? (meIsPayer ? "Kamu bayar ke kasir" : "Bagian kamu") : "Total tagihan"}</span>
                {me && !meIsPayer ? (
                  <span
                    className={cx(
                      "flex h-6 items-center gap-1 rounded-xl px-2.5 text-[12px] font-medium",
                      iPaid ? "bg-lime/14 text-lime" : "bg-warn/15 text-warn",
                    )}
                  >
                    {iPaid && <Check aria-hidden className="size-3" strokeWidth={2.5} />}
                    {iPaid ? "Sudah transfer" : "Belum transfer"}
                  </span>
                ) : (
                  <span className="flex h-6 items-center rounded-xl bg-lime/14 px-2.5 text-[12px] font-medium text-lime">
                    {s.people.length} orang
                  </span>
                )}
              </div>
              <Rolling
                text={money(me && !meIsPayer ? me.amount : s.total, cur)}
                className="mt-2 text-[52px] leading-[60px] font-light tracking-[-2.4px] tabular"
              />
              <p className="mt-1 text-[14px] leading-5 text-ink/60">
                {me
                  ? meIsPayer
                    ? `Total ${money(s.total, cur)}, tunggu transfer dari teman`
                    : payer
                      ? `transfer ke ${payer.name}`
                      : `dari total ${money(s.total, cur)}`
                  : "Pilih nama kamu di bawah"}
              </p>
              {owing.length > 0 && payer && (
                <>
                  <div aria-hidden className="mt-5 flex gap-1">
                    {owing.map((p) => (
                      <i
                        key={p.id}
                        className={cx(
                          "h-1.5 flex-1 rounded-full transition-colors duration-300",
                          bill.paid.includes(p.id) ? "bg-lime" : "bg-ink/14",
                        )}
                      />
                    ))}
                  </div>
                  <p className="mt-2 text-[12px] leading-4 text-ink/55 tabular">
                    {paidCount} dari {owing.length} sudah transfer ke {payer.name}
                  </p>
                </>
              )}
            </section>

            <p className="cap mt-6">Kamu yang mana?</p>
            <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Kamu yang mana?">
              {s.people.map((p, i) => {
                const on = p.id === meId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => chooseMe(p.id)}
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
            </div>

            {me && !meIsPayer && (
              <div className="mt-4">
                {s.transferInfo && payer && (
                  <div className="lime flex min-h-24 items-center gap-3 rounded-[20px] px-5 py-3">
                    <span className="grid size-11 flex-none place-items-center rounded-full bg-screen text-lime">
                      <Landmark aria-hidden className="size-5" strokeWidth={1.75} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] leading-4 text-[var(--on-lime-60)]">Transfer ke {payer.name}</span>
                      <span className="mt-0.5 block text-[16px] leading-5 font-medium break-words">{s.transferInfo}</span>
                    </span>
                    <button
                      type="button"
                      onClick={copyAccount}
                      aria-label="Salin nomor rekening"
                      className="grid size-10 flex-none place-items-center rounded-full bg-[var(--on-lime-08)]"
                    >
                      {copied ? (
                        <Check aria-hidden className="size-[18px]" strokeWidth={2} />
                      ) : (
                        <Copy aria-hidden className="size-[18px]" strokeWidth={1.75} />
                      )}
                    </button>
                  </div>
                )}
                <div className="mt-2">
                  {iPaid ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => togglePaid(me.id, false)}
                      className="gls flex h-14 w-full items-center justify-center gap-2 rounded-[14px] text-[15px] text-ink/80 transition-transform duration-150 active:scale-[0.98] disabled:opacity-50"
                    >
                      <RotateCcw aria-hidden className="size-4" strokeWidth={1.75} />
                      Batalkan tanda sudah transfer
                    </button>
                  ) : (
                    <BigButton onClick={() => togglePaid(me.id, true)} disabled={busy}>
                      <Check aria-hidden className="size-[18px]" strokeWidth={2} />
                      Tandai sudah transfer
                    </BigButton>
                  )}
                </div>
                {error && (
                  <p role="alert" className="mt-2 flex gap-2 px-1 text-[13px] leading-5 text-warn">
                    <AlertTriangle aria-hidden className="mt-0.5 size-4 flex-none" strokeWidth={1.75} />
                    {error}
                  </p>
                )}
                {s.mode === "items" && me.lines.length > 0 && (
                  <div className="gls mt-4 rounded-[20px] p-2">
                    <p className="cap px-3 pt-3 pb-1">Yang kamu makan</p>
                    <ul>
                      {me.lines.map((l, i) => (
                        <li key={i} className="flex h-11 items-center justify-between px-3 text-[14px]">
                          <span className="truncate">{l.name}</span>
                          {l.sharedBy > 1 && <span className="flex-none text-[12px] text-ink/55">dibagi {l.sharedBy}</span>}
                        </li>
                      ))}
                    </ul>
                    <p className="px-3 pb-3 text-[12px] leading-4 text-ink/55">Sudah termasuk bagian pajak, service dan diskon</p>
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="min-w-0">
            <p className="cap mt-6 md:mt-0">Semua orang</p>
            <ul className="mt-2 flex flex-col gap-2">
              {s.people.map((p, i) => {
                const isPayer = p.id === payer?.id && s.people.length > 1;
                const hasPaid = bill.paid.includes(p.id);
                return (
                  <li
                    key={p.id}
                    className={cx(
                      "flex min-h-20 items-center gap-3 rounded-[20px] px-5 py-3 md:min-h-[72px]",
                      isPayer ? "lime" : "gls",
                    )}
                  >
                    {isPayer ? (
                      <span className="grid size-11 flex-none place-items-center rounded-full bg-screen text-lime">
                        <Check aria-hidden className="size-5" strokeWidth={2} />
                      </span>
                    ) : (
                      <Mark name={p.name} index={i} size={44} />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] leading-5 font-medium">
                        {p.name}
                        {p.id === meId && <span className="font-normal opacity-60"> (kamu)</span>}
                      </span>
                      <span
                        className={cx(
                          "mt-0.5 block truncate text-[12px] leading-4",
                          isPayer ? "text-[var(--on-lime-60)]" : hasPaid ? "text-lime" : "text-ink/60",
                        )}
                      >
                        {isPayer ? "Bayar ke kasir" : hasPaid ? "Sudah transfer" : "Belum transfer"}
                      </span>
                    </span>
                    <span className={cx("font-mono text-[15px] tabular", hasPaid && !isPayer && "text-ink/55 line-through")}>
                      {amount(p.amount, cur)}
                    </span>
                    {meIsPayer && !isPayer && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => togglePaid(p.id, !hasPaid)}
                        aria-pressed={hasPaid}
                        aria-label={hasPaid ? `Batalkan, ${p.name} belum transfer` : `Tandai ${p.name} sudah transfer`}
                        className={cx(
                          "grid size-8 flex-none place-items-center rounded-full transition-colors duration-150",
                          hasPaid ? "bg-lime text-screen" : "shadow-[inset_0_0_0_1.5px_rgba(243,242,233,.3)] hover:bg-white/5",
                        )}
                      >
                        {hasPaid && <Check aria-hidden className="size-4" strokeWidth={2.5} />}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {s.over > 0 && (
              <p className="mt-3 px-1 text-[13px] leading-5 text-ink/55">
                Dibulatkan ke atas per {money(s.roundTo, cur)}, terkumpul {money(s.over, cur)} lebih dari tagihan.
              </p>
            )}

            <p className="cap mt-6">Rincian struk</p>
            <div className="gls mt-2 rounded-[20px] p-2">
              <ul>
                {s.items.map((it, i) => (
                  <li key={i} className="flex min-h-12 items-center gap-3 px-3 py-1.5 text-[14px]">
                    <span className="w-7 flex-none font-mono text-[12px] text-ink/55">{it.quantity}x</span>
                    <span className="min-w-0 flex-1">{it.name}</span>
                    <span className="font-mono tabular">{amount(it.lineTotal, cur)}</span>
                  </li>
                ))}
              </ul>
              <div className="mx-3 my-1 h-px bg-ink/10" />
              {s.charges.map((c, i) => (
                <div key={i} className="flex h-10 items-center justify-between px-3 text-[14px] text-ink/60">
                  <span>{c.label}</span>
                  <span className="font-mono tabular">{amount(c.amount, cur)}</span>
                </div>
              ))}
              <div className="flex h-14 items-center justify-between px-3">
                <span className="text-[16px] font-medium">Total</span>
                <span className="font-mono text-[17px] text-lime tabular">{money(s.total, cur)}</span>
              </div>
            </div>
          </div>
        </div>

        <Link
          href="/"
          className="mx-auto mt-6 flex h-11 w-fit items-center rounded-[22px] px-5 text-[14px] text-ink/55 transition-colors duration-150 hover:text-ink"
        >
          Bagi tagihanmu sendiri dengan Divido
        </Link>
      </div>
    </Page>
  );
}

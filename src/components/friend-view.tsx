"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Copy, Lock } from "lucide-react";
import { ItemLine } from "./item-line";
import { BRAND, BigButton, Mark, PAGE, PaidLine, Rolling, Shell, Stamp, cx } from "./ui";
import { amount, money } from "@/lib/money";
import { servings } from "@/lib/split";
import { personColor } from "@/lib/people";
import { applyPicks, openItems, pickableItems, snapshotAssignments, type Picks } from "@/lib/picks";
import type { SharedBill } from "@/lib/shared";
import { ShareError, fetchShared, markPaid, savePicks } from "@/lib/shared-client";

const dateFmt = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long" });

function Page({ children }: { children: React.ReactNode }) {
  return (
    <Shell
      brand={
        <Link href="/" translate="no" className={BRAND}>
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
      <div role="status">
        <p className="title">Membuka tagihan</p>
        <div className="receipt mt-5 max-w-[440px] md:mt-8">
          <div className="paper h-[280px] px-5 pt-5">
            <div className="h-9 w-32 rounded-[6px] bg-ink/6" />
            <div className="mt-8 h-14 w-52 rounded-[6px] bg-ink/6" />
            <div className="mt-8 h-6 w-full rounded-[6px] bg-ink/6" />
          </div>
        </div>
      </div>
    </Page>
  );
}

export function FriendMissing({ reason }: { reason: "missing" | "error" }) {
  return (
    <Page>
      <div className="max-w-[480px] md:pt-10">
        <h1 className="title">{reason === "missing" ? "Tagihan tidak ditemukan" : "Tagihan belum bisa dibuka"}</h1>
        <p className="mt-3 text-[18px] leading-[26px]">
          {reason === "missing"
            ? "Link ini salah ketik, sudah dihapus, atau lewat 90 hari. Minta link baru ke yang membagikan."
            : "Server sedang bermasalah. Coba buka lagi sebentar lagi."}
        </p>
        <Link
          href="/"
          className="sun mt-6 flex h-14 items-center justify-center rounded-[10px] text-[18px] font-semibold transition-transform duration-150 active:scale-[0.98]"
        >
          Bagi tagihanmu sendiri
        </Link>
      </div>
    </Page>
  );
}

type Line = SharedBill["snapshot"]["people"][number]["lines"][number];

/** How much of an item was this friend's, or nothing to add when it was all theirs. */
function portionNote(l: Line) {
  if (l.rest) return `sisa ${l.rest} dibagi ${l.sharedBy} orang`;
  if (l.count) return `${l.count} porsi`;
  if (l.parts) return `${l.parts} dari ${l.sharedBy} bagian`;
  return l.sharedBy > 1 ? `dibagi ${l.sharedBy} orang` : null;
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

  // Taps show at once and are saved one request at a time; the last state always wins.
  const [draft, setDraft] = useState<Picks | null>(null);
  const waiting = useRef<{ personId: string; picks: Picks; join: string[] } | null>(null);
  const [short, setShort] = useState<{ name: string; canJoin: boolean } | null>(null);
  const saving = useRef(false);
  const edits = useRef(0);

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

  const forgetMe = () => {
    setMeId(null);
    setError(null);
    setDraft(null);
    setShort(null);
    try {
      localStorage.removeItem(meKey(slug));
    } catch {
      // ignore
    }
  };

  const refresh = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    const before = edits.current;
    fetchShared(slug)
      .then((b) => {
        // An answer from before the latest tap would undo it on screen.
        if (!saving.current && edits.current === before) setBill(b);
      })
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

  const sendPicks = async () => {
    if (saving.current) return;
    saving.current = true;
    let failed = false;
    setError(null);
    try {
      while (waiting.current) {
        const sending = waiting.current;
        const saved = await savePicks(slug, sending.personId, sending.picks, sending.join);
        const missed = saved.snapshot.items.find((i) => i.id === saved.short[0]);
        if (missed) setShort({ name: missed.name, canJoin: !missed.owners?.includes(sending.personId) });
        if (waiting.current === sending) {
          waiting.current = null;
          setBill(saved);
          setDraft(null);
        }
      }
    } catch (e) {
      // Often because the bill was just locked or closed: show how it is now.
      failed = true;
      waiting.current = null;
      setDraft(null);
      setError(e instanceof ShareError ? e.message : "Pilihanmu gagal disimpan. Coba lagi.");
    } finally {
      saving.current = false;
      if (failed) refresh();
    }
  };

  const items = pickableItems(s);
  const picking = !!items && !!me && !bill.paid.includes(me.id);
  const saved = items ? snapshotAssignments(items) : {};
  const assignments = items && me && draft ? applyPicks(saved, items, me.id, draft) : saved;
  const open = items ? openItems(items, assignments).length : 0;
  const pickedAny = !!me && Object.values(assignments).some((o) => o.includes(me.id));

  /** Set how many servings of an item are mine. */
  const pick = (itemId: string, change: (n: number) => number) => {
    if (!me || !items) return;
    const mine =
      waiting.current?.personId === me.id
        ? waiting.current.picks
        : Object.fromEntries(items.map((i) => [i.id, (saved[i.id] ?? []).filter((id) => id === me.id).length]));
    const picks = { ...mine, [itemId]: Math.max(0, change(mine[itemId] ?? 0)) };
    // Tapping a line that is visibly all taken means sharing it.
    const item = items.find((i) => i.id === itemId);
    const others = (assignments[itemId] ?? []).filter((id) => id !== me.id).length;
    const joining = !!item && servings(item) > 1 && others >= servings(item);
    const before = waiting.current?.personId === me.id ? waiting.current.join : [];
    setShort(null);
    edits.current += 1;
    waiting.current = { personId: me.id, picks, join: joining ? [...before, itemId] : before };
    setDraft(picks);
    void sendPicks();
  };

  const debtTotal = owing.reduce((a, p) => a + p.amount, 0);
  const collected = owing.filter((p) => bill.paid.includes(p.id)).reduce((a, p) => a + p.amount, 0);
  const owes = !!me && !meIsPayer;
  // Nothing picked and food still open: picking comes before paying.
  const canPay = owes && !iPaid && !(picking && open > 0 && !pickedAny);
  const meIndex = me ? s.people.indexOf(me) : 0;
  // Older links don't say which item a line belongs to: match those by name, and
  // leave a name that appears twice unmarked.
  const myLines = (name: string, at: number) => {
    if (!me || s.mode !== "items") return [];
    const unique = s.items.filter((it) => it.name === name).length === 1;
    return me.lines.filter((l) => (l.item === undefined ? unique && l.name === name : l.item === at));
  };

  const payButton = me && (
    <BigButton onClick={() => togglePaid(me.id, true)} disabled={busy}>
      <Check aria-hidden className="size-5" strokeWidth={2} />
      Saya sudah transfer
    </BigButton>
  );

  const everyone = me && s.people.length > 1 && (
              <section aria-labelledby="everyone" className={picking ? "mt-8" : undefined}>
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="everyone" className="cap">
                    {meIsPayer ? "Centang yang sudah transfer" : "Semua orang"}
                  </h2>
                  {payer && (
                    <p className="flex-none text-[15px]">
                      {paidCount} dari {owing.length}
                      {!meIsPayer && " sudah transfer"}
                    </p>
                  )}
                </div>
                <ul className="gls mt-3 divide-y divide-ink/10 rounded-[12px] px-4 md:px-5">
                  {s.people.map((p, i) => (
                    <PaidLine
                      key={p.id}
                      name={p.name}
                      index={i}
                      value={amount(p.amount, cur)}
                      isPayer={p.id === payer?.id}
                      paid={bill.paid.includes(p.id)}
                      me={p.id === meId}
                      disabled={busy}
                      onToggle={meIsPayer ? () => togglePaid(p.id, !bill.paid.includes(p.id)) : undefined}
                    />
                  ))}
                </ul>
                {s.over > 0 && (
                  <p className="mt-3 text-[15px] leading-[22px] text-ink/80">
                    Tiap bagian dibulatkan ke atas per {money(s.roundTo, cur)}, jadi terkumpul {money(s.over, cur)} lebih.
                  </p>
                )}
              </section>
            );

  const receipt = (
    <section
              aria-label="Rincian struk"
              className={cx("receipt", me && !picking && "mt-8")}
              style={{ "--pen": personColor(meIndex) } as React.CSSProperties}
            >
              <div className="paper px-5 pt-4 pb-6 md:px-7">
                <h2 className="cap pb-2">{picking ? "Ketuk yang kamu makan" : me && s.mode === "items" ? "Yang kamu makan" : "Rincian struk"}</h2>
                <div role="status">
                  {picking && short && (
                    <p className="pb-2 text-[15px] leading-5 text-warn">
                      {short.name} sudah keburu habis diambil teman lain.
                      {short.canJoin && " Ketuk lagi kalau mau ikut berbagi."}
                    </p>
                  )}
                </div>
                <ul>
                  {picking &&
                    items.map((it) => (
                      <ItemLine
                        key={it.id}
                        item={it}
                        currency={cur}
                        people={s.people}
                        owners={(assignments[it.id] ?? []).filter((id) => s.people.some((p) => p.id === id))}
                        activeId={me.id}
                        onToggle={() => pick(it.id, (n) => (n > 0 ? 0 : 1))}
                        onServe={(change) => pick(it.id, (n) => n + change)}
                      />
                    ))}
                  {(picking ? [] : s.items).map((it, i) => {
                    const mine = myLines(it.name, i);
                    const note = mine.map(portionNote).filter(Boolean).join(", ");
                    return (
                      <li
                        key={i}
                        data-on={mine.length > 0}
                        className="marked my-1 flex min-h-10 items-center gap-3 py-2 text-[17px] leading-[22px]"
                      >
                        <span className="min-w-0 flex-1 break-words">
                          {it.quantity !== 1 && `${it.quantity}x `}
                          {it.name}
                          {note && <span className="block text-[15px] leading-5 text-ink/70">{note}</span>}
                        </span>
                        <span className="flex-none">{amount(it.lineTotal, cur)}</span>
                      </li>
                    );
                  })}
                </ul>
                {s.charges.length > 0 && (
                  <ul className="mt-2 border-t border-dashed border-ink/40 pt-2 text-[16px] leading-8 text-ink/70">
                    {s.charges.map((c, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span className="min-w-0 break-words">{c.label}</span>
                        <span className="flex-none">{amount(c.amount, cur)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-2 flex items-center justify-between border-t border-dashed border-ink/40 pt-3">
                  <span className="text-[18px] font-semibold">Total</span>
                  <span className="font-narrow text-[34px] leading-9 font-bold [font-variant-numeric:proportional-nums]">
                    {money(s.total, cur)}
                  </span>
                </p>
                {me && s.mode === "items" && (
                  <p className="mt-2 text-[15px] leading-5 text-ink/70">
                    Pajak, service dan diskon dibagi sesuai pesanan masing-masing
                  </p>
                )}
              </div>
            </section>
  );

  return (
    <Page>
      <div className={cx("rise", canPay && "max-md:pb-28")}>
        <h1 className="title break-words">{s.merchant || "Patungan makan"}</h1>
        <p className="mt-0.5 text-[16px] leading-[22px] text-ink/80" suppressHydrationWarning>
          {dateFmt.format(new Date(s.scannedAt))}, total {money(s.total, cur)}
        </p>

        <div className="mt-5 md:mt-8 md:grid md:grid-cols-[minmax(320px,440px)_minmax(0,1fr)] md:items-start md:gap-x-8 lg:gap-x-12">
          <div className="min-w-0 md:sticky md:top-8">
            {!me ? (
              <section aria-labelledby="who">
                <h2 id="who" className="text-[20px] leading-6 font-semibold">
                  Kamu yang mana?
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {s.people.map((p, i) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => chooseMe(p.id)}
                      className="min-w-0 rounded-[8px] bg-paper px-4 py-3 text-left transition-[background-color,transform] duration-150 hover:bg-[#f1f5f3] active:scale-[0.98]"
                      style={{ color: personColor(i) }}
                    >
                      <span className="block truncate text-[18px] leading-6 font-semibold">{p.name}</span>
                      <span className="block text-[15px] leading-5 text-ink/70">
                        {p.id === payer?.id ? "bayar ke kasir" : amount(p.amount, cur)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ) : (
              <section aria-label={`Bagian ${me.name}`} className="receipt">
                <div className="paper px-5 pt-5 pb-7 md:px-7 md:pt-6">
                  <div className="flex min-h-11 items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Mark name={me.name} index={meIndex} size={36} />
                      <div className="min-w-0">
                        <p className="truncate text-[18px] leading-[22px] font-semibold">{me.name}</p>
                        <button
                          type="button"
                          onClick={forgetMe}
                          className="relative text-[15px] leading-5 text-ink/70 underline underline-offset-4 after:absolute after:-inset-3 hover:text-ink"
                        >
                          Bukan kamu?
                        </button>
                      </div>
                    </div>
                    {(owes ? iPaid : owing.length > 0 && paidCount === owing.length) && <Stamp className="mt-1 mr-1" />}
                  </div>

                  <p className="mt-5 text-[16px] leading-5">
                    {meIsPayer ? "Sudah masuk ke kamu" : payer ? `Bayar ke ${payer.name}` : "Bagian kamu"}
                  </p>
                  <Rolling text={money(meIsPayer ? collected : me.amount, cur)} className="figure mt-1" />
                  {s.locked && (
                    <p className="mt-2 flex items-center gap-2 text-[16px] leading-[22px] text-done">
                      <Lock aria-hidden className="size-4 flex-none" strokeWidth={2} />
                      Sudah final, jumlahnya tidak berubah lagi
                    </p>
                  )}
                  {picking && open > 0 && (
                    <p className="mt-2 text-[16px] leading-[22px] text-warn">
                      {pickedAny ? "" : "Ketuk dulu yang kamu makan. "}
                      Angka sementara: {open} item belum habis dibagi.
                    </p>
                  )}
                  {meIsPayer && (
                    <p className="mt-1 text-[16px] leading-5 text-ink/70">
                      dari {money(debtTotal, cur)}, {paidCount} dari {owing.length} orang
                    </p>
                  )}

                  {owes && payer && (
                    <div className="mt-5 border-t border-dashed border-ink/40 pt-4">
                      {s.transferInfo ? (
                        <>
                          <p className="text-[18px] leading-6 font-semibold break-words">{s.transferInfo}</p>
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <CopyButton label="Salin nomor" value={accountNumber(s.transferInfo)} />
                            <CopyButton label="Salin nominal" value={String(me.amount)} />
                          </div>
                        </>
                      ) : (
                        <p className="text-[16px] leading-[22px] text-ink/70">
                          {payer.name} belum menulis rekeningnya. Tanya langsung mau ditransfer ke mana.
                        </p>
                      )}
                    </div>
                  )}

                  {canPay && <div className="mt-4 hidden md:block">{payButton}</div>}
                  {owes && iPaid && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => togglePaid(me.id, false)}
                      className="mt-3 h-11 text-[15px] text-ink/70 underline underline-offset-4 hover:text-ink disabled:opacity-50"
                    >
                      Belum jadi transfer? Batalkan
                    </button>
                  )}
                </div>
              </section>
            )}
            {error && (
              <p role="alert" className="mt-3 flex gap-2 text-[16px] leading-[22px] text-warn">
                <AlertTriangle aria-hidden className="mt-0.5 size-[18px] flex-none" strokeWidth={1.75} />
                {error}
              </p>
            )}
          </div>

          <div className="mt-8 min-w-0 md:mt-0">
            {/* While picking, the receipt is what people came for. */}
            {picking ? receipt : everyone}
            {picking ? everyone : receipt}

            <Link
              href="/"
              className="mt-6 inline-flex h-11 items-center text-[16px] font-medium underline underline-offset-4"
            >
              Bagi tagihanmu sendiri dengan Divido
            </Link>
          </div>
        </div>
      </div>

      {canPay && (
        <div className="fixed inset-x-0 bottom-0 z-20 bg-table px-5 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-1px_0_rgba(22,33,29,.12)] md:hidden">
          <div className="mx-auto max-w-[520px]">{payButton}</div>
        </div>
      )}
    </Page>
  );
}

function CopyButton({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<"idle" | "done" | "blocked">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("done");
    } catch {
      // clipboard blocked: the number is on screen to copy by hand
      setState("blocked");
    }
    setTimeout(() => setState("idle"), 2000);
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="flex h-12 items-center justify-center gap-2 rounded-[8px] bg-ink/6 text-[16px] font-medium transition-colors duration-150 hover:bg-ink/10"
    >
      {state === "done" ? (
        <Check aria-hidden className="size-[18px]" strokeWidth={2} />
      ) : (
        <Copy aria-hidden className="size-[18px]" strokeWidth={1.75} />
      )}
      <span aria-live="polite">{state === "done" ? "Disalin" : state === "blocked" ? "Gagal, salin manual" : label}</span>
    </button>
  );
}

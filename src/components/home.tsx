"use client";

import { useState } from "react";
import { Camera, ImageUp, PenLine, ReceiptText } from "lucide-react";
import { BRAND, Mark, cx, onRadioKeys } from "./ui";
import { HistoryRow, OwedCard, OwedCardPlaceholder, type HistoryState } from "./history";
import { billTotals } from "@/lib/bill";
import { amount, money } from "@/lib/money";
import { personColor } from "@/lib/people";
import { SAMPLE_BILL, SAMPLE_SPLIT } from "@/lib/sample";
import type { Session } from "@/lib/session";

export function Home({
  aiScan,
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
}: {
  aiScan: boolean;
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
}) {
  const entries = history.status === "ready" ? history.entries : [];
  const recent = entries.slice(0, 3);
  const returning = entries.length > 0;
  // The bill on this device is usually the newest in history: no need to show it twice.
  const showResume = session && !recent.some((e) => e.id === session.id);

  return (
    <>
      <div
        className={cx(
          "rise max-md:pb-40 md:grid md:grid-cols-[minmax(0,1fr)_minmax(340px,440px)] md:gap-x-12 lg:gap-x-16",
          // First visit: one composition, centred in the window. Later: a page that starts at the top.
          returning ? "md:grid-rows-[auto_1fr]" : "md:min-h-[calc(100dvh_-_160px)] md:grid-rows-[auto_auto] md:content-center",
        )}
      >
        <div className={returning ? undefined : "md:self-end"}>
          <div className="flex h-8 items-center justify-between md:hidden">
            <span translate="no" className={cx(BRAND, "!mx-0 !px-0")}>Divido</span>
            {returning && (
              <button type="button" onClick={onAll} className="-mr-3 h-11 px-3 text-[16px] font-medium">
                Riwayat
              </button>
            )}
          </div>
          <h1
            className={cx(
              "font-narrow text-[42px] leading-[42px] font-bold text-balance md:text-[64px] md:leading-[60px] lg:text-[88px] lg:leading-[80px]",
              returning ? "max-md:sr-only" : "max-md:mt-5",
            )}
          >
            {returning ? "Habis makan bareng lagi?" : "Foto struknya, langsung tahu siapa bayar berapa"}
          </h1>
        </div>

        <div className="mt-5 md:col-start-2 md:row-span-2 md:row-start-1 md:mt-0">
          {returning && history.status === "ready" ? (
            <OwedCard owed={history.owed} openBills={history.openBills} />
          ) : history.status === "loading" || history.status === "error" ? (
            <OwedCardPlaceholder failed={history.status === "error"} onRetry={onRetryHistory} />
          ) : (
            <SampleReceipt />
          )}
        </div>

        <div className="min-w-0 md:col-start-1">
          <div className="mt-8 hidden md:block lg:mt-10">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={onGallery}
                className="sun flex h-14 items-center gap-3 rounded-[10px] px-6 text-[18px] font-semibold transition-transform duration-150 active:scale-[0.98]"
              >
                <ImageUp aria-hidden className="size-5" strokeWidth={1.75} />
                Pilih foto struk
              </button>
              <button
                type="button"
                onClick={onManual}
                className="h-14 rounded-[10px] px-5 text-[17px] font-medium transition-colors duration-150 hover:bg-ink/8"
              >
                Ketik sendiri
              </button>
            </div>
            <p className="mt-4 max-w-[44ch] text-[16px] leading-6 text-ink/80">
              Bisa juga tarik fotonya ke halaman ini, atau tempel screenshot dengan{" "}
              <kbd className="rounded-[4px] bg-paper px-1.5 py-0.5 font-sans text-[14px] font-medium text-ink">Ctrl V</kbd>
            </p>
          </div>

          {showResume && (
            <PlateButton
              className="mt-6"
              onClick={onResume}
              icon={<ReceiptText aria-hidden className="size-5" strokeWidth={1.75} />}
              title={session.bill.merchant || "Struk terakhir"}
              meta="Lanjutkan pembagian terakhir"
              right={
                <span className="text-[17px] font-medium">{amount(billTotals(session.bill).payable, session.bill.currency)}</span>
              }
            />
          )}

          {returning && (
            <section aria-labelledby="recent" className="mt-8">
              <div className="flex h-11 items-center justify-between gap-3">
                <h2 id="recent" className="cap">
                  Tagihan terakhir
                </h2>
                <button type="button" onClick={onAll} className="-mr-3 h-11 px-3 text-[15px] underline-offset-4 hover:underline">
                  Lihat semua
                </button>
              </div>
              <ul className="gls @container divide-y divide-ink/10 rounded-[12px]" aria-busy={opening !== null}>
                {recent.map((e) => (
                  <HistoryRow key={e.id} entry={e} onOpen={onOpen} />
                ))}
              </ul>
              {openError && (
                <p role="alert" className="mt-3 text-[15px] leading-5 text-warn">
                  {openError}
                </p>
              )}
            </section>
          )}

          <p className="mt-6 max-w-[52ch] text-[15px] leading-[22px] text-ink/80">
            {aiScan
              ? "Struk dibaca AI lalu dicek ke totalnya. Tetap lihat sekilas sebelum transfer."
              : "Struk dibaca langsung di perangkat ini, fotonya tidak dikirim ke mana pun. Screenshot terbaca paling baik; struk kertas perlu dicek lagi."}
          </p>
        </div>
      </div>

      <StartBar label="Foto struk" onCamera={onCamera} onGallery={onGallery} onManual={onManual} />
    </>
  );
}

/** Phone: the three ways to start a bill, always under the thumb. */
export function StartBar({
  label,
  onCamera,
  onGallery,
  onManual,
}: {
  label: string;
  onCamera: () => void;
  onGallery: () => void;
  onManual: () => void;
}) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 bg-table px-5 pt-3 pb-[max(8px,env(safe-area-inset-bottom))] shadow-[0_-1px_0_rgba(22,33,29,.12)] md:hidden">
      <div className="mx-auto max-w-[520px]">
        <button
          type="button"
          onClick={onCamera}
          className="sun flex h-16 w-full items-center justify-center gap-3 rounded-[10px] text-[20px] font-semibold transition-transform duration-150 active:scale-[0.98]"
        >
          <Camera aria-hidden className="size-6" strokeWidth={1.75} />
          {label}
        </button>
        <div className="mt-1 grid grid-cols-2">
          <button type="button" onClick={onGallery} className="flex h-12 items-center justify-center gap-2 text-[16px] font-medium">
            <ImageUp aria-hidden className="size-[18px]" strokeWidth={1.75} />
            Dari galeri
          </button>
          <button type="button" onClick={onManual} className="flex h-12 items-center justify-center gap-2 text-[16px] font-medium">
            <PenLine aria-hidden className="size-[18px]" strokeWidth={1.75} />
            Ketik sendiri
          </button>
        </div>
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
  className = "mt-2",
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
        "gls flex h-[72px] w-full items-center gap-4 rounded-[12px] px-5 text-left transition-[background-color,transform] duration-150 active:scale-[0.98]",
        className,
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px] leading-6 font-medium">{title}</span>
        <span className="block truncate text-[15px] leading-5 text-ink/70">{meta}</span>
      </span>
      {right}
    </button>
  );
}

/** A worked example to play with: tap a friend and their marker runs over what they ate. */
function SampleReceipt() {
  const { shares, payable } = SAMPLE_SPLIT;
  const [who, setWho] = useState(0);
  const ate = (i: number, item: string) => shares[i].lines.some((l) => l.name === item);
  const extras = SAMPLE_BILL.charges.reduce((sum, c) => sum + c.amount, 0);

  return (
    <section aria-label="Contoh struk yang sudah dibagi" className="receipt" style={{ "--pen": personColor(who) } as React.CSSProperties}>
      <div className="paper px-6 pt-5 md:px-8 md:pt-7">
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-narrow text-[26px] leading-7 font-bold">{SAMPLE_BILL.merchant}</p>
          <p className="text-[15px] text-ink/70">Contoh</p>
        </div>

        <ul className="mt-3 md:mt-5">
          {SAMPLE_BILL.items.map((it) => {
            const eaters = shares.map((_, i) => i).filter((i) => ate(i, it.name));
            return (
              <li
                key={it.id}
                data-on={eaters.includes(who)}
                className="marked flex h-9 items-center gap-3 text-[16px] md:h-10 md:text-[17px]"
              >
                <span className="min-w-0 flex-1 truncate">
                  {it.quantity > 1 && `${it.quantity}x `}
                  {it.name}
                </span>
                <span
                  className="flex flex-none gap-0.5"
                  role="img"
                  aria-label={`Dimakan ${eaters.map((i) => shares[i].person.name).join(", ")}`}
                >
                  {eaters.map((i) => (
                    <Mark key={i} name={shares[i].person.name} index={i} size={22} />
                  ))}
                </span>
                <span className="w-14 flex-none text-right">{amount(it.lineTotal)}</span>
              </li>
            );
          })}
        </ul>

        <dl className="mt-3 border-t border-dashed border-ink/40 pt-3 text-[16px] leading-7 md:text-[17px]">
          <div className="flex justify-between text-ink/70">
            <dt>Service, PB1, pembulatan</dt>
            <dd>{amount(extras)}</dd>
          </div>
          <div className="flex justify-between font-semibold">
            <dt>Total</dt>
            <dd>{money(SAMPLE_BILL.printedTotal ?? payable)}</dd>
          </div>
        </dl>

        <div
          role="radiogroup"
          aria-label="Lihat bagian siapa"
          onKeyDown={onRadioKeys}
          className="mt-3 grid grid-cols-2 gap-2 border-t border-dashed border-ink/40 pt-4 pb-5 md:pb-7"
        >
          {shares.map((sh, i) => {
            const on = i === who;
            return (
              <button
                key={sh.person.id}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                onClick={() => setWho(i)}
                className={cx(
                  "rounded-[8px] px-3 py-2 text-left transition-[background-color,color,transform] duration-150 active:scale-[0.98]",
                  on ? "text-paper" : "bg-ink/5 hover:bg-ink/8",
                )}
                style={on ? { backgroundColor: personColor(i) } : { color: personColor(i) }}
              >
                <span className="block text-[15px] leading-5 font-medium">{sh.person.name}</span>
                <span className="block font-narrow text-[30px] leading-8 font-bold [font-variant-numeric:proportional-nums]">{amount(sh.amount)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

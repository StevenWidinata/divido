"use client";

import { Minus, Plus } from "lucide-react";
import { money } from "@/lib/money";
import { splitEqually } from "@/lib/split";

export const MIN_PEOPLE = 1;
export const MAX_PEOPLE = 30;

export function PeopleStepper({
  people,
  onChange,
  tone = "tray",
}: {
  people: number;
  onChange: (n: number) => void;
  tone?: "tray" | "paper";
}) {
  const btn =
    tone === "tray"
      ? "bg-tray-600 text-chalk hover:bg-tray-500"
      : "bg-paper-2 text-ink hover:bg-white";
  return (
    <div className="flex items-center gap-3" role="group" aria-label="Jumlah orang">
      <button
        type="button"
        className={`grid size-11 place-items-center rounded-full transition-[transform,background-color] duration-150 active:scale-[0.96] disabled:opacity-40 ${btn}`}
        onClick={() => onChange(Math.max(MIN_PEOPLE, people - 1))}
        disabled={people <= MIN_PEOPLE}
        aria-label="Kurangi satu orang"
      >
        <Minus aria-hidden className="size-[18px]" strokeWidth={1.75} />
      </button>
      <output
        aria-live="polite"
        className="min-w-[5.5rem] text-center text-[22px] leading-none font-medium tabular"
      >
        {people} <span className="text-[15px] font-normal opacity-75">orang</span>
      </output>
      <button
        type="button"
        className={`grid size-11 place-items-center rounded-full transition-[transform,background-color] duration-150 active:scale-[0.96] disabled:opacity-40 ${btn}`}
        onClick={() => onChange(Math.min(MAX_PEOPLE, people + 1))}
        disabled={people >= MAX_PEOPLE}
        aria-label="Tambah satu orang"
      >
        <Plus aria-hidden className="size-[18px]" strokeWidth={1.75} />
      </button>
    </div>
  );
}

const TILTS = [-1.2, 0.8, -0.4, 1.1, -0.9, 0.5];

/** One torn stub per person, each showing what they pay. */
export function Stubs({
  total,
  people,
  currency,
  animate = true,
  delayMs = 0,
}: {
  total: number;
  people: number;
  currency: string;
  animate?: boolean;
  delayMs?: number;
}) {
  const split = splitEqually(total, people, currency);
  // Past a dozen people the stubs turn into a compact list of the same stub.
  const shown = Math.min(split.people, 12);

  return (
    <div>
      <ol
        className={`grid gap-x-2 gap-y-3 ${
          split.people === 1
            ? "max-w-[12rem] grid-cols-1"
            : split.people === 2 || split.people === 4
              ? "max-w-[24rem] grid-cols-2"
              : "grid-cols-3"
        }`}
      >
        {Array.from({ length: shown }, (_, i) => (
          <li
            key={`${split.people}-${i}`}
            className={`paper-shadow ${animate ? "tear-in" : ""}`}
            style={
              {
                "--tilt": `${TILTS[i % TILTS.length]}deg`,
                transform: `rotate(${TILTS[i % TILTS.length]}deg)`,
                animationDelay: animate ? `${delayMs + Math.min(i, 6) * 50}ms` : undefined,
              } as React.CSSProperties
            }
          >
            <div className="tear-both bg-paper px-3 pt-4 pb-4 font-mono text-ink">
              <p className="text-[12px] leading-4 text-ink-3">Orang {i + 1}</p>
              <p className="mt-1 text-[15px] leading-5 font-semibold text-stamp tabular sm:text-[17px]">
                {money(split.share, currency)}
              </p>
            </div>
          </li>
        ))}
      </ol>
      {split.people > shown && (
        <p className="mt-3 text-[13px] text-chalk-2">
          dan {split.people - shown} orang lagi, masing-masing {money(split.share, currency)}
        </p>
      )}
      <p className="mt-4 text-[14px] leading-5 text-chalk-2">
        {split.people === 1
          ? `Satu orang bayar semuanya, ${money(total, currency)}.`
          : split.over > 0
            ? `${money(total, currency)} dibagi ${split.people}, dibulatkan ke atas. Terkumpul ${money(
                split.over,
                currency,
              )} lebih dari tagihan.`
            : `${money(total, currency)} dibagi rata ${split.people} orang, pas tanpa sisa.`}
      </p>
    </div>
  );
}

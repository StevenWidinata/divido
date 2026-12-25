"use client";

import { Minus, Pencil, Plus } from "lucide-react";
import { Mark } from "./ui";
import type { BillItem } from "@/lib/bill";
import { amount } from "@/lib/money";
import type { Person } from "@/lib/people";
import { isWholeUnit } from "@/lib/receipt";
import { canServeAll, countOwners, servings } from "@/lib/split";

const STEP =
  "grid size-11 place-items-center rounded-[8px] transition-colors duration-150 -outline-offset-2 enabled:hover:bg-ink/8 disabled:text-ink/30";

/**
 * A line on the receipt. With a pen in hand, tapping marks it, or takes one
 * serving when the line has several; otherwise tapping corrects it.
 */
export function ItemLine({
  item,
  currency,
  people,
  owners,
  activeId,
  onToggle,
  onServe,
  onServeAll,
  onEdit,
  readOnly,
}: {
  item: BillItem;
  currency: string;
  people: Person[];
  owners: string[];
  activeId: string | null;
  onToggle: () => void;
  onServe: (change: 1 | -1) => void;
  /** offer "one for everyone"; left out where people only pick for themselves */
  onServeAll?: () => void;
  /** left out where the receipt can't be corrected */
  onEdit?: () => void;
  /** a locked bill: show who had it, change nothing */
  readOnly?: boolean;
}) {
  const name = item.name || "Item";
  const price = amount(item.lineTotal, currency);
  const label = (
    <>
      {item.quantity !== 1 && `${fmtQty(item.quantity)}x `}
      {name}
    </>
  );

  if (readOnly) {
    return (
      <li className="py-2 text-[17px] leading-[22px]">
        <span className="flex items-baseline gap-3">
          <span className="min-w-0 flex-1 break-words">{label}</span>
          <span className="flex-none">{price}</span>
        </span>
        {owners.length > 0 && (
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] leading-5 text-ink/70">
            {[...countOwners(item, owners)].map(([id, count]) => {
              const i = people.findIndex((p) => p.id === id);
              return (
                <span key={id} className="flex items-center gap-1">
                  <Mark name={people[i].name} index={i} size={22} />
                  <span className="sr-only">{people[i].name} </span>
                  {count > 1 && `${count}x`}
                </span>
              );
            })}
          </span>
        )}
      </li>
    );
  }

  const editButton = onEdit && (
    <button
      type="button"
      onClick={onEdit}
      aria-label={`Ubah ${name}`}
      className="-mr-2 grid size-11 flex-none place-items-center rounded-[6px] text-ink/70 transition-colors duration-150 hover:text-ink"
    >
      <Pencil aria-hidden className="size-4" strokeWidth={1.75} />
    </button>
  );

  if (activeId === null) {
    return (
      <li>
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Ubah ${name}, ${price}`}
          className="-mx-2 flex min-h-11 w-[calc(100%_+_16px)] items-center gap-3 rounded-[6px] px-2 py-2 text-left text-[17px] leading-[22px] transition-colors duration-150 hover:bg-ink/5"
        >
          <span className="min-w-0 flex-1 break-words">{label}</span>
          <span className="flex-none">{price}</span>
        </button>
      </li>
    );
  }

  const mine = owners.includes(activeId);
  const total = servings(item);
  if (total > 1) {
    const counts = countOwners(item, owners);
    const taken = owners.length;
    const myCount = counts.get(activeId) ?? 0;
    const who = people.find((p) => p.id === activeId)?.name ?? "";
    // Everything is handed out: someone new can still join in, but nobody can take more.
    const without = canServeAll(item, owners, people.map((p) => p.id)).length;
    const canTake = taken < total || myCount === 0;
    const each = (parts: number) => amount(roundUnit(item.lineTotal / parts, currency), currency);
    return (
      <li data-on={mine} className="marked my-1 py-2">
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => canTake && onServe(1)}
            aria-disabled={!canTake}
            aria-label={`${name}, ${each(total)} per porsi, ${taken} dari ${total} diambil. Tambah 1 untuk ${who}`}
            className="min-h-11 min-w-0 flex-1 rounded-[6px] text-left"
          >
            <span className="flex items-baseline gap-3 text-[17px] leading-[22px]">
              <span className="min-w-0 flex-1 break-words">{label}</span>
              <span className="flex-none">{price}</span>
            </span>
            <span className="block text-[15px] leading-5 text-ink/70">{each(total)} per porsi</span>
          </button>
          {editButton}
        </div>
        <div className="flex min-h-11 items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[15px] leading-5 text-ink/70">
            {[...counts].map(([id, count]) => {
              const i = people.findIndex((p) => p.id === id);
              return (
                <span key={id} className="flex items-center gap-1">
                  <Mark name={people[i].name} index={i} size={22} />
                  <span className="sr-only">{people[i].name} </span>
                  {count > 1 && `${count}x`}
                </span>
              );
            })}
            <span>
              {taken === 0
                ? "Belum diambil, dibagi ke semua"
                : taken < total
                  ? `Sisa ${total - taken}, dibagi ke semua`
                  : taken === total
                    ? "Habis dibagi"
                    : `${total} porsi dibagi ${taken}, masing-masing ${each(taken)}`}
            </span>
          </div>
          <div role="group" aria-label={`${name} untuk ${who}`} className="flex flex-none items-center rounded-[8px] bg-ink/8">
            <button
              type="button"
              onClick={() => onServe(-1)}
              disabled={myCount === 0}
              aria-label={`Kurangi 1 ${name}`}
              className={STEP}
            >
              <Minus aria-hidden className="size-4" strokeWidth={2} />
            </button>
            <span aria-live="polite" className="min-w-6 text-center text-[17px] font-semibold">
              {myCount}
            </span>
            <button type="button" onClick={() => onServe(1)} disabled={!canTake} aria-label={`Tambah 1 ${name}`} className={STEP}>
              <Plus aria-hidden className="size-4" strokeWidth={2} />
            </button>
          </div>
        </div>
        {onServeAll && without > 1 && (
          <button
            type="button"
            onClick={onServeAll}
            aria-label={`${taken === 0 ? "Satu untuk semua" : "Satu untuk yang belum"}, ${name}`}
            className="mt-1 h-11 rounded-[8px] bg-ink/8 px-4 text-[15px] font-medium transition-colors duration-150 hover:bg-ink/12"
          >
            {taken === 0 ? "Satu untuk semua" : "Satu untuk yang belum"}
          </button>
        )}
      </li>
    );
  }

  return (
    <li data-on={mine} className="marked my-1 flex items-center">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={mine}
        className="min-h-[60px] min-w-0 flex-1 rounded-[6px] py-2 text-left"
      >
        <span className="flex items-baseline gap-3 text-[17px] leading-[22px]">
          <span className="min-w-0 flex-1 break-words">{label}</span>
          <span className="flex-none">{price}</span>
        </span>
        <span className="mt-1 flex min-h-[22px] flex-wrap items-center gap-x-2 gap-y-1 text-[15px] leading-5 text-ink/70">
          {owners.length === 0 ? (
            "Belum dipilih, dibagi ke semua"
          ) : (
            <span className="flex flex-wrap gap-0.5">
              {owners.map((id) => {
                const i = people.findIndex((p) => p.id === id);
                return (
                  <span key={id}>
                    <Mark name={people[i].name} index={i} size={22} />
                    <span className="sr-only">{people[i].name} </span>
                  </span>
                );
              })}
            </span>
          )}
          {owners.length > 1 && (
            <span>masing-masing {amount(roundUnit(item.lineTotal / owners.length, currency), currency)}</span>
          )}
        </span>
      </button>
      {editButton}
    </li>
  );
}

const roundUnit = (n: number, currency: string) => (isWholeUnit(currency) ? Math.round(n) : n);

function fmtQty(q: number) {
  return Number.isInteger(q) ? String(q) : q.toFixed(2).replace(".", ",");
}

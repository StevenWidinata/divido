"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Camera, Check, ChevronLeft, Minus, Pencil, Plus, Send } from "lucide-react";
import { BigButton, Mark, PAGE, PaidLine, Rolling, Segment, Sheet, Stamp, cx } from "./ui";
import { ChargeForm, ItemForm, MerchantForm, PersonForm, ShareForm, TotalForm } from "./sheets";
import { billTotals, newId, type Bill } from "@/lib/bill";
import { amount, money } from "@/lib/money";
import { MAX_PEOPLE, nextDefaultName, personColor, type Person } from "@/lib/people";
import { isWholeUnit } from "@/lib/receipt";
import type { Session } from "@/lib/session";
import { shareText } from "@/lib/share-text";
import { buildSnapshot } from "@/lib/shared";
import { ShareError, createShare, fetchShared, markPaid, shareUrl, updateShare } from "@/lib/shared-client";
import { canServeAll, computeSplit, countOwners, servings, type SplitResult } from "@/lib/split";

const shortFmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

type EditTarget =
  | { kind: "item"; id: string }
  | { kind: "charge"; id: string }
  | { kind: "total" }
  | { kind: "merchant" }
  | { kind: "person"; id: string };

export function BillView({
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

  /** Hand one serving of a line to the active person, or take one back. */
  const serve = (itemId: string, change: 1 | -1) => {
    const owners = assignments[itemId] ?? [];
    const last = owners.lastIndexOf(active.id);
    if (change === -1 && last < 0) return;
    const next = change === 1 ? [...owners, active.id] : owners.filter((_, i) => i !== last);
    patch({ assignments: { ...assignments, [itemId]: next } });
  };

  /** One serving for everyone who has none yet. */
  const serveAll = (item: Bill["items"][number]) => {
    const owners = (assignments[item.id] ?? []).filter((id) => indexOf(id) >= 0);
    patch({ assignments: { ...assignments, [item.id]: [...owners, ...canServeAll(item, owners, people.map((p) => p.id))] } });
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

  const equal = mode === "equal";
  // Without rounding, shares can differ by a rupiah.
  const perPerson = Math.max(...split.shares.map((s) => s.amount));
  const exact = split.shares.every((s) => s.amount === perPerson);
  const debtors = people.filter((p) => p.id !== payer?.id);
  const paidCount = debtors.filter((p) => paidIds.includes(p.id)).length;

  const tray = (layout: "row" | "grid") => (
    <PenTray
      layout={layout}
      split={split}
      currency={cur}
      activeId={equal ? null : active.id}
      onTap={tapPerson}
      onAdd={people.length < MAX_PEOPLE ? addPerson : undefined}
    />
  );
  const send = (
    <BigButton disabled={bill.items.length === 0} onClick={openShare}>
      <Send aria-hidden className="size-[18px]" strokeWidth={1.75} />
      Kirim tagihan
    </BigButton>
  );
  const modes = (
    <Segment
      label="Cara membagi"
      value={mode}
      onChange={(m) => patch({ mode: m })}
      options={[
        { value: "equal", label: "Bagi rata" },
        { value: "items", label: "Per item" },
      ]}
    />
  );
  /* What to do now, or the answer when there is nothing left to do. */
  const lead = equal ? (
    <div>
      <Rolling text={money(perPerson, cur)} className="figure" />
      <p className="mt-1 text-[16px] leading-5">
        {people.length === 1 ? "dibayar sendiri" : `${exact ? "per orang" : "paling banyak per orang"}, dari total ${money(split.payable, cur)}`}
      </p>
    </div>
  ) : (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[18px] leading-6 font-semibold break-words">Ketuk yang dimakan {active.name}</p>
        <p className={cx("text-[15px] leading-5", unassignedCount > 0 ? "text-warn" : "text-ink/80")}>
          {unassignedCount > 0 ? `${unassignedCount} item belum habis dibagi` : "Semua item sudah habis dibagi"}
        </p>
      </div>
      <button
        type="button"
        onClick={() => openEdit({ kind: "person", id: active.id })}
        className="-mr-3 h-11 flex-none px-3 text-[15px] underline underline-offset-4"
      >
        Ubah nama
      </button>
    </div>
  );

  return (
    <>
      <div ref={scrollRef} className="absolute inset-0 z-10 overflow-y-auto overscroll-contain">
        <div className={cx(PAGE, "max-md:pb-[calc(max(12px,env(safe-area-inset-bottom))_+_176px)]")}>
          <header className="flex items-center gap-3">
            <button type="button" onClick={onBack} aria-label="Kembali ke awal" className="cb gls md:hidden">
              <ChevronLeft aria-hidden className="size-5" strokeWidth={1.75} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="title max-md:!text-[28px] max-md:!leading-8">
                <button
                  type="button"
                  onClick={() => openEdit({ kind: "merchant" })}
                  aria-label={`${bill.merchant || "Tagihan tanpa nama"}, ubah nama`}
                  className="flex max-w-full items-center gap-2 text-left"
                >
                  <span className="truncate">{bill.merchant || "Tagihan tanpa nama"}</span>
                  <Pencil aria-hidden className="size-4 flex-none text-ink/70" strokeWidth={1.75} />
                </button>
              </h1>
              <p className="text-[15px] leading-5 text-ink/80" suppressHydrationWarning>
                {shortFmt.format(new Date(bill.scannedAt))}
              </p>
            </div>
            <button type="button" onClick={onNewScan} aria-label="Foto struk baru" className="cb gls md:hidden">
              <Camera aria-hidden className="size-[18px]" strokeWidth={1.75} />
            </button>
          </header>

          <div className="mt-5 md:mt-8 md:grid md:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] md:items-start md:gap-x-8 lg:gap-x-12">
            <div className="md:hidden">
              {modes}
              <div className="mt-4">{lead}</div>
            </div>

            {/* the pens: beside the receipt on a larger screen, under the thumb on a phone */}
            <aside aria-label="Pembagian" className="hidden md:sticky md:top-8 md:col-start-2 md:block">
              {modes}
              <div className="mt-6">{lead}</div>
              <div className="mt-4">{tray("grid")}</div>
              <div className="mt-6">{send}</div>
            </aside>

            <div className="min-w-0 md:col-start-1 md:row-start-1">
              {(totals.diff !== 0 && !nothingPrinted) || bill.notes.length > 0 ? (
                <div className="mt-4 rounded-[8px] bg-paper px-4 py-3 text-[15px] leading-[22px] text-warn md:mt-0 md:mb-4">
                  {!nothingPrinted && totals.diff !== 0 && (
                    <p className="flex gap-2">
                      <AlertTriangle aria-hidden className="mt-0.5 size-[18px] flex-none" strokeWidth={1.75} />
                      <span>
                        Baris yang terbaca berjumlah {money(totals.computed, cur)}, selisih {money(Math.abs(totals.diff), cur)} dari
                        total struk. Perbaiki baris yang salah. Yang dibagi tetap total struk.
                      </span>
                    </p>
                  )}
                  {bill.notes.map((n, i) => (
                    <p key={i} className="flex gap-2 not-first:mt-2">
                      <AlertTriangle aria-hidden className="mt-0.5 size-[18px] flex-none" strokeWidth={1.75} />
                      <span>{n}</span>
                    </p>
                  ))}
                </div>
              ) : null}

              <section
                aria-label="Struk"
                className="receipt print mt-4 md:mt-0"
                style={{ "--pen": personColor(indexOf(active.id)) } as React.CSSProperties}
              >
                <div className="paper px-5 pt-3 md:px-8 md:pt-5">
                  {bill.items.length === 0 && (
                    <p className="py-3 text-[16px] leading-[22px] text-ink/70">
                      Belum ada item. Tambahkan yang dipesan satu per satu.
                    </p>
                  )}
                  {equal && bill.items.length > 0 && (
                    <p className="pt-1 pb-2 text-[15px] leading-5 text-ink/70">Ketuk baris yang salah baca untuk mengubah</p>
                  )}
                  <ul>
                    {bill.items.map((item) => (
                      <ItemLine
                        key={item.id}
                        item={item}
                        currency={cur}
                        people={people}
                        owners={(assignments[item.id] ?? []).filter((id) => indexOf(id) >= 0)}
                        activeId={equal ? null : active.id}
                        onToggle={() => toggle(item.id)}
                        onServe={(change) => serve(item.id, change)}
                        onServeAll={() => serveAll(item)}
                        onEdit={() => openEdit({ kind: "item", id: item.id })}
                      />
                    ))}
                  </ul>
                  <AddLine onClick={addItem}>{nothingPrinted ? "Tambah item" : "Tambah item yang terlewat"}</AddLine>

                  <div className="mt-2 border-t border-dashed border-ink/40 pt-2 text-[16px]">
                    <p className="flex h-10 items-center justify-between text-ink/70">
                      <span>Subtotal</span>
                      <span>{amount(totals.itemsSum, cur)}</span>
                    </p>
                    {bill.charges.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => openEdit({ kind: "charge", id: c.id })}
                        aria-label={`Ubah ${c.label}, ${amount(c.amount, cur)}`}
                        className="-mx-2 flex min-h-10 w-[calc(100%_+_16px)] items-center justify-between gap-3 rounded-[6px] px-2 text-left text-ink/70 transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
                      >
                        <span className="min-w-0 break-words">{c.label}</span>
                        <span className="flex-none">{amount(c.amount, cur)}</span>
                      </button>
                    ))}
                    {bill.pricesIncludeTax && <p className="py-2 text-[15px] text-ink/70">Harga di struk sudah termasuk pajak</p>}
                    <AddLine onClick={addCharge}>Pajak, service atau diskon</AddLine>
                  </div>

                  <div className="mt-2 border-t border-dashed border-ink/40 pt-2 pb-5">
                    <button
                      type="button"
                      onClick={() => openEdit({ kind: "total" })}
                      aria-label={`Ubah total, ${money(totals.payable, cur)}`}
                      className="-mx-2 flex h-14 w-[calc(100%_+_16px)] items-center justify-between rounded-[6px] px-2 transition-colors duration-150 hover:bg-ink/5"
                    >
                      <span className="text-[18px] font-semibold">Total</span>
                      {debtors.length > 0 && paidCount === debtors.length && <Stamp />}
                      <span className="font-narrow text-[34px] leading-9 font-bold [font-variant-numeric:proportional-nums]">
                        {money(totals.payable, cur)}
                      </span>
                    </button>
                    {nothingPrinted ? (
                      <p className="text-[15px] leading-5 text-ink/70">
                        Dihitung dari semua baris di atas. Ketuk total kalau struknya berbeda.
                      </p>
                    ) : (
                      totals.diff === 0 && (
                        <p className="flex items-center gap-2 text-[15px] leading-5 text-done">
                          <Check aria-hidden className="size-4 flex-none" strokeWidth={2} />
                          Semua baris cocok dengan total struk
                        </p>
                      )
                    )}
                  </div>
                </div>
              </section>

              {people.length > 1 && (
                <section aria-labelledby="paid-title" className="mt-8">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 id="paid-title" className="cap">
                      Siapa yang sudah transfer
                    </h2>
                    <p className="flex-none text-[15px]">
                      {paidCount} dari {debtors.length}
                    </p>
                  </div>
                  <ul className="gls mt-3 divide-y divide-ink/10 rounded-[12px] px-4">
                    {split.shares.map((sh, i) => (
                      <PaidLine
                        key={sh.person.id}
                        name={sh.person.name}
                        index={i}
                        value={amount(sh.amount, cur)}
                        isPayer={payer?.id === sh.person.id}
                        paid={paidIds.includes(sh.person.id)}
                        onToggle={() => togglePaid(sh.person.id)}
                      />
                    ))}
                  </ul>
                  <p className="mt-3 text-[15px] leading-[22px] text-ink/80">
                    Centang yang sudah transfer atau bayar tunai.
                    {session.share ? " Teman juga bisa menandai sendiri lewat link." : ""}
                    {split.over > 0 &&
                      ` Tiap bagian dibulatkan ke atas per ${money(split.roundTo, cur)}, jadi terkumpul ${money(split.over, cur)} lebih.`}
                  </p>
                </section>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 z-20 bg-table pt-3 pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-1px_0_rgba(22,33,29,.12)] md:hidden">
        <div className="mx-auto max-w-[560px]">
          {tray("row")}
          <div className="mt-3 px-5">{send}</div>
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

      <Sheet open={shareOpen} onClose={closeShare} title="Kirim tagihan">
        <ShareForm
          currency={cur}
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

/**
 * One pen per person, with what they owe so far. Per item, tapping picks up
 * that person's pen (tapping it again edits the name); split evenly, there is
 * nothing to mark, so tapping edits the name.
 */
function PenTray({
  layout,
  split,
  currency,
  activeId,
  onTap,
  onAdd,
}: {
  layout: "row" | "grid";
  split: SplitResult;
  currency: string;
  activeId: string | null;
  onTap: (p: Person) => void;
  onAdd?: () => void;
}) {
  const activeRef = useRef<HTMLButtonElement>(null);
  const row = layout === "row";
  useEffect(() => {
    // Centred, so the next friends on either side are in reach. "nearest" leaves the page where it is.
    if (row) activeRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [activeId, row]);

  return (
    <div
      role="group"
      aria-label="Yang ikut makan"
      className={
        row
          ? "flex scroll-px-5 gap-2 overflow-x-auto px-5 py-0.5 [scrollbar-width:none]"
          : "grid max-h-[calc(100dvh_-_440px)] min-h-[148px] auto-rows-[68px] grid-cols-2 gap-2 overflow-y-auto"
      }
    >
      {split.shares.map(({ person, amount: owed }, i) => {
        const on = person.id === activeId;
        return (
          <button
            key={person.id}
            ref={on ? activeRef : undefined}
            type="button"
            onClick={() => onTap(person)}
            aria-pressed={activeId === null ? undefined : on}
            aria-label={`${person.name}, ${amount(owed, currency)}${activeId === null || on ? ", ubah nama" : ""}`}
            className={cx(
              "rounded-[8px] px-3 py-1.5 text-left transition-[background-color,color,transform] duration-150 -outline-offset-2 active:scale-[0.98]",
              row && "min-w-[92px] flex-none",
              on ? "text-paper outline-paper" : "bg-paper hover:bg-[#f1f5f3]",
            )}
            style={on ? { backgroundColor: personColor(i) } : { color: personColor(i) }}
          >
            <span className={cx("block truncate text-[15px] leading-5 font-medium", row && "max-w-[120px]")}>{person.name}</span>
            <Rolling
              text={amount(owed, currency)}
              className="font-narrow text-[28px] leading-[30px] font-bold [font-variant-numeric:proportional-nums]"
            />
          </button>
        );
      })}
      {onAdd && (
        <button
          type="button"
          onClick={onAdd}
          className={cx(
            "flex items-center justify-center gap-2 rounded-[8px] bg-ink/8 px-4 text-[15px] font-medium -outline-offset-2 transition-colors duration-150 hover:bg-ink/12",
            row && "flex-none",
          )}
        >
          <Plus aria-hidden className="size-[18px]" strokeWidth={1.75} />
          Tambah
        </button>
      )}
    </div>
  );
}

const STEP =
  "grid size-11 place-items-center rounded-[8px] transition-colors duration-150 -outline-offset-2 enabled:hover:bg-ink/8 disabled:text-ink/30";

/**
 * A line on the receipt. With a pen in hand, tapping marks it, or takes one
 * serving when the line has several; otherwise tapping corrects it.
 */
function ItemLine({
  item,
  currency,
  people,
  owners,
  activeId,
  onToggle,
  onServe,
  onServeAll,
  onEdit,
}: {
  item: Bill["items"][number];
  currency: string;
  people: Person[];
  owners: string[];
  activeId: string | null;
  onToggle: () => void;
  onServe: (change: 1 | -1) => void;
  onServeAll: () => void;
  onEdit: () => void;
}) {
  const name = item.name || "Item";
  const price = amount(item.lineTotal, currency);
  const label = (
    <>
      {item.quantity !== 1 && `${fmtQty(item.quantity)}x `}
      {name}
    </>
  );

  const editButton = (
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
        {without > 1 && (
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

function AddLine({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mx-2 flex h-11 w-[calc(100%_+_16px)] items-center gap-2 rounded-[6px] px-2 text-[15px] text-ink/70 transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
    >
      <Plus aria-hidden className="size-4" strokeWidth={1.75} />
      {children}
    </button>
  );
}

const roundUnit = (n: number, currency: string) => (isWholeUnit(currency) ? Math.round(n) : n);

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

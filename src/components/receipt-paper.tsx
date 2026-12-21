"use client";

import { useId, useState } from "react";
import { AlertTriangle, Check, Plus, Trash2 } from "lucide-react";
import { amount, money, parseAmount } from "@/lib/money";
import { billTotals, newId, type Bill, type BillCharge, type BillItem } from "@/lib/bill";

type Props = {
  bill: Bill;
  editable?: boolean;
  onChange?: (bill: Bill) => void;
};

const scanTime = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function ReceiptPaper({ bill, editable = false, onChange }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const totals = billTotals(bill);
  const cur = bill.currency;

  const update = (next: Partial<Bill>) => onChange?.({ ...bill, ...next });

  const saveItem = (item: BillItem) => {
    update({ items: bill.items.map((i) => (i.id === item.id ? item : i)) });
    setEditing(null);
  };
  const removeItem = (id: string) => {
    update({ items: bill.items.filter((i) => i.id !== id) });
    setEditing(null);
  };
  const addItem = () => {
    const item: BillItem = { id: newId("i"), name: "", quantity: 1, lineTotal: 0 };
    update({ items: [...bill.items, item] });
    setEditing(item.id);
  };
  const saveCharge = (charge: BillCharge) => {
    update({ charges: bill.charges.map((c) => (c.id === charge.id ? charge : c)) });
    setEditing(null);
  };
  const removeCharge = (id: string) => {
    update({ charges: bill.charges.filter((c) => c.id !== id) });
    setEditing(null);
  };
  const addCharge = () => {
    const charge: BillCharge = { id: newId("c"), label: "", kind: "other", amount: 0 };
    update({ charges: [...bill.charges, charge] });
    setEditing(charge.id);
  };

  return (
    <div className="paper bg-paper px-5 pt-6 pb-8 font-mono text-[13px] leading-5 text-ink">
      <header className="text-center">
        <p className="text-[15px] font-semibold leading-6">
          {bill.merchant || "Struk tanpa nama"}
        </p>
        <p className="text-[12px] text-ink-3" suppressHydrationWarning>
          Dibaca {scanTime.format(new Date(bill.scannedAt))}
        </p>
      </header>

      <Rule />

      <ul className="flex flex-col gap-1">
        {bill.items.map((item) =>
          editable && editing === item.id ? (
            <li key={item.id}>
              <ItemEditor
                item={item}
                currency={cur}
                onSave={saveItem}
                onRemove={() => removeItem(item.id)}
                onCancel={() =>
                  item.name === "" && item.lineTotal === 0
                    ? removeItem(item.id)
                    : setEditing(null)
                }
              />
            </li>
          ) : (
            <li key={item.id}>
              <Row
                editable={editable}
                onEdit={() => setEditing(item.id)}
                label={item.name || "Item tanpa nama"}
                sub={
                  item.quantity !== 1
                    ? `${fmtQty(item.quantity)} x ${amount(item.lineTotal / item.quantity, cur)}`
                    : undefined
                }
                value={amount(item.lineTotal, cur)}
              />
            </li>
          ),
        )}
      </ul>

      {editable && (
        <AddButton onClick={addItem} disabled={editing !== null}>
          Tambah item
        </AddButton>
      )}

      <Rule />

      <div className="flex flex-col gap-1">
        <Line label="Subtotal" value={amount(totals.itemsSum, cur)} />
        {bill.charges.map((charge) =>
          editable && editing === charge.id ? (
            <ChargeEditor
              key={charge.id}
              charge={charge}
              currency={cur}
              onSave={saveCharge}
              onRemove={() => removeCharge(charge.id)}
              onCancel={() =>
                charge.label === "" && charge.amount === 0
                  ? removeCharge(charge.id)
                  : setEditing(null)
              }
            />
          ) : (
            <Row
              key={charge.id}
              editable={editable}
              onEdit={() => setEditing(charge.id)}
              label={charge.label || "Biaya"}
              value={amount(charge.amount, cur)}
              muted
            />
          ),
        )}
        {bill.pricesIncludeTax && (
          <p className="text-[12px] text-ink-3">Harga sudah termasuk pajak</p>
        )}
      </div>

      {editable && (
        <AddButton onClick={addCharge} disabled={editing !== null}>
          Tambah pajak, service atau diskon
        </AddButton>
      )}

      <div className="mt-3 border-t-2 border-ink pt-3">
        {editable && editing === "total" ? (
          <TotalEditor
            value={bill.printedTotal ?? totals.computed}
            currency={cur}
            onSave={(v) => {
              update({ printedTotal: v });
              setEditing(null);
            }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <Row
            editable={editable}
            onEdit={() => setEditing("total")}
            label={bill.printedTotal == null ? "Total (dihitung)" : "Total"}
            value={money(totals.payable, cur)}
            strong
          />
        )}
      </div>

      <CheckLine diff={totals.diff} computed={totals.computed} currency={cur} editable={editable} />

      {bill.notes.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1 text-[12px] text-ink-2">
          {bill.notes.map((n, i) => (
            <li key={i} className="flex gap-2">
              <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-stamp" strokeWidth={1.75} />
              <span>{n}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function fmtQty(q: number) {
  return Number.isInteger(q) ? String(q) : q.toFixed(2).replace(".", ",");
}

function Rule() {
  return <div aria-hidden className="my-3 border-t border-dashed border-ink/35" />;
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 px-2 text-ink-2">
      <span>{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

function Row({
  label,
  sub,
  value,
  editable,
  onEdit,
  muted,
  strong,
}: {
  label: string;
  sub?: string;
  value: string;
  editable: boolean;
  onEdit: () => void;
  muted?: boolean;
  strong?: boolean;
}) {
  const content = (
    <>
      <span className="min-w-0 text-left">
        <span className={strong ? "text-[15px] font-semibold" : undefined}>{label}</span>
        {sub && <span className="block text-[12px] text-ink-3">{sub}</span>}
      </span>
      <span
        className={`tabular shrink-0 ${strong ? "text-[17px] font-semibold text-stamp" : ""} ${
          muted ? "text-ink-2" : ""
        }`}
      >
        {value}
      </span>
    </>
  );
  const cls = `flex w-full items-start justify-between gap-4 rounded-md px-2 py-1 ${
    muted ? "text-ink-2" : ""
  }`;
  if (!editable) return <div className={cls}>{content}</div>;
  return (
    <button
      type="button"
      onClick={onEdit}
      className={`${cls} transition-colors duration-150 hover:bg-paper-2 active:bg-paper-2`}
      aria-label={`Ubah ${label}, ${value}`}
    >
      {content}
    </button>
  );
}

function AddButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="mt-2 flex h-9 items-center gap-2 rounded-md px-2 text-[12px] text-ink-2 transition-colors duration-150 hover:bg-paper-2 disabled:opacity-40"
    >
      <Plus aria-hidden className="size-4" strokeWidth={1.5} />
      {children}
    </button>
  );
}

const inputCls =
  "h-10 w-full rounded-md border border-ink/15 bg-white px-2.5 text-[16px] text-ink tabular placeholder:text-ink-3 focus:border-ink/50 focus:outline-none";

function EditorShell({
  children,
  onSubmit,
  onRemove,
  onCancel,
}: {
  children: React.ReactNode;
  onSubmit: () => void;
  onRemove?: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="flex flex-col gap-2 rounded-lg bg-paper-2 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      {children}
      <div className="flex items-center justify-between gap-2">
        {onRemove ? (
          <button
            type="button"
            onClick={onRemove}
            className="flex h-9 items-center gap-1.5 rounded-md px-2 text-[12px] text-stamp transition-colors duration-150 hover:bg-paper"
          >
            <Trash2 aria-hidden className="size-4" strokeWidth={1.5} />
            Hapus
          </button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 rounded-md px-3 text-[12px] text-ink-2 transition-colors duration-150 hover:bg-paper"
          >
            Batal
          </button>
          <button
            type="submit"
            className="flex h-9 items-center gap-1.5 rounded-md bg-ink px-3 text-[12px] font-medium text-paper transition-[transform,background-color] duration-150 active:scale-[0.97]"
          >
            <Check aria-hidden className="size-4" strokeWidth={1.75} />
            Simpan
          </button>
        </div>
      </div>
    </form>
  );
}

function ItemEditor({
  item,
  currency,
  onSave,
  onRemove,
  onCancel,
}: {
  item: BillItem;
  currency: string;
  onSave: (i: BillItem) => void;
  onRemove: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(item.name);
  const [qty, setQty] = useState(String(item.quantity));
  const [total, setTotal] = useState(item.lineTotal ? amount(item.lineTotal, currency) : "");
  return (
    <EditorShell
      onCancel={onCancel}
      onRemove={onRemove}
      onSubmit={() => {
        const q = Number(qty.replace(",", "."));
        onSave({
          ...item,
          name: name.trim(),
          quantity: Number.isFinite(q) && q > 0 ? q : 1,
          lineTotal: parseAmount(total, currency) ?? 0,
        });
      }}
    >
      <label className="sr-only" htmlFor={`${id}-name`}>Nama item</label>
      <input
        id={`${id}-name`}
        className={inputCls}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Nama item"
        autoComplete="off"
        autoFocus
      />
      <div className="grid grid-cols-[72px_1fr] gap-2">
        <div>
          <label className="mb-1 block text-[12px] text-ink-2" htmlFor={`${id}-qty`}>Jumlah</label>
          <input
            id={`${id}-qty`}
            className={inputCls}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
          />
        </div>
        <div>
          <label className="mb-1 block text-[12px] text-ink-2" htmlFor={`${id}-total`}>
            Harga total baris
          </label>
          <input
            id={`${id}-total`}
            className={inputCls}
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            inputMode="numeric"
            placeholder="25.000"
            autoComplete="off"
          />
        </div>
      </div>
    </EditorShell>
  );
}

const KIND_LABEL: Record<BillCharge["kind"], string> = {
  tax: "Pajak",
  service: "Service",
  other: "Biaya lain",
  discount: "Diskon",
  rounding: "Pembulatan",
};

function ChargeEditor({
  charge,
  currency,
  onSave,
  onRemove,
  onCancel,
}: {
  charge: BillCharge;
  currency: string;
  onSave: (c: BillCharge) => void;
  onRemove: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [kind, setKind] = useState(charge.kind);
  const [label, setLabel] = useState(charge.label);
  const [value, setValue] = useState(
    charge.amount ? amount(Math.abs(charge.amount), currency) : "",
  );
  return (
    <EditorShell
      onCancel={onCancel}
      onRemove={onRemove}
      onSubmit={() => {
        const n = Math.abs(parseAmount(value, currency) ?? 0);
        const negative = kind === "discount" || (kind === "rounding" && value.trim().startsWith("-"));
        onSave({
          ...charge,
          kind,
          label: label.trim() || KIND_LABEL[kind],
          amount: negative ? -n : n,
        });
      }}
    >
      <div className="grid grid-cols-[1fr_1fr] gap-2">
        <div>
          <label className="mb-1 block text-[12px] text-ink-2" htmlFor={`${id}-kind`}>Jenis</label>
          <select
            id={`${id}-kind`}
            className={inputCls}
            value={kind}
            onChange={(e) => setKind(e.target.value as BillCharge["kind"])}
          >
            {Object.entries(KIND_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[12px] text-ink-2" htmlFor={`${id}-amount`}>
            {kind === "discount" ? "Potongan" : "Jumlah"}
          </label>
          <input
            id={`${id}-amount`}
            className={inputCls}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            inputMode={kind === "rounding" ? "text" : "numeric"}
            placeholder="10.000"
            autoComplete="off"
            autoFocus
          />
        </div>
      </div>
      <label className="sr-only" htmlFor={`${id}-label`}>Nama di struk</label>
      <input
        id={`${id}-label`}
        className={inputCls}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder={`Nama di struk, misalnya ${kind === "tax" ? "PB1 10%" : KIND_LABEL[kind]}`}
        autoComplete="off"
      />
    </EditorShell>
  );
}

function TotalEditor({
  value,
  currency,
  onSave,
  onCancel,
}: {
  value: number;
  currency: string;
  onSave: (v: number) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(amount(value, currency));
  return (
    <EditorShell
      onCancel={onCancel}
      onSubmit={() => {
        const n = parseAmount(text, currency);
        if (n != null && n > 0) onSave(n);
        else onCancel();
      }}
    >
      <label className="block text-[12px] text-ink-2" htmlFor={`${id}-total`}>
        Total yang tertulis di struk
      </label>
      <input
        id={`${id}-total`}
        className={inputCls}
        value={text}
        onChange={(e) => setText(e.target.value)}
        inputMode="numeric"
        autoComplete="off"
        autoFocus
      />
    </EditorShell>
  );
}

function CheckLine({
  diff,
  computed,
  currency,
  editable,
}: {
  diff: number;
  computed: number;
  currency: string;
  editable: boolean;
}) {
  if (diff === 0) {
    return (
      <p className="mt-3 flex items-center gap-2 px-2 text-[12px] text-ink-2">
        <Check aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />
        Semua angka cocok dengan total struk
      </p>
    );
  }
  return (
    <div role="status" className="mt-3 rounded-md bg-stamp/8 px-2 py-2 text-[12px] leading-[18px] text-ink">
      <p className="flex gap-2">
        <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-stamp" strokeWidth={1.75} />
        <span>
          Hitungan per baris {money(computed, currency)}, selisih {money(Math.abs(diff), currency)} dari
          total struk.{" "}
          {editable
            ? "Ketuk baris yang salah untuk membetulkan. Pembagian tetap memakai total struk."
            : "Pembagian memakai total struk."}
        </span>
      </p>
    </div>
  );
}

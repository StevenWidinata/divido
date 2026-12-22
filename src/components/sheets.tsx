"use client";

import { useId, useState } from "react";
import { Check, Copy, Link2, MessageCircle, Trash2 } from "lucide-react";
import { BigButton, cx } from "./ui";
import { amount, money, parseAmount } from "@/lib/money";
import type { BillCharge, BillItem } from "@/lib/bill";
import type { Person } from "@/lib/people";
import type { RoundTo } from "@/lib/split";
import { isWholeUnit } from "@/lib/receipt";
import { whatsappUrl } from "@/lib/share-text";

function Label({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-2 block text-[13px] text-ink/60">
      {children}
    </label>
  );
}

function Actions({ onRemove, removeLabel }: { onRemove?: () => void; removeLabel?: string }) {
  return (
    <div className="mt-6 flex items-center gap-3">
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="flex h-14 shrink-0 items-center gap-2 rounded-[14px] px-5 text-[15px] text-warn transition-colors duration-150 hover:bg-ink/5"
        >
          <Trash2 aria-hidden className="size-[18px]" strokeWidth={1.75} />
          {removeLabel ?? "Hapus"}
        </button>
      )}
      <BigButton type="submit">
        <Check aria-hidden className="size-[18px]" strokeWidth={2} />
        Simpan
      </BigButton>
    </div>
  );
}

export function ItemForm({
  item,
  currency,
  onSave,
  onRemove,
}: {
  item: BillItem;
  currency: string;
  onSave: (i: BillItem) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(item.name);
  const [qty, setQty] = useState(String(item.quantity));
  const [total, setTotal] = useState(item.lineTotal ? amount(item.lineTotal, currency) : "");
  return (
    <form
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        const q = Number(qty.replace(",", "."));
        onSave({
          ...item,
          name: name.trim() || "Item",
          quantity: Number.isFinite(q) && q > 0 ? q : 1,
          lineTotal: parseAmount(total, currency) ?? 0,
        });
      }}
    >
      <Label htmlFor={`${id}n`}>Nama item</Label>
      <input id={`${id}n`} className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" autoFocus />
      <div className="mt-4 grid grid-cols-[88px_1fr] gap-3">
        <div>
          <Label htmlFor={`${id}q`}>Jumlah</Label>
          <input id={`${id}q`} className="field" value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" autoComplete="off" />
        </div>
        <div>
          <Label htmlFor={`${id}t`}>Harga total baris</Label>
          <input
            id={`${id}t`}
            className="field font-mono"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            inputMode="numeric"
            placeholder="25.000"
            autoComplete="off"
          />
        </div>
      </div>
      <Actions onRemove={onRemove} />
    </form>
  );
}

const KIND_LABEL: Record<BillCharge["kind"], string> = {
  tax: "Pajak",
  service: "Service",
  discount: "Diskon",
  rounding: "Pembulatan",
  other: "Biaya lain",
};

export function ChargeForm({
  charge,
  currency,
  onSave,
  onRemove,
}: {
  charge: BillCharge;
  currency: string;
  onSave: (c: BillCharge) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const [kind, setKind] = useState(charge.kind);
  const [label, setLabel] = useState(charge.label);
  const [value, setValue] = useState(charge.amount ? amount(Math.abs(charge.amount), currency) : "");
  const [negative, setNegative] = useState(charge.amount < 0);
  return (
    <form
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Math.abs(parseAmount(value, currency) ?? 0);
        const neg = kind === "discount" || (kind === "rounding" && negative);
        onSave({ ...charge, kind, label: label.trim() || KIND_LABEL[kind], amount: neg ? -n : n });
      }}
    >
      <Label htmlFor={`${id}k`}>Jenis</Label>
      <div id={`${id}k`} role="radiogroup" aria-label="Jenis" className="flex flex-wrap gap-2">
        {(Object.keys(KIND_LABEL) as BillCharge["kind"][]).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={cx(
              "h-10 rounded-[12px] px-4 text-[14px] transition-colors duration-150",
              kind === k ? "bg-ink text-screen" : "text-ink/80 shadow-[inset_0_0_0_1px_rgba(243,242,233,.14)]",
            )}
          >
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-[1fr_1fr] gap-3">
        <div>
          <Label htmlFor={`${id}l`}>Nama di struk</Label>
          <input
            id={`${id}l`}
            className="field"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={kind === "tax" ? "PB1 10%" : KIND_LABEL[kind]}
            autoComplete="off"
          />
        </div>
        <div>
          <Label htmlFor={`${id}v`}>{kind === "discount" ? "Potongan" : "Jumlah"}</Label>
          <input
            id={`${id}v`}
            className="field font-mono"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            inputMode="numeric"
            placeholder="10.000"
            autoComplete="off"
            autoFocus
          />
        </div>
      </div>
      {kind === "rounding" && (
        <label className="mt-4 flex items-center gap-3 text-[14px] text-ink/80">
          <input type="checkbox" checked={negative} onChange={(e) => setNegative(e.target.checked)} className="size-5 accent-lime" />
          Mengurangi tagihan
        </label>
      )}
      <Actions onRemove={onRemove} />
    </form>
  );
}

export function TotalForm({
  value,
  currency,
  onSave,
}: {
  value: number;
  currency: string;
  onSave: (v: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState(amount(value, currency));
  return (
    <form
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        const n = parseAmount(text, currency);
        if (n != null && n > 0) onSave(n);
      }}
    >
      <Label htmlFor={`${id}t`}>Total yang tertulis di struk</Label>
      <input
        id={`${id}t`}
        className="field font-mono"
        value={text}
        onChange={(e) => setText(e.target.value)}
        inputMode="numeric"
        autoComplete="off"
        autoFocus
      />
      <p className="mt-3 text-[13px] leading-5 text-ink/60">
        Ini jumlah yang dibagi, karena ini yang dibayar ke kasir.
      </p>
      <Actions />
    </form>
  );
}

export function PersonForm({
  person,
  canRemove,
  onSave,
  onRemove,
}: {
  person: Person;
  canRemove: boolean;
  onSave: (p: Person) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(/^Orang \d+$/.test(person.name) ? "" : person.name);
  return (
    <form
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...person, name: name.trim() || person.name });
      }}
    >
      <Label htmlFor={`${id}n`}>Nama</Label>
      <input
        id={`${id}n`}
        className="field"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={person.name}
        autoComplete="off"
        autoCapitalize="words"
        maxLength={24}
        autoFocus
      />
      <Actions onRemove={canRemove ? onRemove : undefined} removeLabel="Hapus orang" />
    </form>
  );
}

export function MerchantForm({ merchant, onSave }: { merchant: string | null; onSave: (m: string | null) => void }) {
  const id = useId();
  const [name, setName] = useState(merchant ?? "");
  return (
    <form
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(name.trim() || null);
      }}
    >
      <Label htmlFor={`${id}n`}>Nama tempat makan</Label>
      <input
        id={`${id}n`}
        className="field"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Warung Bu Sri"
        autoComplete="off"
        autoCapitalize="words"
        maxLength={80}
        autoFocus
      />
      <Actions />
    </form>
  );
}

const ROUND_OPTIONS: { value: RoundTo; label: string }[] = [
  { value: 0, label: "Tanpa" },
  { value: 100, label: "Rp 100" },
  { value: 500, label: "Rp 500" },
  { value: 1000, label: "Rp 1.000" },
];

export function ShareForm({
  total,
  currency,
  subtitle,
  people,
  payerId,
  roundTo,
  transferInfo,
  onPayer,
  onRound,
  onTransfer,
  getText,
  link,
  linkState,
  linkError,
  onRetryLink,
}: {
  total: number;
  currency: string;
  subtitle: string;
  people: Person[];
  payerId: string | null;
  roundTo: RoundTo;
  transferInfo: string;
  onPayer: (id: string) => void;
  onRound: (r: RoundTo) => void;
  onTransfer: (v: string) => void;
  getText: () => string;
  link: string | null;
  linkState: "none" | "creating" | "ready" | "error";
  linkError: string | null;
  onRetryLink: () => void;
}) {
  const id = useId();
  const [done, setDone] = useState<"wa" | "copy" | "link" | null>(null);

  const copyLink = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      flash("link");
    } catch {
      setDone(null);
    }
  };

  const flash = (k: "wa" | "copy" | "link") => {
    setDone(k);
    setTimeout(() => setDone((d) => (d === k ? null : d)), 2400);
  };

  const openWhatsApp = () => {
    window.open(whatsappUrl(getText()), "_blank", "noopener");
    flash("wa");
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(getText());
      flash("copy");
    } catch {
      setDone(null);
    }
  };

  const chip = (active: boolean) =>
    cx(
      "h-11 rounded-[22px] px-4 text-[14px] transition-colors duration-150",
      active ? "bg-screen text-lime" : "text-screen shadow-[inset_0_0_0_1px_var(--on-lime-18)] hover:bg-screen/5",
    );

  return (
    <div>
      <p className="mt-4 text-[56px] leading-[60px] font-light tracking-[-2.6px] tabular">{money(total, currency)}</p>
      <p className="mt-1 text-[14px] leading-5 text-[var(--on-lime-60)]">{subtitle}</p>

      {people.length > 1 && (
        <>
          <p className="cap mt-6">Dibayar ke kasir oleh</p>
          <div role="radiogroup" aria-label="Dibayar ke kasir oleh" className="mt-2 flex flex-wrap gap-2">
            {people.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={payerId === p.id}
                onClick={() => onPayer(p.id)}
                className={chip(payerId === p.id)}
              >
                {p.name}
              </button>
            ))}
          </div>
        </>
      )}

      {isWholeUnit(currency) && people.length > 1 && (
        <>
          <p className="cap mt-5">Bulatkan per orang ke atas</p>
          <div role="radiogroup" aria-label="Pembulatan per orang" className="mt-2 flex flex-wrap gap-2">
            {ROUND_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={roundTo === o.value}
                onClick={() => onRound(o.value)}
                className={chip(roundTo === o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </>
      )}

      <label htmlFor={`${id}tr`} className="cap mt-5 block">
        Rekening atau e-wallet (opsional)
      </label>
      <input
        id={`${id}tr`}
        className="field mt-2"
        value={transferInfo}
        onChange={(e) => onTransfer(e.target.value)}
        placeholder="BCA 1234567890 a.n. Raka"
        autoComplete="off"
        maxLength={80}
      />

      <p className="cap mt-5">Link untuk teman</p>
      <div className="mt-2 flex min-h-14 items-center gap-3 rounded-[12px] px-4 shadow-[inset_0_0_0_1px_var(--on-lime-18)]">
        <Link2 aria-hidden className="size-[18px] flex-none" strokeWidth={1.75} />
        <span className="min-w-0 flex-1 text-[14px] leading-5">
          {linkState === "ready" && link ? (
            <span className="block truncate font-mono text-[13px]">{link.replace(/^https?:\/\//, "")}</span>
          ) : linkState === "error" ? (
            <span className="block text-[var(--on-lime-60)]">{linkError ?? "Link gagal dibuat."}</span>
          ) : (
            <span className="block text-[var(--on-lime-60)]">Menyiapkan link…</span>
          )}
          <span className="block text-[12px] leading-4 text-[var(--on-lime-60)]">
            Teman buka link ini untuk lihat bagiannya dan tandai sudah transfer
          </span>
        </span>
        {linkState === "error" ? (
          <button type="button" onClick={onRetryLink} className="h-9 flex-none rounded-[18px] bg-screen px-3 text-[13px] font-medium text-lime">
            Coba lagi
          </button>
        ) : (
          <button
            type="button"
            onClick={copyLink}
            disabled={!link}
            className="h-9 flex-none rounded-[18px] bg-[var(--on-lime-08)] px-3 text-[13px] font-medium disabled:opacity-40"
          >
            {done === "link" ? "Disalin" : "Salin"}
          </button>
        )}
      </div>

      <div className="mt-6 flex flex-col gap-2">
        <BigButton tone="screen" onClick={openWhatsApp} disabled={linkState === "creating"}>
          {done === "wa" ? (
            <>
              <Check aria-hidden className="size-[18px]" strokeWidth={2} />
              Dibuka di WhatsApp
            </>
          ) : (
            <>
              <MessageCircle aria-hidden className="size-[18px]" strokeWidth={1.75} />
              Kirim ke WhatsApp
            </>
          )}
        </BigButton>
        <button
          type="button"
          onClick={copy}
          className="flex h-12 items-center justify-center gap-2 rounded-[14px] text-[15px] font-medium text-screen transition-colors duration-150 hover:bg-screen/5"
        >
          {done === "copy" ? (
            <>
              <Check aria-hidden className="size-4" strokeWidth={2} />
              Teks disalin
            </>
          ) : (
            <>
              <Copy aria-hidden className="size-4" strokeWidth={1.75} />
              Salin teks
            </>
          )}
        </button>
      </div>
      <span aria-live="polite" className="sr-only">
        {done === "copy" ? "Teks disalin" : done === "link" ? "Link disalin" : done === "wa" ? "WhatsApp dibuka" : ""}
      </span>
    </div>
  );
}

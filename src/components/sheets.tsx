"use client";

import { useId, useState } from "react";
import { Check, ChevronDown, Copy, Link2, MessageCircle, Trash2 } from "lucide-react";
import { BigButton, Segment, cx, onRadioKeys } from "./ui";
import { amount, parseAmount } from "@/lib/money";
import type { BillCharge, BillItem } from "@/lib/bill";
import { personColor, type Person } from "@/lib/people";
import type { RoundTo } from "@/lib/split";
import { isWholeUnit } from "@/lib/receipt";
import { whatsappUrl } from "@/lib/share-text";

function Label({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-2 block text-[15px] text-ink/70">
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
          className="flex h-14 shrink-0 items-center gap-2 rounded-[10px] px-5 text-[16px] text-warn transition-colors duration-150 hover:bg-ink/5"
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
  const q = Number(qty.replace(",", "."));
  const lineTotal = parseAmount(total, currency) ?? 0;
  const several = Number.isFinite(q) && q > 1 && lineTotal > 0;
  const unit = amount(lineTotal / q, currency);
  const exact = several && Math.abs((parseAmount(unit, currency) ?? 0) * q - lineTotal) < 0.005;
  return (
    <form
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          ...item,
          name: name.trim() || "Item",
          quantity: Number.isFinite(q) && q > 0 ? q : 1,
          lineTotal,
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
            className="field"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            inputMode="numeric"
            placeholder="25.000"
            autoComplete="off"
            aria-describedby={`${id}h`}
          />
        </div>
      </div>
      <p id={`${id}h`} className="mt-2 min-h-5 text-[15px] leading-5 text-ink/70">
        {several &&
          (exact ? `${qty.trim()} x ${unit} = ${amount(lineTotal, currency)}` : `Sekitar ${unit} per porsi`)}
      </p>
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
      <div id={`${id}k`} role="radiogroup" aria-label="Jenis" onKeyDown={onRadioKeys} className="flex flex-wrap gap-2">
        {(Object.keys(KIND_LABEL) as BillCharge["kind"][]).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            tabIndex={kind === k ? 0 : -1}
            onClick={() => setKind(k)}
            className={cx(
              "h-11 rounded-[8px] px-4 text-[16px] transition-colors duration-150",
              kind === k ? "bg-ink text-paper" : "text-ink/80 shadow-[inset_0_0_0_1px_rgba(22,33,29,.14)]",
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
            className="field"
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
        <label className="mt-4 flex items-center gap-3 text-[15px] text-ink/80">
          <input type="checkbox" checked={negative} onChange={(e) => setNegative(e.target.checked)} className="size-5 accent-sun" />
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
        className="field"
        value={text}
        onChange={(e) => setText(e.target.value)}
        inputMode="numeric"
        autoComplete="off"
        autoFocus
      />
      <p className="mt-3 text-[14px] leading-5 text-ink/70">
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

function SwitchRow({ on, onChange, title, note }: { on: boolean; onChange: (on: boolean) => void; title: string; note: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="-mx-2 flex w-[calc(100%_+_16px)] items-center justify-between gap-4 rounded-[8px] px-2 py-2 text-left transition-colors duration-150 hover:bg-ink/5"
    >
      <span className="min-w-0">
        <span className="block text-[17px] leading-6 font-medium">{title}</span>
        <span className="block text-[15px] leading-5 text-ink/70">{note}</span>
      </span>
      <span
        aria-hidden
        className={cx("flex h-7 w-12 flex-none items-center rounded-full p-1 transition-colors duration-150", on ? "bg-ink" : "bg-ink/30")}
      >
        <span className={cx("size-5 rounded-full bg-paper transition-transform duration-150", on && "translate-x-5")} />
      </span>
    </button>
  );
}

const ROUND_OPTIONS: { value: RoundTo; label: string }[] = [
  { value: 0, label: "Tanpa" },
  { value: 100, label: "Rp 100" },
  { value: 500, label: "Rp 500" },
  { value: 1000, label: "Rp 1.000" },
];

export function ShareForm({
  currency,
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
  friendsPick,
  onFriendsPick,
  locked,
  onLock,
  leftovers,
}: {
  currency: string;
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
  friendsPick: boolean;
  onFriendsPick: (on: boolean) => void;
  locked: boolean;
  onLock: (on: boolean) => void;
  /** items not fully taken yet */
  leftovers: number;
}) {
  const id = useId();
  const [done, setDone] = useState<"wa" | "text" | "link" | "blocked" | null>(null);
  const payer = people.find((p) => p.id === payerId);

  const flash = (k: "wa" | "text" | "link" | "blocked") => {
    setDone(k);
    setTimeout(() => setDone((d) => (d === k ? null : d)), 2400);
  };
  const openWhatsApp = () => {
    window.open(whatsappUrl(getText()), "_blank", "noopener");
    flash("wa");
  };
  const copy = async (k: "text" | "link", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      flash(k);
    } catch {
      flash("blocked");
    }
  };

  const secondary =
    "flex h-12 items-center justify-center gap-2 rounded-[10px] text-[16px] font-medium transition-colors duration-150 enabled:hover:bg-ink/8 disabled:opacity-50";

  return (
    <div>
      {people.length > 1 && (
        <>
          <p id={`${id}p`} className="cap mt-3">
            Siapa yang bayar ke kasir?
          </p>
          <div role="radiogroup" aria-labelledby={`${id}p`} onKeyDown={onRadioKeys} className="mt-3 flex flex-wrap gap-2">
            {people.map((p, i) => {
              const on = payerId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on || (!payer && i === 0) ? 0 : -1}
                  onClick={() => onPayer(p.id)}
                  className={cx(
                    "h-11 max-w-full truncate rounded-[8px] px-4 text-[16px] font-medium transition-colors duration-150",
                    on ? "text-paper" : "bg-ink/5 hover:bg-ink/8",
                  )}
                  style={on ? { backgroundColor: personColor(i) } : { color: personColor(i) }}
                >
                  {p.name}
                </button>
              );
            })}
          </div>
        </>
      )}

      {people.length > 1 && (
        <div className="mt-5">
          {!locked && (
            <SwitchRow
              on={friendsPick}
              onChange={onFriendsPick}
              title="Teman pilih sendiri yang dimakan"
              note="Mereka ketuk pesanannya di link, tagihanmu ikut berubah."
            />
          )}
          <SwitchRow
            on={locked}
            onChange={onLock}
            title="Kunci tagihan"
            note={
              leftovers > 0 && !locked
                ? `Jumlahnya jadi final. ${leftovers} item yang belum habis dibagi ke semua.`
                : "Jumlahnya jadi final. Bisa dibuka lagi kapan saja."
            }
          />
        </div>
      )}

      <label htmlFor={`${id}tr`} className="cap mt-6 block">
        Transfer ke mana?
      </label>
      <input
        id={`${id}tr`}
        className="field mt-3"
        value={transferInfo}
        onChange={(e) => onTransfer(e.target.value)}
        placeholder={`BCA 1234567890 a.n. ${payer?.name ?? "Raka"}`}
        aria-describedby={`${id}trh`}
        autoComplete="off"
        spellCheck={false}
        maxLength={80}
      />
      <p id={`${id}trh`} className="mt-2 text-[15px] leading-5 text-ink/70">
        Rekening atau e-wallet. Boleh dikosongkan.
      </p>

      {!locked && isWholeUnit(currency) && people.length > 1 && (
        <>
          <p className="cap mt-6 mb-3">Bulatkan bagian tiap orang ke atas</p>
          <Segment
            label="Bulatkan bagian tiap orang ke atas"
            value={String(roundTo)}
            onChange={(v) => onRound(Number(v) as RoundTo)}
            options={ROUND_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))}
          />
        </>
      )}

      <details className="group mt-4">
        <summary className="flex h-11 cursor-pointer list-none items-center justify-between text-[16px] font-medium [&::-webkit-details-marker]:hidden">
          Lihat pesannya
          <ChevronDown aria-hidden className="size-5 transition-transform duration-150 group-open:rotate-180" strokeWidth={1.75} />
        </summary>
        <p className="mt-1 rounded-[8px] bg-ink/5 px-4 py-3 text-[15px] leading-[22px] break-words whitespace-pre-wrap">
          {getText().replaceAll("*", "")}
        </p>
      </details>

      <div className="sticky -bottom-5 -mx-5 bg-paper px-5 pt-3 pb-3 md:-bottom-6 md:-mx-6 md:px-6">
        {linkState === "error" && (
          <div role="alert" className="mb-3 flex items-center justify-between gap-3 text-[15px] leading-5 text-warn">
            <span>{linkError ?? "Link gagal dibuat."} Pesan tetap bisa dikirim tanpa link.</span>
            <button type="button" onClick={onRetryLink} className="h-11 flex-none px-2 font-medium underline underline-offset-4">
              Coba lagi
            </button>
          </div>
        )}
        <BigButton onClick={openWhatsApp} disabled={linkState === "creating"}>
          <MessageCircle aria-hidden className="size-5" strokeWidth={1.75} />
          {linkState === "creating" ? "Menyiapkan link…" : done === "wa" ? "Dibuka di WhatsApp" : "Kirim ke WhatsApp"}
        </BigButton>
        <div className="mt-1 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => link && copy("link", link)} disabled={!link} className={secondary}>
            {done === "link" ? (
              <Check aria-hidden className="size-[18px]" strokeWidth={2} />
            ) : (
              <Link2 aria-hidden className="size-[18px]" strokeWidth={1.75} />
            )}
            {done === "link" ? "Link disalin" : "Salin link"}
          </button>
          <button type="button" onClick={() => copy("text", getText())} className={secondary}>
            {done === "text" ? (
              <Check aria-hidden className="size-[18px]" strokeWidth={2} />
            ) : (
              <Copy aria-hidden className="size-[18px]" strokeWidth={1.75} />
            )}
            {done === "text" ? "Pesan disalin" : "Salin pesan"}
          </button>
        </div>
        <p aria-live="polite" className={done === "blocked" ? "text-center text-[15px] leading-5 text-warn" : "sr-only"}>
          {done === "text"
            ? "Pesan disalin"
            : done === "link"
              ? "Link disalin"
              : done === "wa"
                ? "WhatsApp dibuka"
                : done === "blocked"
                  ? "Browser menolak menyalin. Salin manual dari Lihat pesannya."
                  : ""}
        </p>
      </div>
    </div>
  );
}

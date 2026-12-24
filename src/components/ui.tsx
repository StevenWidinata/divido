"use client";

import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { initial, personColor } from "@/lib/people";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/**
 * The app fills the window at every size. From 768px up it gets a top bar and
 * its views lay out in two columns; below that they stack.
 */
export function Shell({ brand, nav, children }: { brand: React.ReactNode; nav?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 flex flex-col bg-table">
      <header className="hidden h-16 flex-none md:block">
        <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between px-8">
          {brand}
          {nav && <nav className="flex items-center gap-2">{nav}</nav>}
        </div>
      </header>
      <main className="relative isolate min-h-0 flex-1">{children}</main>
    </div>
  );
}

/** Width and padding shared by every view. */
export const PAGE =
  "mx-auto w-full max-w-[560px] px-5 pt-[max(20px,env(safe-area-inset-top))] pb-[max(32px,env(safe-area-inset-bottom))] md:max-w-[1200px] md:px-8 md:pt-8 md:pb-16";

export const BRAND = "-mx-2 rounded-lg px-2 py-1 font-narrow text-[28px] leading-8 font-bold";

/** A number whose characters roll up and out, and the new ones roll in. */
export function Rolling({ text, className }: { text: string; className?: string }) {
  const [state, setState] = useState({ cur: text, prev: null as string | null, n: 0 });
  if (state.cur !== text) setState({ cur: text, prev: state.cur, n: state.n + 1 });

  const chars = (s: string, cls: string, extra = 0) =>
    [...s].map((ch, i) => (
      <i
        key={i}
        className={cx("inline-block not-italic", cls)}
        style={{ animationDelay: `${i * 35 + extra}ms`, whiteSpace: "pre" }}
      >
        {ch}
      </i>
    ));

  return (
    <span className={cx("relative inline-flex overflow-hidden", className)}>
      <span className="sr-only">{text}</span>
      {state.prev != null && (
        <span key={`p${state.n}`} aria-hidden className="absolute top-0 left-0 flex">
          {chars(state.prev, "roll-out")}
        </span>
      )}
      <span key={`c${state.n}`} aria-hidden className="flex">
        {chars(state.cur, state.n > 0 ? "roll-in" : "", 40)}
      </span>
    </span>
  );
}

/** Arrow keys for a group of role="radio" buttons: move to the next option and choose it. */
export function onRadioKeys(e: React.KeyboardEvent<HTMLElement>) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step) return;
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const at = radios.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  const next = radios[(at + step + radios.length) % radios.length];
  next.focus();
  next.click();
}

/** Two or three options with a dark pill that slides to the chosen one. */
export function Segment<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onRadioKeys}
      className="relative flex h-11 rounded-[6px] p-1 [background:var(--well)]"
    >
      <div
        aria-hidden
        className="seg-pill absolute top-1 bottom-1 left-1 rounded-lg bg-ink transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)]"
        style={{
          width: `calc((100% - 8px) / ${options.length})`,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
          className={cx(
            "relative z-[1] flex-1 rounded-lg text-[15px] transition-colors duration-200",
            o.value === value ? "font-medium text-paper" : "text-ink/70 hover:text-ink/80",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Mark({
  name,
  index,
  size = 40,
  inverted,
}: {
  name: string;
  index: number;
  size?: number;
  /** on a dark surface: white mark, dark initial */
  inverted?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cx("mk", inverted ? "bg-paper text-ink" : "text-paper")}
      style={{
        width: size,
        height: size,
        fontSize: size >= 36 ? 16 : 13,
        backgroundColor: inverted ? undefined : personColor(index),
      }}
    >
      {initial(name)}
    </span>
  );
}

/** On a phone, a sheet that rises from the bottom; on a larger screen, a centred dialog. */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  // Focus goes in when it opens, stays in while it is open, and goes back when it closes.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      panelRef.current
        ?.querySelector<HTMLElement>('[autofocus], input, select, [tabindex="0"], button:not([data-close]):not([tabindex="-1"])')
        ?.focus({ preventScroll: true });
    }, 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key !== "Tab" || !panelRef.current) return;
      const all = [
        ...panelRef.current.querySelectorAll<HTMLElement>("button:not(:disabled), input, select, summary, a[href]"),
      ].filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
      const inside = panelRef.current.contains(document.activeElement);
      const edge = e.shiftKey ? all[0] : all[all.length - 1];
      if (all.length && (!inside || document.activeElement === edge)) {
        e.preventDefault();
        (e.shiftKey ? all[all.length - 1] : all[0]).focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <div className={cx("fixed inset-0 z-50 md:grid md:place-items-center md:p-6", !open && "pointer-events-none")} inert={!open}>
      <div
        aria-hidden
        onClick={onClose}
        className={cx("absolute inset-0 bg-ink/55 transition-opacity duration-300", open ? "opacity-100" : "opacity-0")}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          "sheet-panel scroll-pb-40 absolute inset-x-2 bottom-2 mx-auto max-h-[calc(100%_-_72px)] max-w-[560px] overflow-y-auto overscroll-contain rounded-[16px] px-5 pt-3 pb-5 transition-[transform,opacity] duration-300 md:relative md:inset-auto md:mx-0 md:max-h-full md:w-full md:max-w-[480px] md:rounded-[12px] md:p-6 ease-[cubic-bezier(.22,1,.36,1)]",
          "bg-paper",
          open ? "translate-y-0" : "translate-y-[calc(100%_+_16px)] md:translate-y-2 md:opacity-0",
        )}
      >
        <div
          aria-hidden
          className="mx-auto h-1 w-9 rounded-full bg-ink/20 md:hidden"
        />
        <div className="mt-2 flex items-center justify-between md:mt-0">
          <h2 className="title !text-[28px] !leading-8">{title}</h2>
          <button
            type="button"
            data-close
            onClick={onClose}
            aria-label="Tutup"
            className="-mr-2 grid size-11 place-items-center rounded-full transition-colors duration-150 hover:bg-ink/8"
          >
            <X aria-hidden className="size-5" strokeWidth={1.75} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The primary button. */
export function BigButton({
  children,
  onClick,
  type = "button",
    disabled,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "flex h-14 w-full items-center justify-center gap-2 rounded-[10px] text-[18px] font-semibold transition-[transform,opacity,background-color] duration-150 active:scale-[0.98] disabled:opacity-40",
        "sun enabled:hover:bg-[#ffd55c]",
      )}
    >
      {children}
    </button>
  );
}

/** The rubber stamp on a paid bill. It lands once, when it first appears. */
export function Stamp({ className }: { className?: string }) {
  return (
    <span className={cx("stamp", className)}>
      Lunas
    </span>
  );
}

/** One person in the list of who has transferred; a checkbox when it can be ticked here. */
export function PaidLine({
  name,
  index,
  value,
  isPayer,
  paid,
  me,
  disabled,
  onToggle,
}: {
  name: string;
  index: number;
  value: string;
  isPayer: boolean;
  paid: boolean;
  me?: boolean;
  disabled?: boolean;
  onToggle?: () => void;
}) {
  const canTick = !isPayer && !!onToggle;
  const status = isPayer ? "Bayar ke kasir" : paid ? "Sudah transfer" : canTick ? null : "Belum transfer";
  const body = (
    <>
      <Mark name={name} index={index} size={32} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px] leading-[22px] font-medium">
          {name}
          {me && <span className="font-normal text-ink/70"> (kamu)</span>}
        </span>
        {status && (
          <span className={cx("block text-[15px] leading-5", paid && !isPayer ? "text-done" : "text-ink/70")}>{status}</span>
        )}
      </span>
      <span className="flex-none text-[17px]">{value}</span>
    </>
  );
  if (!canTick) {
    return (
      <li className="flex min-h-16 items-center gap-3 py-2">
        {body}
        {onToggle && <span aria-hidden className="size-6 flex-none" />}
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={paid}
        aria-label={`${name}, ${value}, sudah transfer`}
        disabled={disabled}
        onClick={onToggle}
        className="flex min-h-16 w-full items-center gap-3 py-2 text-left"
      >
        {body}
        <span
          aria-hidden
          className={cx(
            "grid size-6 flex-none place-items-center rounded-[6px] transition-colors duration-150",
            paid ? "bg-done text-paper" : "shadow-[inset_0_0_0_1.5px_rgba(22,33,29,.5)]",
          )}
        >
          {paid && <Check className="size-4" strokeWidth={2.5} />}
        </span>
      </button>
    </li>
  );
}

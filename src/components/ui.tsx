"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { initial } from "@/lib/people";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/**
 * The app fills the window at every size. From 768px up it gets a top bar and
 * its views lay out in two columns; below that they stack.
 */
export function Shell({ brand, nav, children }: { brand: React.ReactNode; nav?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 flex flex-col bg-screen">
      <header className="hidden h-16 flex-none border-b border-ink/8 md:block">
        <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between px-8">
          {brand}
          {nav && <nav className="flex items-center gap-2">{nav}</nav>}
        </div>
      </header>
      <div className="relative isolate min-h-0 flex-1">{children}</div>
    </div>
  );
}

/** Width and padding shared by every view. */
export const PAGE =
  "mx-auto w-full max-w-[560px] px-5 pt-[max(20px,env(safe-area-inset-top))] pb-[max(32px,env(safe-area-inset-bottom))] md:max-w-[1200px] md:px-8 md:pt-10 md:pb-16";

export const BRAND = "-mx-2 rounded-lg px-2 py-1 text-[20px] leading-7 font-medium tracking-[-0.4px]";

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

/** Two or three options with a cream pill that slides to the chosen one. */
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
      className="relative flex h-11 rounded-[12px] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,.05)] [background:var(--well)]"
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
          onClick={() => onChange(o.value)}
          className={cx(
            "relative z-[1] flex-1 rounded-lg text-[14px] transition-colors duration-200",
            o.value === value ? "font-medium text-screen" : "text-ink/55 hover:text-ink/80",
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
  /** on a cream surface: dark mark, light initial */
  inverted?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cx("mk", inverted ? "bg-screen text-ink" : `mk-${index % 3}`)}
      style={{ width: size, height: size, fontSize: size >= 36 ? 14 : 11 }}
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
  tone = "glass",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  tone?: "glass" | "lime";
  children: React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      panelRef.current
        ?.querySelector<HTMLElement>("[autofocus], input, select, button:not([data-close])")
        ?.focus({ preventScroll: true });
    }, 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <div className={cx("fixed inset-0 z-50 md:grid md:place-items-center md:p-6", !open && "pointer-events-none")} inert={!open}>
      <div
        aria-hidden
        onClick={onClose}
        className={cx("absolute inset-0 bg-black/55 transition-opacity duration-300", open ? "opacity-100" : "opacity-0")}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          "sheet-panel absolute inset-x-2 bottom-2 mx-auto max-h-[calc(100%_-_72px)] max-w-[560px] overflow-y-auto overscroll-contain rounded-[24px] px-5 pt-3 pb-5 transition-[transform,opacity] duration-300 md:relative md:inset-auto md:mx-0 md:max-h-full md:w-full md:max-w-[480px] md:rounded-[20px] md:p-6 ease-[cubic-bezier(.22,1,.36,1)]",
          tone === "lime" ? "lime" : "bg-raised shadow-[inset_0_0_0_1px_rgba(243,242,233,.1)]",
          open ? "translate-y-0" : "translate-y-[calc(100%_+_16px)] md:translate-y-2 md:opacity-0",
        )}
      >
        <div
          aria-hidden
          className={cx("mx-auto h-1 w-9 rounded-full md:hidden", tone === "lime" ? "bg-screen/20" : "bg-ink/20")}
        />
        <div className="mt-4 flex items-center justify-between md:mt-0">
          <h2 className="text-[18px] leading-6 font-medium">{title}</h2>
          <button
            type="button"
            data-close
            onClick={onClose}
            aria-label="Tutup"
            className={cx(
              "grid size-8 place-items-center rounded-full",
              tone === "lime" ? "bg-screen/8 text-screen" : "bg-ink/10 text-ink",
            )}
          >
            <X aria-hidden className="size-4" strokeWidth={1.75} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The cream primary button, or dark on a lime sheet. */
export function BigButton({
  children,
  onClick,
  type = "button",
  tone = "ink",
  disabled,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  tone?: "ink" | "screen";
  disabled?: boolean;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "flex h-14 w-full items-center justify-center gap-2 rounded-[14px] text-[16px] font-medium transition-[transform,opacity,background-color] duration-150 active:scale-[0.98] disabled:opacity-40",
        tone === "ink" ? "bg-ink text-screen enabled:hover:bg-white" : "bg-screen text-lime",
      )}
    >
      {children}
    </button>
  );
}

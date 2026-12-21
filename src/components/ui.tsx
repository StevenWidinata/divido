"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { initial } from "@/lib/people";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/**
 * On a phone the app fills the screen. On a larger screen it stands in a phone
 * frame on a dark stage, scaled to fit the window.
 */
export function Shell({ children }: { children: React.ReactNode }) {
  const grainRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const fit = () => {
      const s = Math.min(1, (window.innerHeight - 48) / 844, (window.innerWidth - 32) / 390);
      document.documentElement.style.setProperty("--phone-scale", String(Math.max(0.5, s)));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  // Film grain: a small canvas of seeded grey noise, stretched over the stage.
  useEffect(() => {
    const c = grainRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const img = ctx.createImageData(c.width, c.height);
    let seed = 7;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const v = seed % 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, []);

  return (
    <div className="fixed inset-0 overflow-hidden bg-screen sm:[background:var(--stage-ground)]">
      <canvas
        ref={grainRef}
        width={480}
        height={270}
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden h-full w-full opacity-[0.035] mix-blend-overlay sm:block"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden sm:block"
        style={{
          background:
            "linear-gradient(90deg, rgba(5,6,5,.85) 0%, rgba(5,6,5,0) 26%, rgba(5,6,5,0) 74%, rgba(5,6,5,.85) 100%), linear-gradient(180deg, rgba(5,6,5,0) 70%, rgba(5,6,5,.6) 100%)",
        }}
      />
      <div className="absolute inset-0 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-[844px] sm:w-[390px] sm:[transform:translate(-50%,-50%)_scale(var(--phone-scale,1))] sm:rounded-[60px] sm:bg-frame sm:p-[10px] sm:shadow-[inset_0_0_0_1px_rgba(255,255,255,.08),inset_0_1px_0_rgba(255,255,255,.14),0_40px_80px_rgba(0,0,0,.5)]">
        <div className="relative isolate h-full w-full overflow-hidden bg-screen sm:rounded-[50px]">
          <div aria-hidden className="pointer-events-none absolute -top-10 -right-32 z-0 h-[260px] w-[300px] rounded-full blur-[18px] [background:radial-gradient(closest-side,rgba(227,243,90,.45),rgba(227,243,90,.1)_55%,rgba(227,243,90,0))]" />
          <div aria-hidden className="pointer-events-none absolute top-[520px] -left-36 z-0 h-[260px] w-[300px] rounded-full blur-[20px] [background:radial-gradient(closest-side,rgba(243,242,233,.18),rgba(243,242,233,0))]" />
          <div aria-hidden className="absolute top-3 left-1/2 z-[60] hidden h-8 w-28 -translate-x-1/2 rounded-2xl bg-black sm:block" />
          <div aria-hidden className="absolute bottom-2 left-1/2 z-[60] hidden h-1 w-32 -translate-x-1/2 rounded-full bg-ink/50 sm:block" />
          {children}
        </div>
      </div>
    </div>
  );
}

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
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="relative flex h-10 rounded-[20px] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,.05)] [background:var(--well)]"
    >
      <div
        aria-hidden
        className="seg-pill absolute top-1 bottom-1 left-1 rounded-2xl bg-ink transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)]"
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
            "relative z-[1] flex-1 rounded-2xl text-[14px] transition-colors duration-200",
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

/** A sheet that rises from the bottom of the screen over a dimmed backdrop. */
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
    <div className={cx("absolute inset-0 z-50", !open && "pointer-events-none")} inert={!open}>
      <div
        aria-hidden
        onClick={onClose}
        className={cx(
          "absolute inset-0 bg-black/55 transition-opacity duration-300",
          open ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          "sheet-panel absolute inset-x-2 bottom-2 max-h-[calc(100%_-_72px)] overflow-y-auto rounded-[40px] px-5 pt-3 pb-5 transition-transform duration-[380ms] ease-[cubic-bezier(.22,1,.36,1)]",
          tone === "lime"
            ? "lime"
            : "bg-[#171b18] shadow-[inset_0_1px_0_rgba(255,255,255,.12),inset_0_0_0_1px_rgba(255,255,255,.07)]",
          open ? "translate-y-0" : "translate-y-[calc(100%_+_16px)]",
        )}
      >
        <div
          aria-hidden
          className={cx("mx-auto h-1 w-9 rounded-full", tone === "lime" ? "bg-screen/20" : "bg-ink/20")}
        />
        <div className="mt-4 flex items-center justify-between">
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
        "flex h-14 w-full items-center justify-center gap-2 rounded-[28px] text-[16px] font-medium transition-[transform,opacity] duration-150 active:scale-[0.98] disabled:opacity-40",
        tone === "ink" ? "bg-ink text-screen" : "bg-screen text-lime",
      )}
    >
      {children}
    </button>
  );
}

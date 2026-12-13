"use client";
import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import Link from "next/link";
import { Dialog as RDialog, DropdownMenu, Tooltip as RTooltip, Popover as RPopover } from "radix-ui";
import { Check, ChevronDown, Copy, LoaderCircle, X } from "lucide-react";
import clsx from "clsx";

export const cn = clsx;

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Lets something animate out even though React removes it at once: call this
 * just before the element leaves, and a copy is left in its place just long
 * enough to play the `.ghost` exit. `pinned` copies the element's box; leave it
 * off for things that already cover a fixed area, such as an overlay.
 */
export function ghostExit(node: HTMLElement | null | undefined, pinned = true) {
  // Radix has already played the exit for anything it closed itself.
  if (!node || !node.isConnected || node.dataset.state === "closed" || reducedMotion()) return;
  const rect = node.getBoundingClientRect();
  const copy = node.cloneNode(true) as HTMLElement;
  // A clone forgets what was typed into it.
  const fields = "input,textarea,select";
  const from = node.querySelectorAll<HTMLInputElement>(fields);
  copy.querySelectorAll<HTMLInputElement>(fields).forEach((field, index) => {
    if (from[index]) field.value = from[index].value;
  });
  copy.removeAttribute("data-state");
  copy.removeAttribute("id");
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("inert", "");
  copy.classList.add("ghost");
  if (pinned)
    Object.assign(copy.style, {
      position: "fixed",
      inset: "auto",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      margin: "0",
      translate: "none",
    } satisfies CSSProperties);
  // Development double-invokes effects without removing the element; only
  // leave a copy behind when the original has really gone.
  queueMicrotask(() => {
    if (node.isConnected) return;
    document.body.appendChild(copy);
    const remove = () => copy.remove();
    copy.addEventListener("animationend", (event) => event.target === copy && remove());
    window.setTimeout(remove, 400);
  });
}
export function useGhostExit<T extends HTMLElement>(pinned = true) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => () => ghostExit(ref.current, pinned), [pinned]);
  return ref;
}

/** Where the active child sits inside its container, for an indicator that slides between options. */
export function useSlider<T extends HTMLElement>(active: string | number | null | undefined) {
  const ref = useRef<T>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const measure = () => {
      const item = root.querySelector<HTMLElement>('[data-active="true"]');
      setBox((previous) => {
        if (!item) return null;
        const next = { left: item.offsetLeft, top: item.offsetTop, width: item.offsetWidth, height: item.offsetHeight };
        return previous &&
          previous.left === next.left &&
          previous.top === next.top &&
          previous.width === next.width &&
          previous.height === next.height
          ? previous
          : next;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    for (const child of Array.from(root.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [active]);
  return { ref, box };
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";
const variants: Record<Variant, string> = {
  primary:
    "bg-accent text-on-accent border border-transparent shadow-xs hover:bg-accent-hover hover:shadow-raise active:shadow-none",
  secondary: "bg-surface text-ink border border-line-strong shadow-xs hover:bg-subtle hover:border-ink-3/50 active:shadow-none",
  ghost: "text-ink-2 hover:bg-hover hover:text-ink active:bg-selected border border-transparent",
  danger: "bg-danger text-white border border-transparent shadow-xs hover:brightness-110 active:shadow-none",
};
const sizes: Record<Size, string> = {
  sm: "h-7 px-2 text-sm gap-1.5",
  md: "h-9 px-3 text-base gap-2",
};

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: Variant;
    size?: Size;
    busy?: boolean;
  }
>(function Button(
  { variant = "secondary", size = "md", busy, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      className={cn(
        "transition-ui press inline-flex shrink-0 items-center justify-center rounded-sm font-medium whitespace-nowrap select-none disabled:opacity-50 disabled:shadow-none [&_svg]:shrink-0",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {busy && (
        <span className="animate-pop inline-flex">
          <LoaderCircle size={14} className="animate-spin-slow" />
        </span>
      )}
      {children}
    </button>
  );
});

export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    label: string;
    size?: Size;
    active?: boolean;
    tip?: boolean;
  }
>(function IconButton(
  { label, size = "sm", active, tip = true, className, children, type = "button", ...rest },
  ref,
) {
  const button = (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      className={cn(
        "transition-ui press-sm inline-flex shrink-0 items-center justify-center rounded-sm text-ink-2 select-none hover:bg-hover hover:text-ink active:bg-selected disabled:opacity-40",
        size === "sm" ? "size-7" : "size-9",
        active && "bg-selected text-ink",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
  return tip ? <Tooltip label={label}>{button}</Tooltip> : button;
});

export function Tooltip({
  label,
  children,
  side = "bottom",
}: {
  label: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
}) {
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          style={{ transformOrigin: "var(--radix-tooltip-content-transform-origin)" }}
          className="pop z-[80] rounded-sm bg-ink px-2 py-1 text-xs font-medium text-canvas shadow-pop select-none"
        >
          {label}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}
export const TooltipProvider = RTooltip.Provider;

const field =
  "w-full rounded-sm border border-line-strong bg-surface px-2.5 text-base text-ink shadow-xs placeholder:text-ink-3 transition-[border-color,box-shadow,background-color] duration-150 hover:border-ink-3/70 focus:border-accent focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_16%,transparent)] focus:outline-none disabled:opacity-60 disabled:shadow-none";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return <input ref={ref} className={cn(field, "h-9", className)} {...rest} />;
  },
);
export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(field, "py-2 leading-5", className)} {...rest} />;
});
export function Select({
  className,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={cn("relative inline-flex", className)}>
      <select className={cn(field, "h-9 appearance-none pr-8")} {...rest}>
        {children}
      </select>
      <ChevronDown
        size={14}
        className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-ink-3 transition-transform duration-150 [select:focus+&]:translate-y-[-40%]"
      />
    </span>
  );
}
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="text-xs text-ink-3">{hint}</span>}
    </label>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = "max-w-md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  const scrim = useGhostExit<HTMLDivElement>(false);
  const sheet = useGhostExit<HTMLDivElement>();
  return (
    <RDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay ref={scrim} className="scrim fixed inset-0 z-[60] bg-overlay" />
        <RDialog.Content
          ref={sheet}
          aria-describedby={undefined}
          className={cn(
            "sheet fixed top-1/2 left-1/2 z-[61] flex max-h-[88dvh] w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-md border border-line bg-surface shadow-pop",
            width,
          )}
        >
          <header className="flex items-start gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0 flex-1">
              <RDialog.Title className="text-md font-semibold tracking-[-0.012em]">{title}</RDialog.Title>
              {description && <p className="mt-0.5 text-sm text-ink-2">{description}</p>}
            </div>
            <RDialog.Close asChild>
              <IconButton label="Close" tip={false}>
                <X size={16} />
              </IconButton>
            </RDialog.Close>
          </header>
          {children && <div className="scroll-area flex-1 px-4 py-4">{children}</div>}
          {footer && (
            <footer className="flex justify-end gap-2 border-t border-line px-4 py-3">
              {footer}
            </footer>
          )}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Confirm({
  open,
  onClose,
  onConfirm,
  title,
  children,
  action,
  danger = true,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  children?: ReactNode;
  action: string;
  danger?: boolean;
  busy?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={danger ? "danger" : "primary"} busy={busy} onClick={onConfirm}>
            {action}
          </Button>
        </>
      }
    >
      {children && <div className="text-base text-ink-2">{children}</div>}
    </Dialog>
  );
}

export function Menu({
  trigger,
  children,
  align = "end",
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end" | "center";
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={4}
          collisionPadding={8}
          style={{ transformOrigin: "var(--radix-dropdown-menu-content-transform-origin)" }}
          className="pop z-[70] min-w-44 rounded-md border border-line bg-surface p-1 shadow-pop"
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
export function MenuItem({
  icon,
  children,
  onSelect,
  danger,
  checked,
  disabled,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        "group/item flex h-8 cursor-pointer items-center gap-2 rounded-sm px-2 text-base outline-none select-none active:bg-selected data-[disabled]:cursor-default data-[disabled]:opacity-40 data-[highlighted]:bg-hover",
        danger ? "text-danger data-[highlighted]:bg-danger-soft" : "text-ink",
      )}
    >
      {icon && (
        <span
          className={cn(
            "flex w-4 justify-center transition-colors duration-100",
            danger ? "text-danger" : "text-ink-3 group-data-[highlighted]/item:text-ink",
          )}
        >
          {icon}
        </span>
      )}
      <span className="flex-1 truncate">{children}</span>
      {checked && <Check size={14} className="animate-pop text-accent" />}
    </DropdownMenu.Item>
  );
}
export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu.Label className="px-2 pt-1.5 pb-1 text-xs font-medium text-ink-3">
      {children}
    </DropdownMenu.Label>
  );
}
export const MenuSeparator = () => (
  <DropdownMenu.Separator className="my-1 h-px bg-line" />
);

export function Popover({
  trigger,
  children,
  align = "end",
  className,
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end" | "center";
  className?: string;
}) {
  return (
    <RPopover.Root>
      <RPopover.Trigger asChild>{trigger}</RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content
          align={align}
          sideOffset={6}
          collisionPadding={8}
          style={{ transformOrigin: "var(--radix-popover-content-transform-origin)" }}
          className={cn("pop z-[70] rounded-md border border-line bg-surface shadow-pop", className)}
        >
          {children}
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}

type Tone = "neutral" | "accent" | "amber" | "danger" | "success";
const tones: Record<Tone, string> = {
  neutral: "bg-subtle text-ink-2",
  accent: "bg-accent-soft text-accent",
  amber: "bg-amber-soft text-amber",
  danger: "bg-danger-soft text-danger",
  success: "bg-success-soft text-success",
};
export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Chip({
  active,
  children,
  onClick,
}: {
  active?: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "transition-ui press inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-sm whitespace-nowrap select-none",
        active
          ? "border-accent bg-accent-soft text-accent"
          : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: ReactNode; title?: string }[];
  label: string;
}) {
  const { ref, box } = useSlider<HTMLDivElement>(value);
  return (
    <div ref={ref} role="radiogroup" aria-label={label} className="relative inline-flex rounded-sm bg-subtle p-0.5">
      {box && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 rounded-[5px] bg-surface shadow-[0_0_0_1px_var(--line),var(--xs-shadow)] transition-[transform,width] duration-200 ease-out"
          style={{ width: box.width, height: box.height, transform: `translate(${box.left}px, ${box.top}px)` }}
        />
      )}
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          data-active={value === option.value}
          title={option.title}
          onClick={() => onChange(option.value)}
          className={cn(
            "press relative inline-flex h-6 items-center gap-1.5 rounded-[5px] px-2 text-sm transition-[color,transform] duration-150 select-none",
            value === option.value ? "font-medium text-ink" : "text-ink-2 hover:text-ink",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * A row of tabs with an underline that slides to the active one. Items with
 * `href` are links; without it, `onSelect` is called.
 */
export function SlideTabs<T extends string>({
  items,
  active,
  onSelect,
  label,
  className,
}: {
  items: { key: T; label: ReactNode; href?: string; badge?: ReactNode }[];
  active: T;
  onSelect?: (key: T) => void;
  label: string;
  className?: string;
}) {
  const { ref, box } = useSlider<HTMLDivElement>(active);
  const tab = (current: boolean) =>
    cn(
      "relative flex h-9 shrink-0 items-center gap-1.5 rounded-sm px-2.5 text-base whitespace-nowrap transition-colors duration-150 select-none",
      current ? "font-medium text-ink" : "text-ink-2 hover:text-ink",
    );
  return (
    <nav
      aria-label={label}
      className={cn("relative overflow-x-auto overflow-y-hidden border-b border-line [scrollbar-width:none]", className)}
    >
      <div ref={ref} className="relative flex gap-1">
        {items.map((item) =>
          item.href ? (
            <Link
              key={item.key}
              href={item.href}
              aria-current={active === item.key ? "page" : undefined}
              data-active={active === item.key}
              className={tab(active === item.key)}
            >
              {item.label}
              {item.badge}
            </Link>
          ) : (
            <button
              key={item.key}
              type="button"
              aria-pressed={active === item.key}
              data-active={active === item.key}
              onClick={() => onSelect?.(item.key)}
              className={tab(active === item.key)}
            >
              {item.label}
              {item.badge}
            </button>
          ),
        )}
        {box && (
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-0 left-0 h-0.5 rounded-full bg-accent transition-[transform,width] duration-300 ease-out"
            style={{ width: box.width, transform: `translateX(${box.left}px)` }}
          />
        )}
      </div>
    </nav>
  );
}

/** An on/off control with a thumb that slides. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "group relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50",
        checked ? "bg-accent" : "bg-line-strong",
      )}
    >
      <span
        className={cn(
          "absolute left-0.5 size-4 rounded-full bg-surface shadow-xs transition-[transform,width] duration-200 ease-spring group-active:w-5",
          checked && "translate-x-4 group-active:translate-x-3",
        )}
      />
    </button>
  );
}

/** A checkbox whose tick draws itself. */
export function Tick({
  checked,
  onChange,
  label,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "press-sm flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-[background-color,border-color,transform,box-shadow] duration-150",
        checked
          ? "border-accent bg-accent text-on-accent"
          : "border-line-strong bg-surface shadow-xs hover:border-accent hover:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_12%,transparent)]",
        className,
      )}
    >
      {checked && (
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
          <path
            d="M2.5 6.4 5 8.8l4.6-5.4"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="11"
            strokeDashoffset="11"
            className="animate-draw"
          />
        </svg>
      )}
    </button>
  );
}

export function Meter({
  value,
  tone = "accent",
  className,
}: {
  value: number;
  tone?: "accent" | "amber" | "danger";
  className?: string;
}) {
  const color = { accent: "bg-accent", amber: "bg-amber", danger: "bg-danger" }[tone];
  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn("h-1.5 overflow-hidden rounded-full bg-subtle", className)}
    >
      <div
        className={cn("animate-grow h-full rounded-full transition-[width] duration-500 ease-out", color)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function Empty({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "animate-in flex flex-col items-center rounded-md border border-dashed border-line-strong px-6 py-10 text-center",
        className,
      )}
    >
      {icon && (
        <div className="animate-pop mb-3 flex size-10 items-center justify-center rounded-full bg-subtle text-ink-2 [animation-delay:80ms]">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-sm text-ink-2">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Notice({
  tone = "danger",
  children,
}: {
  tone?: "danger" | "amber" | "accent";
  children: ReactNode;
}) {
  if (!children) return null;
  return (
    <p
      role={tone === "danger" ? "alert" : "status"}
      className={cn("animate-in rounded-sm px-3 py-2 text-sm", tones[tone])}
    >
      {children}
    </p>
  );
}

export const Kbd = ({ children }: { children: ReactNode }) => (
  <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-line border-b-line-strong bg-surface px-1 font-sans text-[11px] font-medium text-ink-3">
    {children}
  </kbd>
);

export const Spinner = ({ size = 16 }: { size?: number }) => (
  <LoaderCircle size={size} className="animate-spin-slow text-ink-3" />
);

export function Card({
  children,
  className,
  interactive,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  /** Rises a little under the pointer: for cards that open something. */
  interactive?: boolean;
} & HTMLAttributes<HTMLElement>) {
  return (
    <section className={cn("rounded-md border border-line bg-surface", interactive && "lift cursor-pointer", className)} {...rest}>
      {children}
    </section>
  );
}

/** Placeholder bars while something loads. */
export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={cn("skeleton block", className)} style={style} />;
}
export function SkeletonRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={cn("flex flex-col", className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex h-11 items-center gap-3 border-b border-line px-3 last:border-b-0">
          <Skeleton className="size-6 rounded-sm" />
          <Skeleton className="h-3" style={{ width: `${46 - ((index * 9) % 22)}%` }} />
          <Skeleton className="ml-auto h-3 w-12" />
        </div>
      ))}
    </div>
  );
}

/** Content that opens and closes with its height. Stays in the page while closed, so keep it light. */
export function Collapse({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={cn("collapse-y", className)} data-open={open} inert={!open}>
      <div>{children}</div>
    </div>
  );
}

/** A number that counts to its value when it first appears or changes. */
export function CountUp({ value, className, format }: { value: number; className?: string; format?: (value: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (reducedMotion() || !Number.isFinite(value)) {
      setShown(value);
      return;
    }
    const start = from.current,
      began = performance.now(),
      length = Math.min(700, 250 + Math.abs(value - start) * 12);
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / length),
        eased = 1 - Math.pow(1 - t, 4);
      setShown(start + (value - start) * eased);
      if (t < 1) frame = requestAnimationFrame(step);
      else from.current = value;
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      from.current = value;
    };
  }, [value]);
  const rounded = Number.isInteger(value) ? Math.round(shown) : shown;
  return <span className={cn("tabular-nums", className)}>{format ? format(rounded) : rounded}</span>;
}

/** A ring that fills to `value` (0 to 100), with anything in the middle. */
export function Ring({
  value,
  size = 56,
  stroke = 5,
  tone = "accent",
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  tone?: "accent" | "amber" | "danger" | "success";
  children?: ReactNode;
}) {
  const radius = (size - stroke) / 2,
    length = 2 * Math.PI * radius,
    part = Math.max(0, Math.min(100, value)) / 100;
  const [drawn, setDrawn] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(part));
    return () => cancelAnimationFrame(frame);
  }, [part]);
  const color = { accent: "var(--accent)", amber: "var(--amber)", danger: "var(--danger)", success: "var(--success)" }[tone];
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--subtle)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - drawn)}
          style={{ transition: "stroke-dashoffset 800ms var(--ease)" }}
        />
      </svg>
      {children !== undefined && <span className="absolute inset-0 flex items-center justify-center">{children}</span>}
    </span>
  );
}

/** Copies text and says so in place for a moment. */
export function CopyButton({
  text,
  children = "Copy",
  size = "sm",
  variant = "secondary",
  onCopied,
  onError,
  iconOnly,
}: {
  text: string | (() => string);
  /** Icon alone, with the label as its tooltip. */
  iconOnly?: boolean;
  children?: ReactNode;
  size?: Size;
  variant?: Variant;
  onCopied?: () => void;
  onError?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(typeof text === "function" ? text() : text);
      setCopied(true);
      onCopied?.();
    } catch {
      setCopied(false);
      onError?.();
    }
  };
  if (iconOnly)
    return (
      <IconButton label={copied ? "Copied" : typeof children === "string" ? children : "Copy"} size={size} onClick={copy}>
        <span key={String(copied)} className="animate-pop inline-flex">
          {copied ? <Check size={13} className="text-success" /> : <Copy size={13} />}
        </span>
      </IconButton>
    );
  return (
    <Button size={size} variant={variant} onClick={copy}>
      <span key={String(copied)} className="animate-pop inline-flex items-center gap-1.5">
        {copied ? <Check size={13} className="text-success" /> : <Copy size={13} />}
        {copied ? "Copied" : children}
      </span>
    </Button>
  );
}

export function SectionTitle({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-2 flex h-7 items-center justify-between gap-2">
      <h2 className="text-sm font-semibold tracking-[-0.003em] text-ink-2">{children}</h2>
      {action}
    </div>
  );
}

import type {
  ComponentPropsWithRef,
  HTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from "react";
import { cn } from "@/lib/utils";

export function Card({
  className,
  interactive = false,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { interactive?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-[#313131] bg-[#1F1F1F] p-4",
        interactive &&
          "transition-[transform,border-color,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:border-[#404040] hover:bg-[#232323]",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function SurfaceTile({
  className,
  interactive = false,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { interactive?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[#313131] bg-[#272727] p-3",
        interactive &&
          "transition-[transform,border-color,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#404040] hover:bg-[#2C2C2C]",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "accent" | "danger" | "ghost";
type ButtonSize = "sm" | "md" | "xsm";

export interface ButtonProps extends ComponentPropsWithRef<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-white text-[#181818] hover:bg-neutral-200 border border-white",
  secondary:
    "bg-[#272727] text-white hover:bg-[#313131] border border-[#313131] hover:border-[#404040]",
  accent:
    "bg-blue-600 text-white hover:bg-blue-500 border border-blue-500",
  danger:
    "bg-red-950/60 text-red-200 hover:bg-red-900/70 border border-red-800/80",
  ghost:
    "bg-transparent text-neutral-300 hover:bg-[#272727] hover:text-white border border-transparent",
};

const BUTTON_SIZE_CLASSES: Record<ButtonSize, string> = {
  xsm: "button-xsm px-2 py-1 rounded-md",
  sm: "button-sm px-3 py-1.5 rounded-lg",
  md: "button-md px-3.5 py-2 rounded-lg",
};

export function buttonClasses({
  variant = "primary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}) {
  return cn(
    "inline-flex items-center justify-center gap-2 transition-[transform,colors,background-color,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#181818] disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
    BUTTON_VARIANT_CLASSES[variant],
    BUTTON_SIZE_CLASSES[size],
    className
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses({ variant, size, className })}
      {...props}
    />
  );
}

type BadgeTone = "neutral" | "blue" | "green" | "amber" | "red";

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  const tones: Record<BadgeTone, string> = {
    neutral: "bg-[#272727] text-neutral-300 border-[#313131]",
    blue: "bg-blue-950/70 text-blue-300 border-blue-800/70",
    green: "bg-emerald-950/70 text-emerald-300 border-emerald-800/70",
    amber: "bg-amber-950/70 text-amber-300 border-amber-800/70",
    red: "bg-red-950/70 text-red-300 border-red-800/70",
  };

  return (
    <span
      className={cn(
        "caption-4 inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 tabular-nums",
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Input({
  className,
  ...props
}: ComponentPropsWithRef<"input">) {
  return (
    <input
      className={cn(
        "body-6 w-full rounded-lg border border-[#313131] bg-[#181818] px-3 py-2 text-white placeholder:text-neutral-500 transition-[border-color,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#404040] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-[invalid=true]:border-red-500/80 aria-[invalid=true]:focus-visible:ring-red-500 disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: ComponentPropsWithRef<"textarea">) {
  return (
    <textarea
      className={cn(
        "body-6 w-full rounded-lg border border-[#313131] bg-[#181818] px-3 py-2 text-white placeholder:text-neutral-500 transition-[border-color,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#404040] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-[invalid=true]:border-red-500/80 aria-[invalid=true]:focus-visible:ring-red-500 disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "body-6 w-full rounded-lg border border-[#313131] bg-[#181818] px-3 py-2 text-white transition-[border-color,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#404040] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-[invalid=true]:border-red-500/80 aria-[invalid=true]:focus-visible:ring-red-500 disabled:opacity-50",
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="caption-5 mt-1 text-red-400">
      {message}
    </p>
  );
}

export function InlineAlert({
  tone = "error",
  title,
  message,
  action,
  className,
}: {
  tone?: "error" | "info" | "success" | "warning";
  title?: string;
  message: string;
  action?: ReactNode;
  className?: string;
}) {
  const styles = {
    error: "border-red-800/80 bg-red-950/40 text-red-200",
    info: "border-blue-800/80 bg-blue-950/40 text-blue-200",
    success: "border-emerald-800/80 bg-emerald-950/40 text-emerald-200",
    warning: "border-amber-800/80 bg-amber-950/40 text-amber-200",
  }[tone];

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "animate-aspread-scale flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3",
        styles,
        className
      )}
    >
      <div>
        {title ? <p className="body-4 mb-0.5">{title}</p> : null}
        <p className="body-6">{message}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function SkeletonBlock({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-aspread-shimmer rounded-lg bg-[#272727]",
        className
      )}
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Card className="animate-aspread-enter flex flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#313131] bg-[#272727] text-blue-400">
        {icon}
      </div>
      <div className="max-w-md space-y-1">
        <p className="title-3 text-white">{title}</p>
        <p className="body-6 text-neutral-400">{description}</p>
      </div>
      {action ? <div className="pt-2">{action}</div> : null}
    </Card>
  );
}

export function ProgressBar({
  value,
  max = 100,
  tone = "blue",
  label,
  className,
}: {
  value: number;
  max?: number;
  tone?: "blue" | "green" | "amber" | "red";
  label?: string;
  className?: string;
}) {
  const safeMax = max <= 0 ? 1 : max;
  const pct = Math.max(0, Math.min(100, Math.round((value / safeMax) * 100)));
  const fillColor = {
    blue: "bg-blue-500",
    green: "bg-emerald-500",
    amber: "bg-amber-500",
    red: "bg-red-500",
  }[tone];

  return (
    <div className={cn("w-full space-y-1", className)}>
      {label ? (
        <div className="flex items-center justify-between gap-2">
          <span className="caption-5 text-neutral-400">{label}</span>
          <span className="caption-4 font-mono tabular-nums text-neutral-300">
            {pct}%
          </span>
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1.5 w-full overflow-hidden rounded-full bg-[#272727]"
      >
        <div
          className={cn(
            "h-full origin-left rounded-full transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
            fillColor
          )}
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
    </div>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 cursor-pointer",
        checked
          ? "border-blue-500 bg-blue-600"
          : "border-[#404040] bg-[#181818]"
      )}
    >
      <span
        className={cn(
          "h-3.5 w-3.5 rounded-full bg-white transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          checked ? "translate-x-4" : "translate-x-0"
        )}
      />
    </button>
  );
}

export function SegmentedTabs<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (next: T) => void;
  items: readonly { value: T; label: string; count?: number; icon?: ReactNode }[];
}) {
  return (
    <div
      role="tablist"
      className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#313131] bg-[#181818] p-1"
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              "caption-4 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-[colors,background-color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer",
              active
                ? "bg-[#272727] text-white"
                : "text-neutral-400 hover:text-white"
            )}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.count !== undefined ? (
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums",
                  active
                    ? "bg-[#313131] text-white"
                    : "bg-[#1F1F1F] text-neutral-400"
                )}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function PaginationControls({
  page,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#313131] bg-[#1F1F1F] px-4 py-2.5">
      <p className="caption-4 text-neutral-400 tabular-nums">
        Page <span className="font-mono text-white">{page}</span> of{" "}
        <span className="font-mono text-white">{totalPages}</span> ({totalItems}{" "}
        total)
      </p>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

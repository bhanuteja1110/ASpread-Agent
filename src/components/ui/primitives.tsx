import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export function Card({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-[#313131] bg-[#1F1F1F] p-4",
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
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[#313131] bg-[#272727] p-3",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "accent" | "danger" | "ghost";
type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  const variantClasses: Record<ButtonVariant, string> = {
    primary:
      "bg-white text-[#181818] hover:bg-neutral-200 border border-white",
    secondary:
      "bg-[#272727] text-white hover:bg-[#313131] border border-[#313131]",
    accent:
      "bg-blue-600 text-white hover:bg-blue-500 border border-blue-500",
    danger:
      "bg-red-950/60 text-red-200 hover:bg-red-900/70 border border-red-800/80",
    ghost:
      "bg-transparent text-neutral-300 hover:bg-[#272727] hover:text-white border border-transparent",
  };

  const sizeClasses: Record<ButtonSize, string> = {
    sm: "button-sm px-3 py-1.5 rounded-lg",
    md: "button-md px-3 py-2 rounded-lg",
  };

  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
        variantClasses[variant],
        sizeClasses[size],
        className
      )}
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
        "caption-4 inline-flex items-center gap-1 rounded-md border px-2 py-0.5",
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
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "body-6 w-full rounded-lg border border-[#313131] bg-[#181818] px-3 py-2 text-white placeholder:text-neutral-500 transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "body-6 w-full rounded-lg border border-[#313131] bg-[#181818] px-3 py-2 text-white placeholder:text-neutral-500 transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50",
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
        "body-6 w-full rounded-lg border border-[#313131] bg-[#181818] px-3 py-2 text-white transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50",
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function InlineAlert({
  tone = "error",
  title,
  message,
  className,
}: {
  tone?: "error" | "info" | "success" | "warning";
  title?: string;
  message: string;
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
      className={cn("rounded-xl border p-3", styles, className)}
    >
      {title ? <p className="body-4 mb-1">{title}</p> : null}
      <p className="body-6">{message}</p>
    </div>
  );
}

export function SkeletonBlock({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-lg bg-[#272727]", className)}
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
    <Card className="flex flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#313131] bg-[#272727] text-blue-400">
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
      <p className="caption-4 text-neutral-400">
        Showing page <span className="font-mono text-white">{page}</span> of{" "}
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

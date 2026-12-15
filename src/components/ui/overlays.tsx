"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { CheckCircle, Info, WarningCircle, X } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

function subscribeEmpty() {
  return () => {};
}

function useIsClient(): boolean {
  return useSyncExternalStore(
    subscribeEmpty,
    () => true,
    () => false
  );
}

export interface ToastItem {
  id: string;
  tone: "success" | "error" | "info";
  title: string;
  description?: string;
}

interface ToastContextValue {
  notify: (toast: Omit<ToastItem, "id">) => void;
}

const ToastContext = createContext<ToastContextValue>({
  notify: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const isClient = useIsClient();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counterRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (toast: Omit<ToastItem, "id">) => {
      counterRef.current += 1;
      const id = `toast-${counterRef.current}-${Date.now()}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      setTimeout(() => {
        dismiss(id);
      }, 4200);
    },
    [dismiss]
  );

  const toastViewport = (
    <div
      aria-live="polite"
      aria-label="Workspace notifications"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          role="status"
          className={cn(
            "pointer-events-auto animate-aspread-scale flex items-start gap-2.5 rounded-xl border p-3 shadow-lg backdrop-blur-md",
            item.tone === "success"
              ? "border-emerald-800/80 bg-[#1F1F1F]/95 text-emerald-200"
              : item.tone === "error"
                ? "border-red-800/80 bg-[#1F1F1F]/95 text-red-200"
                : "border-blue-800/80 bg-[#1F1F1F]/95 text-blue-200"
          )}
        >
          <div className="mt-0.5 shrink-0">
            {item.tone === "success" ? (
              <CheckCircle size={16} weight="fill" />
            ) : item.tone === "error" ? (
              <WarningCircle size={16} weight="fill" />
            ) : (
              <Info size={16} weight="fill" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="body-5 text-white">{item.title}</p>
            {item.description ? (
              <p className="caption-5 mt-0.5 text-neutral-300">
                {item.description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => dismiss(item.id)}
            className="rounded p-0.5 text-neutral-400 hover:text-white cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      {isClient && toasts.length > 0
        ? createPortal(toastViewport, document.body)
        : null}
    </ToastContext.Provider>
  );
}

export function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  maxWidthClass?: string;
}) {
  const isClient = useIsClient();

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open || !isClient) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          "animate-aspread-drawer flex h-[100dvh] w-full flex-col border-l border-[#313131] bg-[#181818] shadow-2xl",
          maxWidthClass
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#313131] bg-[#1F1F1F] px-5 py-4">
          <div className="min-w-0 space-y-0.5">
            <h2 className="title-2 truncate text-white">{title}</h2>
            {subtitle ? (
              <p className="caption-4 truncate text-neutral-400">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Close panel"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#313131] bg-[#272727] text-neutral-300 transition-colors duration-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>,
    document.body
  );
}

export function ModalDialog({
  open,
  onClose,
  title,
  children,
  maxWidthClass = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  maxWidthClass?: string;
}) {
  const isClient = useIsClient();

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open || !isClient) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 px-4 pt-16 pb-8 backdrop-blur-xs sm:pt-24"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          "animate-aspread-scale w-full overflow-hidden rounded-2xl border border-[#313131] bg-[#1F1F1F] shadow-2xl",
          maxWidthClass
        )}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

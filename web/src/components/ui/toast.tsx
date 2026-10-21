"use client";

import { createContext, use, useCallback, useState, type ReactNode } from "react";

interface Toast {
  id: number;
  title: string;
  body?: string;
  href?: string;
}
const ToastContext = createContext<(toast: Omit<Toast, "id">) => void>(() => {});

export function Toaster({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((toast: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((all) => [...all.slice(-3), { ...toast, id }]);
    setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), 8_000);
  }, []);
  return (
    <ToastContext value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 sm:items-end" aria-live="polite">
        {toasts.map((toast) => {
          const content = (
            <>
              <p className="font-semibold">{toast.title}</p>
              {toast.body && <p className="text-sm text-slate-600">{toast.body}</p>}
            </>
          );
          return (
            <div key={toast.id} className="pointer-events-auto w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
              {toast.href ? <a href={toast.href}>{content}</a> : content}
            </div>
          );
        })}
      </div>
    </ToastContext>
  );
}

export function useToast() {
  return use(ToastContext);
}

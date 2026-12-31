'use client';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

type Toast = { id: number; text: string; tone: 'good' | 'bad'; action?: { label: string; run: () => void } };
type Show = (text: string, tone?: Toast['tone'], action?: Toast['action']) => void;
const Context = createContext<Show>(() => {});
export const useToast = () => useContext(Context);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const next = useRef(0);
  const close = (id: number) => setItems((all) => all.filter((t) => t.id !== id));
  const show = useCallback<Show>((text, tone = 'good', action) => {
    const id = ++next.current;
    setItems((all) => [...all.slice(-2), { id, text, tone, action }]);
    setTimeout(() => close(id), action ? 8000 : 5000);
  }, []);
  return (
    <Context.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-20 z-60 flex flex-col items-center gap-2 lg:bottom-6">
        {items.map((t) => (
          <div key={t.id} role={t.tone === 'bad' ? 'alert' : 'status'} className="enter card pointer-events-auto flex min-h-12 max-w-md items-center gap-4 px-4 py-2 shadow-float">
            <span className={t.tone === 'bad' ? 'text-bad' : ''}>{t.text}</span>
            {t.action && <button className="min-h-8 font-medium text-accent-text" onClick={() => { t.action!.run(); close(t.id); }}>{t.action.label}</button>}
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}

'use client';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Dialog as RadixDialog, Switch as RadixSwitch } from 'radix-ui';
import { useId, type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from 'react';
import type { ApiError } from '@/lib/api';
import { useErrorText } from '@/lib/api';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const VARIANTS = {
  primary: 'bg-accent text-on-accent hover:opacity-90', secondary: 'border border-line-strong bg-card hover:bg-raised', quiet: 'text-soft hover:bg-raised hover:text-text', danger: 'border border-line-strong bg-card text-bad hover:bg-raised',
};
export const buttonClass = (variant: keyof typeof VARIANTS = 'secondary', extra = '') =>
  cx('inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-center font-medium transition-[background-color,color,opacity,transform] duration-150 active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100', VARIANTS[variant], extra);
export function Button({ variant = 'secondary', className, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS }) {
  return <button type={type} className={buttonClass(variant, className)} {...props} />;
}
export function IconButton({ label, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} className={cx('inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-raised hover:text-text disabled:opacity-40', className)} {...props} />;
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: (id: string, hintId?: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={cx('min-w-0', className)}>
      <label htmlFor={id} className="mb-1 block text-sm text-soft">{label}</label>
      {children(id, hint ? `${id}-hint` : undefined)}
      {hint && <p id={`${id}-hint`} className="mt-1 text-sm text-muted">{hint}</p>}
    </div>
  );
}
type Labelled = { label: string; hint?: ReactNode; wrap?: string };
export const TextField = ({ label, hint, wrap, ...p }: Labelled & ComponentProps<'input'>) => (
  <Field label={label} hint={hint} className={wrap}>{(id, h) => <input id={id} aria-describedby={h} {...p} className={cx('field', p.className)} />}</Field>);
export const TextArea = ({ label, hint, wrap, ...p }: Labelled & ComponentProps<'textarea'>) => (
  <Field label={label} hint={hint} className={wrap}>{(id, h) => <textarea id={id} rows={3} aria-describedby={h} {...p} className={cx('field resize-y', p.className)} />}</Field>);
export const Select = ({ label, hint, wrap, options, ...p }: Labelled & { options: readonly (readonly [string, string])[] } & ComponentProps<'select'>) => (
  <Field label={label} hint={hint} className={wrap}>{(id, h) => (
    <select id={id} aria-describedby={h} {...p} className={cx('field', p.className)}>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>)}</Field>);

export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex min-h-10 items-center justify-between gap-4">
      <label htmlFor={id} className="min-w-0"><span className="block">{label}</span>{hint && <span className="block text-sm text-muted">{hint}</span>}</label>
      <RadixSwitch.Root id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="h-6 w-10 shrink-0 rounded-full border border-line-strong bg-raised p-[3px] transition-colors duration-150 disabled:opacity-50 data-[state=checked]:border-accent data-[state=checked]:bg-accent">
        <RadixSwitch.Thumb className="block size-4 rounded-full bg-muted transition-transform duration-150 data-[state=checked]:translate-x-4 data-[state=checked]:bg-on-accent" />
      </RadixSwitch.Root>
    </div>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset className="flex w-fit max-w-full flex-wrap gap-1 rounded-lg border bg-deep p-1">
      <legend className="sr-only">{label}</legend>
      {options.map(([v, text]) => (
        <label key={v} className={cx('flex min-h-8 cursor-pointer items-center rounded-sm px-3 text-sm transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-accent', v === value ? 'bg-card text-text ring-1 ring-line' : 'text-soft hover:text-text')}>
          <input type="radio" name={name} className="sr-only" checked={v === value} onChange={() => onChange(v)} />{text}
        </label>
      ))}
    </fieldset>
  );
}

export function Dialog({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const t = useTranslations('common');
  return (
    <RadixDialog.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-[rgb(0_0_0/0.5)]" />
        <RadixDialog.Content aria-describedby={undefined} className="pop fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-2xl border bg-card shadow-float sm:inset-x-auto sm:top-[8vh] sm:bottom-auto sm:left-[calc(50%-280px)] sm:max-h-[84vh] sm:w-[560px] sm:rounded-2xl">
          <div className="flex items-center justify-between gap-4 border-b py-3 pr-3 pl-6">
            <RadixDialog.Title className="text-lg font-medium">{title}</RadixDialog.Title>
            <RadixDialog.Close asChild><IconButton label={t('close')}><X size={18} strokeWidth={1.5} /></IconButton></RadixDialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto px-6 py-5">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t px-6 py-3">{footer}</div>}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export function Confirm({ open, onClose, title, text, action, onConfirm, pending }: { open: boolean; onClose: () => void; title: string; text: string; action: string; onConfirm: () => void; pending?: boolean }) {
  const t = useTranslations('common');
  return <Dialog open={open} onClose={onClose} title={title} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button variant="danger" onClick={onConfirm} disabled={pending}>{action}</Button></>}><p className="text-soft">{text}</p></Dialog>;
}

export const PageHeader = ({ title, meta, children }: { title: ReactNode; meta?: ReactNode; children?: ReactNode }) => (
  <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
    <div className="min-w-0"><h1 className="text-[28px] leading-8 font-medium text-balance">{title}</h1>{meta && <div className="mt-1 text-soft">{meta}</div>}</div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </header>);
export const Section = ({ title, aside, children, className }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={className}><div className="mb-2 flex min-h-8 items-center justify-between gap-4"><h2 className="text-lg font-medium">{title}</h2>{aside && <div className="text-sm text-muted">{aside}</div>}</div>{children}</section>);
export const Empty = ({ title, text, children }: { title: string; text?: string; children?: ReactNode }) => (
  <div className="rounded-xl border border-dashed border-line-strong px-6 py-8"><p className="font-medium">{title}</p>{text && <p className="mt-1 max-w-prose text-soft">{text}</p>}{children && <div className="mt-4 flex flex-wrap gap-2">{children}</div>}</div>);

export function Loading({ error, retry }: { error?: ApiError | null; retry?: () => void }) {
  const t = useTranslations('common');
  const text = useErrorText();
  if (error) return <Empty title={text(error)}>{retry && <Button onClick={retry}>{t('retry')}</Button>}</Empty>;
  return <p role="status" className="py-8 text-muted">{t('loading')}</p>;
}

/** План пунктиром, факт сплошной линией: одна и та же деталь во всём приложении. */
export function Track({ value, label, className }: { value: number; label: string; className?: string }) {
  return (
    <div role="img" aria-label={label} className={cx('relative h-2', className)}>
      <div className="absolute inset-x-0 top-[3px] border-t-2 border-dashed border-line-strong" />
      <div className="absolute top-[2px] left-0 h-1 rounded-full bg-accent ring-2 ring-card" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

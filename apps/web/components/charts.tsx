'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { percent, useDates } from '@/lib/format';
import type { Analytics, CourseDay } from '@/lib/types';

/** Рисуем в реальных пикселях, чтобы подписи не сжимались вместе с графиком. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setWidth(Math.round(e!.contentRect.width)));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, width] as const;
}

function useCursor(count: number, x: (i: number) => number) {
  const [active, setActive] = useState<number | null>(null);
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < count; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setActive(best);
  };
  const key = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    setActive((a) => Math.min(count - 1, Math.max(0, (a ?? (step > 0 ? -1 : count)) + step)));
  };
  return { active, props: { tabIndex: 0, onPointerMove: move, onPointerDown: move, onPointerLeave: () => setActive(null), onBlur: () => setActive(null), onKeyDown: key } };
}

const Tip = ({ x, width, children }: { x: number; width: number; children: ReactNode }) => (
  <div aria-live="polite" className="card pointer-events-none absolute top-0 z-10 w-44 px-3 py-2 text-sm shadow-float" style={{ left: Math.min(Math.max(0, x + 12), Math.max(0, width - 176)), ...(x > width / 2 && { left: Math.max(0, x - 188) }) }}>{children}</div>);

export const Legend = ({ items }: { items: { label: string; dashed?: boolean; muted?: boolean }[] }) => (
  <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-soft">
    {items.map((i) => <span key={i.label} className="flex items-center gap-2"><span aria-hidden className={`w-5 border-t-2 ${i.dashed ? 'border-dashed border-muted' : i.muted ? 'border-muted' : 'border-accent'}`} />{i.label}</span>)}
  </div>);

/** Линия курса: накопленный план и накопленный факт. */
export function CourseChart({ days, today, height = 208 }: { days: CourseDay[]; today: string; height?: number }) {
  const t = useTranslations('course');
  const dates = useDates();
  const [ref, width] = useWidth();
  const sum = (i: number, k: 'planned' | 'done') => days.slice(0, i + 1).reduce((n, x) => n + x[k], 0);
  const points = days.map((day, i) => ({ ...day, plan: sum(i, 'planned'), fact: sum(i, 'done'), past: day.date <= today }));
  const p = points.at(-1)?.plan ?? 0, d = points.at(-1)?.fact ?? 0;
  const max = Math.max(1, p, d);
  const pad = { l: 12, r: 36, t: 16, b: 28 };
  const x = (i: number) => pad.l + ((width - pad.l - pad.r) * i) / Math.max(1, days.length - 1);
  const y = (v: number) => height - pad.b - ((height - pad.t - pad.b) * v) / max;
  const { active, props } = useCursor(points.length, x);
  const line = (list: typeof points, k: 'plan' | 'fact') => list.map((q, i) => `${i ? 'L' : 'M'}${x(i)} ${y(q[k])}`).join('');
  const done = points.filter((q) => q.past);
  const last = done.at(-1);
  const li = done.length - 1;
  const focus = active === null ? null : points[active]!;
  const every = Math.ceil(days.length / Math.max(1, Math.floor((width - 48) / 44)));
  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={t('aria', { done: last?.fact ?? 0, planned: last?.plan ?? 0, total: p })} {...props} className="touch-pan-y rounded-lg">
          <line x1={pad.l} x2={width - pad.r} y1={y(0)} y2={y(0)} stroke="var(--line)" />
          {points.map((q, i) => (i % every === 0) && <text key={q.date} x={x(i)} y={height - 8} textAnchor="middle" fontSize={12} fill={q.date === today ? 'var(--text)' : 'var(--muted)'}>{days.length > 7 ? Number(q.date.slice(8)) : dates.weekday(((new Date(q.date).getUTCDay() + 6) % 7) + 1)}</text>)}
          <path d={line(points, 'plan')} fill="none" stroke="var(--muted)" strokeWidth={2} strokeDasharray="5 5" strokeLinejoin="round" />
          {p > 0 && <text x={x(points.length - 1) + 8} y={y(p) + 4} fontSize={12} fill="var(--muted)" className="num">{p}</text>}
          {focus && <line x1={x(active!)} x2={x(active!)} y1={pad.t} y2={y(0)} stroke="var(--line-strong)" />}
          <path d={line(done, 'fact')} fill="none" stroke="var(--accent)" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
          {last && <circle cx={x(li)} cy={y(last.fact)} r={5} fill="var(--accent)" stroke="var(--card)" strokeWidth={2} />}
          {last && last.fact !== p && <text x={x(li) + 10} y={y(last.fact) + (last.fact < last.plan ? 16 : -8)} fontSize={13} fontWeight={500} fill="var(--text)" className="num">{last.fact}</text>}
        </svg>
      )}
      {focus && <Tip x={x(active!)} width={width}><p className="text-muted">{dates.short(focus.date)}</p><p>{t('planned')} <span className="num float-right">{focus.plan}</span></p>{focus.past && <p>{t('done')} <span className="num float-right">{focus.fact}</span></p>}</Tip>}
    </div>
  );
}

/** Доля выполненного по неделям. Неделя без данных оставляет разрыв, а не ноль. */
export function TrendChart({ trend }: { trend: Analytics['trend'] }) {
  const t = useTranslations('analytics');
  const dates = useDates();
  const [ref, width] = useWidth();
  const height = 288;
  const pad = { l: 44, r: 12, t: 16, b: 28 };
  const x = (i: number) => pad.l + ((width - pad.l - pad.r) * i) / (trend.length - 1);
  const y = (v: number) => height - pad.b - (height - pad.t - pad.b) * v;
  const { active, props } = useCursor(trend.length, x);
  const path = (k: 'mandatory' | 'targets') => trend.map((w, i) => (w[k] === null ? '' : `${i && trend[i - 1]![k] !== null ? 'L' : 'M'}${x(i)} ${y(w[k]!)}`)).join('');
  const every = Math.ceil(trend.length / Math.max(1, Math.floor((width - 60) / 64)));
  const focus = active === null ? null : trend[active]!;
  const show = (r: number | null) => (r === null ? t('noData') : `${percent(r)}%`);
  return (
    <div>
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={t('trendAria')} {...props} className="touch-pan-y rounded-lg">
            {[0, 0.5, 1].map((v) => <g key={v}><line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--line)" /><text x={pad.l - 8} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--muted)" className="num">{v * 100}%</text></g>)}
            {trend.map((w, i) => (trend.length - 1 - i) % every === 0 && <text key={w.from} x={x(i)} y={height - 8} textAnchor={i === trend.length - 1 ? 'end' : 'middle'} fontSize={12} fill="var(--muted)">{dates.short(w.from)}</text>)}
            {focus && <line x1={x(active!)} x2={x(active!)} y1={pad.t} y2={y(0)} stroke="var(--line-strong)" />}
            {(['targets', 'mandatory'] as const).map((k) => (
              <g key={k}><path d={path(k)} fill="none" stroke={k === 'mandatory' ? 'var(--accent)' : 'var(--muted)'} strokeWidth={k === 'mandatory' ? 3 : 2} strokeLinejoin="round" strokeLinecap="round" />
                {trend.map((w, i) => w[k] !== null && <circle key={i} cx={x(i)} cy={y(w[k]!)} r={4} fill={k === 'mandatory' ? 'var(--accent)' : 'var(--muted)'} stroke="var(--card)" strokeWidth={2} />)}</g>))}
          </svg>
        )}
        {focus && <Tip x={x(active!)} width={width}><p className="text-muted">{t('weekOf', { date: dates.short(focus.from) })}</p><p>{t('mandatoryShort')} <span className="num float-right">{show(focus.mandatory)}</span></p><p>{t('targetsShort')} <span className="num float-right">{show(focus.targets)}</span></p></Tip>}
      </div>
      <details className="mt-2 text-sm text-soft">
        <summary className="min-h-6 w-fit rounded-sm">{t('asTable')}</summary>
        <table className="mt-2 w-full max-w-md text-left"><thead><tr className="text-muted"><th className="py-1 font-normal">{t('week')}</th><th className="font-normal">{t('mandatoryShort')}</th><th className="font-normal">{t('targetsShort')}</th></tr></thead>
          <tbody>{trend.map((w) => <tr key={w.from} className="border-t"><td className="py-1">{dates.short(w.from)}</td><td className="num">{show(w.mandatory)}</td><td className="num">{show(w.targets)}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}

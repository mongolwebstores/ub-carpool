// Small building blocks shared by all screens, plus language and "what am I looking for" settings.
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { mn, mnLive, type Texts } from '../i18n/mn';
import { en, enLive } from '../i18n/en';
import { stopById, stops, type Stop } from '../lib/geo';
import { clock, minutes, nowUB } from '../data/rules';
import { live, nextDay } from '../data/store';
import type { Dir } from '../data/types';
import type { Theme } from '../map/style';

// ---- screen settings (language, theme, search) ----
export type Ui = {
  lang: 'mn' | 'en';
  theme: Theme;
  dir: Dir;
  date: string;
  time: string;
  stopId: string | null;
  focus: string | null; // ride whose road is highlighted
  picking: boolean; // choosing a point on the map
  draft: { start: string | null; pickups: string[] } | null; // ride being posted
  showJoin: string | null; // booking whose two lights are joining
};
const usual = { to: '07:45', from: '18:10' };
const saved = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
let ui: Ui = {
  lang: saved('lang') === 'en' ? 'en' : 'mn',
  theme: saved('theme') === 'day' ? 'day' : 'night',
  dir: 'to',
  date: nextDay('to', usual.to),
  time: usual.to,
  stopId: null,
  focus: null,
  picking: false,
  draft: null,
  showJoin: null,
};
const subs = new Set<() => void>();
export const getUi = () => ui;
export const setUi = (p: Partial<Ui>) => {
  ui = { ...ui, ...p };
  try {
    localStorage.setItem('lang', ui.lang);
    localStorage.setItem('theme', ui.theme);
  } catch {
    /* fine without storage */
  }
  subs.forEach((f) => f());
};
export const useUi = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), getUi);
export const setDir = (dir: Dir) => setUi({ dir, time: usual[dir], date: nextDay(dir, usual[dir]), focus: null });

const words = { mn: live ? { ...mn, ...mnLive } : mn, en: live ? { ...en, ...enLive } : en } as { mn: Texts; en: Texts };
export const texts = (): Texts => words[ui.lang];
export const useT = () => words[useUi().lang];
export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
export const stopName = (id: string, lang = ui.lang) => stopById(id)?.[lang] ?? '';
export const dayName = (t: Texts, date: string) => {
  const today = nowUB().date;
  return date === today ? t.today : Date.parse(date) - Date.parse(today) === 864e5 ? t.tomorrow : date;
};

// ---- links ----
export const go = (path: string) => {
  location.hash = path;
};
/** Ask people to join first, then bring them back to where they were. */
export const joinFirst = (back: string) => {
  sessionStorage.setItem('after-join', back);
  go('/join');
};
export function usePath() {
  return useSyncExternalStore(
    (f) => (addEventListener('hashchange', f), () => removeEventListener('hashchange', f)),
    () => location.hash.replace(/^#/, '') || '/',
  );
}

// ---- controls ----
export function Segments<T extends string>({ label, value, options, onChange, hide }: { label: string; value: T | null; options: [T, string][]; onChange: (v: T) => void; hide?: boolean }) {
  const name = useId();
  return (
    <fieldset className="field">
      <legend className={hide ? 'sr' : ''}>{label}</legend>
      <div className="segments">
        {options.map(([v, text]) => (
          <label key={v}>
            <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const TIMES = Array.from({ length: ((23 - 5) * 60) / 5 + 1 }, (_, i) => clock(300 + i * 5));
export function TimeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  const id = useId();
  const step = (n: number) => onChange(clock(Math.min(1380, Math.max(300, minutes(value) + n))));
  return (
    <div className="field">
      <label htmlFor={id}>{t.time}</label>
      <div className="time">
        <button type="button" aria-label="−5" onClick={() => step(-5)}>−5</button>
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {TIMES.map((x) => <option key={x}>{x}</option>)}
        </select>
        <button type="button" aria-label="+5" onClick={() => step(5)}>+5</button>
      </div>
    </div>
  );
}

export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useT();
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-label={title}>
      {open && (
        <div className="sheet">
          <div className="sheet-head">
            <h2>{title}</h2>
            <button className="tool" type="button" onClick={onClose}>{t.close}</button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/** Choose a public place. Only points inside the city exist in this list. */
export function StopField({ label, value, onChange }: { label: string; value: string | null; onChange: (id: string) => void }) {
  const t = useT();
  const { lang } = useUi();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const id = useId();
  const low = q.trim().toLowerCase();
  const found = stops.filter((s) => !low || [s.mn, s.en, s.area.mn, s.area.en].some((x) => x.toLowerCase().includes(low)));
  const groups = new Map<string, Stop[]>();
  found.forEach((s) => groups.set(s.area[lang], [...(groups.get(s.area[lang]) ?? []), s]));
  const close = () => (setOpen(false), setQ(''));
  return (
    <div className="field">
      <span id={id} className="label">{label}</span>
      <button type="button" className={'pick' + (value ? '' : ' unset')} aria-describedby={id} onClick={() => setOpen(true)}>
        {value ? <span>{stopName(value, lang)}<small>{stopById(value)?.area[lang]}</small></span> : t.pickPlace}
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
      <Dialog open={open} onClose={close} title={label}>
        <p className="hint">{t.pickHint}</p>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} aria-label={t.search} />
        <div className="places">
          {[...groups].map(([area, list]) => (
            <section key={area}>
              <h3>{area}</h3>
              {list.map((s) => (
                <button type="button" key={s.id} aria-pressed={s.id === value} onClick={() => (onChange(s.id), close())}>{s[lang]}</button>
              ))}
            </section>
          ))}
          {!found.length && <p>{t.searchNone}</p>}
        </div>
      </Dialog>
    </div>
  );
}

/** Seats as small lamps: lit = free. */
export function Seats({ left, total }: { left: number; total: number }) {
  const t = useT();
  return (
    <span className="seats">
      <span aria-hidden="true">{Array.from({ length: Math.max(total, left) }, (_, i) => <i key={i} className={i < left ? 'lit' : ''} />)}</span>
      {left ? fill(t.seats, { n: left }) : t.fullCar}
    </span>
  );
}

export function YesNo({ text, onYes, onNo }: { text: string; onYes: () => void; onNo: () => void }) {
  const t = useT();
  return (
    <div className="ask" role="group" aria-label={text}>
      <p>{text}</p>
      <div className="row">
        <button className="btn primary" onClick={onYes}>{t.yes}</button>
        <button className="btn" onClick={onNo}>{t.no}</button>
      </div>
    </div>
  );
}

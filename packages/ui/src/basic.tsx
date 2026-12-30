'use client';

import { useId, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'dark' | 'quiet'; block?: boolean };

/** One primary button per screen. */
export function Button({ variant = 'quiet', block, className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cx('btn', variant !== 'quiet' && `btn-${variant}`, block && 'btn-block', className)} {...props} />;
}

export function IconButton({ label, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} className={cx('icon-btn', className)} {...props} />;
}

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx('card', className)} {...props} />;
}

export function Chip({ tone, className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: 'open' }) {
  return <span className={cx('chip', tone === 'open' && 'chip-open', className)} {...props} />;
}

export function Field({ label, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} {...props} />
      {error && <p className="field-error" id={`${id}-error`} role="alert">{error}</p>}
    </div>
  );
}

export function Pills<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly T[]; value: T; onChange: (value: T) => void;
}) {
  return (
    <div className="pills" role="group" aria-label={label}>
      {options.map((o) => <button key={o} type="button" aria-pressed={o === value} onClick={() => onChange(o)}>{o}</button>)}
    </div>
  );
}

export function StatTile({ value, label }: { value: ReactNode; label: string }) {
  return <Card className="tile"><b className="num">{value}</b><span className="muted">{label}</span></Card>;
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return <Card className="empty">{icon}<h2>{title}</h2><p className="muted">{children}</p>{action}</Card>;
}

export function Skeleton({ height, label = 'Loading' }: { height: number; label?: string }) {
  return <div className="skeleton" style={{ height }} role="status" aria-label={label} />;
}

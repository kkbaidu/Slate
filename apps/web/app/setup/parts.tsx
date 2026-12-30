'use client';

import { CameraIcon } from '@phosphor-icons/react';
import { useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import { problem } from '../api.ts';

export function Select({ label, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }) {
  return <label className="field">{label}<select {...props}>{children}</select></label>;
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-3 font-semibold">
      <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}
    </label>
  );
}

/** Shrinks the picture in the browser, which also drops the location and camera details stored in it. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('empty'))), 'image/jpeg', 0.82));
}

export interface Photo { key?: string | null; url: string | null }

export function PhotoField({ label, value, onChange }: { label: string; value: Photo; onChange: (photo: Photo) => void }) {
  const [state, setState] = useState('');
  async function pick(file: File) {
    setState('Uploading…');
    try {
      const res = await fetch('/api/setup/photos', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: await shrink(file) });
      if (!res.ok) return setState(problem(res.status) ?? 'That photo could not be saved.');
      onChange(await res.json());
      setState('');
    } catch {
      setState('That file is not a photo we can read.');
    }
  }
  return (
    <div className="grid gap-2">
      <span className="font-semibold">{label}</span>
      <div className="flex flex-wrap items-center gap-3">
        {value.url && <img className="h-20 w-20 rounded-2xl object-cover" src={value.url} alt="" />}
        <label className="btn">
          <CameraIcon weight="bold" aria-hidden />{value.url ? 'Change photo' : 'Add photo'}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && void pick(e.target.files[0])} />
        </label>
        {value.url && <button type="button" className="btn" onClick={() => onChange({ key: null, url: null })}>Remove</button>}
      </div>
      {state && <p className="muted text-sm" role="status">{state}</p>}
    </div>
  );
}

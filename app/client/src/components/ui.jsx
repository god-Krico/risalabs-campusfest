import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export const Card = ({ title, subtitle, action, children, className = '', pad = true }) => (
  <div className={`bg-white rounded-xl border border-slate-200 shadow-sm ${className}`}>
    {(title || action) && (
      <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2">
        <div>
          {title && <h3 className="text-sm font-semibold text-slate-800">{title}</h3>}
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {action}
      </div>
    )}
    <div className={pad ? 'px-4 pb-4' : ''}>{children}</div>
  </div>
);

const tones = {
  slate: 'bg-slate-100 text-slate-700', green: 'bg-emerald-50 text-emerald-700 ring-emerald-200', red: 'bg-rose-50 text-rose-700 ring-rose-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200', blue: 'bg-sky-50 text-sky-700 ring-sky-200', indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
};
export const Badge = ({ tone = 'slate', children, className = '' }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ring-transparent ${tones[tone]} ${className}`}>{children}</span>
);

export const HEALTH = {
  scale: { tone: 'green', label: 'Scale' }, on_track: { tone: 'blue', label: 'On track' }, change: { tone: 'amber', label: 'Change' },
  stop: { tone: 'red', label: 'Stop' }, stopped: { tone: 'slate', label: 'Stopped' }, paused: { tone: 'slate', label: 'Paused' }, insufficient_data: { tone: 'slate', label: 'Insufficient data' }, not_started: { tone: 'slate', label: 'Not started' },
};
export const HealthBadge = ({ v }) => <Badge tone={HEALTH[v]?.tone || 'slate'}>{HEALTH[v]?.label || v}</Badge>;
export const SourceBadge = ({ s }) => {
  const m = { original: ['blue', 'Original data'], original_edited: ['amber', 'Original (edited)'], simulated: ['violet', 'Simulated'], user: ['slate', 'User'], ai: ['indigo', 'AI'], original_sponsor_dataset: ['blue', 'Original (sponsor set)'] };
  const [t, l] = m[s] || ['slate', s];
  return <Badge tone={t}>{l}</Badge>;
};

export const Button = ({ variant = 'primary', size = 'md', className = '', ...p }) => {
  const v = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-indigo-300',
    secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50',
    danger: 'bg-white text-rose-600 border border-rose-200 hover:bg-rose-50',
    ghost: 'text-slate-600 hover:bg-slate-100',
    success: 'bg-emerald-600 text-white hover:bg-emerald-700',
  }[variant];
  const s = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-sm';
  return <button className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition disabled:cursor-not-allowed ${v} ${s} ${className}`} {...p} />;
};

export function Modal({ open, onClose, title, children, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 p-4 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`bg-white rounded-xl shadow-xl w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} mt-12`}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
          <h2 className="font-semibold text-slate-800">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export const Field = ({ label, hint, children, className = '' }) => (
  <label className={`block ${className}`}>
    <span className="block text-xs font-medium text-slate-600 mb-1">{label}</span>
    {children}
    {hint && <span className="block text-[11px] text-slate-400 mt-0.5">{hint}</span>}
  </label>
);
export const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500';
export const Input = (p) => <input className={inputCls} {...p} />;
export const Select = ({ children, ...p }) => <select className={inputCls} {...p}>{children}</select>;
export const Textarea = (p) => <textarea className={inputCls} rows={3} {...p} />;

export const Progress = ({ value, tone = 'indigo', marker }) => {
  const c = { indigo: 'bg-indigo-500', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-rose-500' }[tone];
  return (
    <div className="relative h-2 w-full rounded-full bg-slate-100 overflow-hidden">
      <div className={`h-full rounded-full ${c}`} style={{ width: `${Math.max(0, Math.min(100, (value || 0) * 100))}%` }} />
      {marker != null && <div className="absolute top-0 h-full w-0.5 bg-slate-700" style={{ left: `${Math.min(100, marker * 100)}%` }} title="expected by now" />}
    </div>
  );
};

export function KPI({ label, value, sub, progress, tone, icon: Icon, marker, foot }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        {Icon && <Icon size={16} className="text-slate-400" />}
      </div>
      <div className="text-2xl font-semibold tracking-tight text-slate-900">{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
      {progress != null && <Progress value={progress} tone={tone} marker={marker} />}
      {foot && <div className="text-[11px] text-slate-400">{foot}</div>}
    </div>
  );
}

export const Empty = ({ children }) => <div className="text-sm text-slate-400 py-8 text-center">{children}</div>;
export const ErrorBox = ({ error }) => error ? <div className="rounded-lg bg-rose-50 text-rose-700 text-sm px-3 py-2 border border-rose-200">{error}</div> : null;
export const Spinner = () => <div className="flex justify-center py-16"><div className="h-6 w-6 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" /></div>;

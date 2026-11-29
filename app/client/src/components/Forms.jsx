import React, { useState } from 'react';
import { api } from '../api.js';
import { useApp, useData } from '../App.jsx';
import { Button, Field, Input, Select, Textarea, ErrorBox } from './ui.jsx';

export function useLookups() {
  const { edition } = useApp();
  const team = useData(`/api/team?edition=${edition}`).data || [];
  const strategies = useData('/api/strategies').data || [];
  return { team, strategies };
}

export function CampaignForm({ initial, onSaved, onCancel }) {
  const { edition, bump } = useApp();
  const { team, strategies } = useLookups();
  const [f, setF] = useState(() => ({ name: '', channel: '', strategy_id: '', owner_id: '', status: 'planned', budget_inr: '',
    target_registrations: '', expected_show_rate: '', target_audience: '', objective: '', notes: '', ...(initial || {}),
    planned_start: (initial?.planned_start || '').slice(0, 10), planned_end: (initial?.planned_end || '').slice(0, 10) }));
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(null);
    const body = { ...f };
    for (const k of ['budget_inr', 'target_registrations', 'expected_show_rate']) body[k] = body[k] === '' || body[k] == null ? null : Number(body[k]);
    for (const k of ['id', 'edition_id', 'source', 'created_at', 'updated_at', 'target_attendees']) delete body[k];
    try {
      const r = initial?.id ? await api.put(`/api/campaigns/${initial.id}`, body) : await api.post('/api/campaigns', { ...body, edition });
      bump(); onSaved?.(r);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox error={err} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Campaign name *" className="col-span-2"><Input value={f.name} onChange={set('name')} required /></Field>
        <Field label="Channel"><Select value={f.channel || ''} onChange={set('channel')}>
          <option value="">—</option>{['college_partners', 'referrals', 'ambassadors', 'paid_social', 'creators', 'organic', 'community', 'crm_whatsapp', 'offline', 'other'].map((c) => <option key={c}>{c}</option>)}
        </Select></Field>
        <Field label="Strategy (Slide 2)"><Select value={f.strategy_id || ''} onChange={set('strategy_id')}>
          <option value="">— none —</option>{strategies.map((s) => <option key={s.id} value={s.id}>{s.id} · {s.name}</option>)}
        </Select></Field>
        <Field label="Owner"><Select value={f.owner_id || ''} onChange={set('owner_id')}>
          <option value="">— unassigned —</option>{team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </Select></Field>
        <Field label="Status"><Select value={f.status} onChange={set('status')}>{['planned', 'active', 'paused', 'completed', 'stopped'].map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Budget (₹)"><Input type="number" min="0" value={f.budget_inr ?? ''} onChange={set('budget_inr')} /></Field>
        <Field label="Target registrations"><Input type="number" min="0" value={f.target_registrations ?? ''} onChange={set('target_registrations')} /></Field>
        <Field label="Start date"><Input type="date" value={f.planned_start || ''} onChange={set('planned_start')} /></Field>
        <Field label="Deadline / end date"><Input type="date" value={f.planned_end || ''} onChange={set('planned_end')} /></Field>
        <Field label="Expected show rate (0–1)" hint="Used for attendee projections before the event (2025 channel actuals: 0.50–0.86)" className="col-span-2">
          <Input type="number" step="0.01" min="0" max="1" value={f.expected_show_rate ?? ''} onChange={set('expected_show_rate')} />
        </Field>
        <Field label="Target audience" className="col-span-2"><Input value={f.target_audience || ''} onChange={set('target_audience')} /></Field>
        <Field label="Objective" className="col-span-2"><Textarea value={f.objective || ''} onChange={set('objective')} /></Field>
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={busy}>{initial?.id ? 'Save changes' : 'Create campaign'}</Button>
      </div>
    </form>
  );
}

export function TaskForm({ initial, campaigns = [], onSaved, onCancel }) {
  const { bump } = useApp();
  const { team } = useLookups();
  const [f, setF] = useState(() => ({ title: '', description: '', campaign_id: '', owner_id: '', priority: 'medium', status: 'todo', due_date: '', ...(initial || {}) }));
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErr(null);
    const body = { title: f.title, description: f.description, campaign_id: f.campaign_id || null, owner_id: f.owner_id || null, priority: f.priority, status: f.status, due_date: f.due_date || null };
    try { const r = initial?.id ? await api.put(`/api/tasks/${initial.id}`, body) : await api.post('/api/tasks', body); bump(); onSaved?.(r); } catch (e2) { setErr(e2.message); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox error={err} />
      <Field label="Title *"><Input value={f.title} onChange={set('title')} required /></Field>
      <Field label="Description"><Textarea value={f.description || ''} onChange={set('description')} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Campaign"><Select value={f.campaign_id || ''} onChange={set('campaign_id')}><option value="">—</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.name}</option>)}</Select></Field>
        <Field label="Assignee"><Select value={f.owner_id || ''} onChange={set('owner_id')}><option value="">— unassigned —</option>{team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
        <Field label="Priority"><Select value={f.priority} onChange={set('priority')}>{['low', 'medium', 'high', 'critical'].map((p) => <option key={p}>{p}</option>)}</Select></Field>
        <Field label="Status"><Select value={f.status} onChange={set('status')}>{['todo', 'in_progress', 'blocked', 'done'].map((p) => <option key={p}>{p}</option>)}</Select></Field>
        <Field label="Due date"><Input type="date" value={f.due_date || ''} onChange={set('due_date')} /></Field>
      </div>
      {initial?.rationale && <div className="text-xs bg-indigo-50 rounded p-2 text-slate-600"><b>AI evidence:</b> {initial.rationale}{initial.expected_impact ? <><br /><b>Expected impact:</b> {initial.expected_impact}</> : null}</div>}
      <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button><Button type="submit">{initial?.id ? 'Save' : 'Create task'}</Button></div>
    </form>
  );
}

export function MetricForm({ campaign, initial, onSaved, onCancel, eventStarted }) {
  const { bump } = useApp();
  const [f, setF] = useState(() => ({ date: new Date().toISOString().slice(0, 10), impressions: 0, clicks: 0, reach: 0, sessions: 0, reg_starts: 0, registrations: 0, attendees: 0, spend_inr: 0, note: '', ...(initial || {}) }));
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const fields = [['impressions', 'Impressions'], ['clicks', 'Clicks'], ['reach', 'Reported reach'], ['sessions', 'Landing sessions'], ['reg_starts', 'Registration starts'], ['registrations', 'Registrations'], ['attendees', 'Verified attendees'], ['spend_inr', 'Spend (₹, net)']];
  const submit = async (e) => {
    e.preventDefault(); setErr(null);
    const body = { date: f.date, note: f.note };
    for (const [k] of fields) body[k] = f[k] === '' || f[k] == null ? (initial ? null : 0) : Number(f[k]);
    if (initial?.source?.startsWith('original')) { delete body.registrations; delete body.attendees; }
    try { const r = initial?.id ? await api.put(`/api/metrics/${initial.id}`, body) : await api.post(`/api/campaigns/${campaign.id}/metrics`, body); bump(); onSaved?.(r); } catch (e2) { setErr(e2.message); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorBox error={err} />
      {initial?.source?.startsWith('original') && <div className="text-xs bg-amber-50 text-amber-800 rounded p-2">You are editing an original dataset row. The change is logged and the row is marked “original (edited)”. Reset demo data restores it.</div>}
      {campaign.edition_id === 'CF25' && !initial && <div className="text-xs bg-sky-50 text-sky-800 rounded p-2">2025 registrations/attendees come from person-level records. Values logged here are added on top as aggregate adjustments.</div>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date *"><Input type="date" value={(f.date || '').slice(0, 10)} onChange={set('date')} required /></Field>
        {fields.filter(([k]) => !(initial?.source?.startsWith('original') && ['registrations', 'attendees'].includes(k))).map(([k, l]) => (
          <Field key={k} label={l} hint={k === 'attendees' && !eventStarted ? 'only after the event' : null}><Input type="number" value={f[k] ?? ''} onChange={set(k)} /></Field>
        ))}
        <Field label="Note" className="col-span-2"><Input value={f.note || ''} onChange={set('note')} /></Field>
      </div>
      <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button><Button type="submit">{initial?.id ? 'Save row' : 'Log metrics'}</Button></div>
    </form>
  );
}

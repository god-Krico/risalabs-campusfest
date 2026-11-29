import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Trash2, Plus } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { useApp, useData } from '../App.jsx';
import { api, inr, num, pct } from '../api.js';
import { Card, Button, Modal, HealthBadge, SourceBadge, Badge, KPI, Spinner, ErrorBox } from '../components/ui.jsx';
import { CampaignForm, TaskForm, MetricForm } from '../components/Forms.jsx';
import { Funnel } from './Dashboard.jsx';
import { TaskRow } from './Tasks.jsx';

export default function CampaignDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { bump } = useApp();
  const { data, error } = useData(`/api/campaigns/${id}`);
  const strategies = useData('/api/strategies').data || [];
  const [modal, setModal] = useState(null);
  const [err, setErr] = useState(null);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Spinner />;
  const c = data.campaign, m = data.metrics, started = data.event_started;
  const s = strategies.find((x) => x.id === c.strategy_id);
  const del = async () => {
    if (!confirm(`Delete campaign ${c.name}? Its metric rows are deleted and its tasks are kept unlinked.`)) return;
    try { await api.del(`/api/campaigns/${c.id}`); bump(); nav('/campaigns'); } catch (e) { setErr(e.message); }
  };
  const quickStatus = async (status) => { try { await api.put(`/api/campaigns/${c.id}`, { status }); bump(); } catch (e) { setErr(e.message); } };
  const delMetric = async (row) => { if (!confirm('Delete this metric row?')) return; try { await api.del(`/api/metrics/${row.id}`); bump(); } catch (e) { setErr(e.message); } };

  return (
    <div className="space-y-4 max-w-[1300px]">
      <Link to="/campaigns" className="text-xs text-slate-500 flex items-center gap-1 hover:text-slate-800"><ArrowLeft size={13} /> All campaigns</Link>
      <ErrorBox error={err} />
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[260px]">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-semibold">{c.name}</h1><HealthBadge v={m.health.verdict} /><SourceBadge s={c.source} />
          </div>
          <p className="text-sm text-slate-500 mt-0.5">{c.id} · {c.channel || 'no channel'} · owner <b>{m.owner_name || 'unassigned'}</b> · {(c.planned_start || '').slice(0, 10)} → deadline {(c.planned_end || '—').slice(0, 10)}{s ? ` · ${s.id} ${s.name}` : ''}</p>
          {c.objective && <p className="text-sm text-slate-600 mt-1">{c.objective}</p>}
        </div>
        <select value={c.status} onChange={(e) => quickStatus(e.target.value)} className="border border-slate-300 rounded-lg text-sm px-2 py-1.5">
          {['planned', 'active', 'paused', 'completed', 'stopped'].map((x) => <option key={x}>{x}</option>)}
        </select>
        <Button variant="secondary" onClick={() => setModal({ t: 'edit' })}><Pencil size={14} /> Edit</Button>
        <Button variant="danger" onClick={del} disabled={c.source === 'original'} title={c.source === 'original' ? 'Original dataset campaigns cannot be deleted' : ''}><Trash2 size={14} /> Delete</Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <KPI label="Spend" value={inr(m.spend_inr)} sub={m.budget_inr != null ? `of ${inr(m.budget_inr)} (${pct(m.budget_used_pct, 0)})` : 'no campaign budget'} progress={m.budget_used_pct} marker={m.budget_inr ? m.pct_window_elapsed / 100 : null} foot={m.budget_inr ? `marker = ${m.pct_window_elapsed}% of window elapsed` : null} />
        <KPI label="Registrations" value={num(m.registrations)} sub={m.target_registrations ? `target ${num(m.target_registrations)} · expected now ${num(m.expected_regs_to_date)}` : m.identified != null ? `${num(m.identified)} identified (${pct(m.identified_to_reg)})` : null} progress={m.registration_progress} />
        <KPI label="Cost / registration" value={inr(m.cost_per_reg)} sub={m.cost_per_reg_last14 != null ? `last 14d ${inr(m.cost_per_reg_last14)} · prior ${inr(m.cost_per_reg_prior14)}` : null} />
        <KPI label={started ? 'Verified attendees' : 'Projected attendees'} value={num(started ? m.attendees : m.projected_attendees)} sub={started ? `show rate ${pct(m.show_rate)}` : `${num(m.projected_registrations)} regs × ${pct(m.expected_show_rate)} planned show`} foot={!started ? `method: ${m.projection_method}` : null} />
        <KPI label={started ? 'Cost / verified attendee' : 'Proj. cost / attendee'} value={inr(started ? m.cost_per_attendee : m.projected_cost_per_attendee)} />
        <KPI label={started ? 'Confirmed / cancelled' : 'Pace vs 2025 curve'} value={started ? `${num(m.confirmed)} / ${num(m.cancelled)}` : pct(m.pace_index, 0)} sub={started ? `waitlisted ${num(m.waitlisted)} · opt-outs ${num(m.opt_outs)}` : `${m.pct_window_elapsed}% of window elapsed`} />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Health & guardrails" subtitle="Live verdict from Slide 3 thresholds">
          <ul className="text-sm text-slate-700 list-disc pl-5 space-y-0.5">{m.health.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
          {s && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {[['Leading indicator', s.leading], ['Success', s.success], ['Failure', s.failure], ['Scale', s.scale], ['Change', s.change], ['Stop', s.stop]].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-slate-50 p-2"><div className="font-medium text-slate-500">{k}</div><div className="text-slate-700">{v}</div></div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Campaign funnel"><Funnel stages={data.funnel.stages} /></Card>
      </div>

      <Card title="Weekly trend">
        <div className="h-56">
          <ResponsiveContainer>
            <ComposedChart data={data.trend} margin={{ top: 5, right: 5, left: -10, bottom: 0 }}>
              <CartesianGrid stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="period" tick={{ fontSize: 10 }} tickFormatter={(v) => v.slice(5)} />
              <YAxis yAxisId="l" tick={{ fontSize: 10 }} /><YAxis yAxisId="r" orientation="right" tick={{ fontSize: 10 }} />
              <Tooltip formatter={(v, n) => (/Spend|Cost/.test(n) ? inr(v) : num(v))} /><Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar yAxisId="l" dataKey="registrations" name="Registrations" fill="#4f46e5" radius={[3, 3, 0, 0]} />
              <Line yAxisId="r" dataKey="cost_per_reg" name="Cost/reg" stroke="#f59e0b" dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title={`Tasks (${data.tasks.length})`} action={<Button size="sm" onClick={() => setModal({ t: 'task' })}><Plus size={13} /> Add task</Button>} pad={false}>
        <div className="divide-y divide-slate-100">{data.tasks.map((t) => <TaskRow key={t.id} t={t} onEdit={() => setModal({ t: 'task', row: t })} />)}</div>
        {!data.tasks.length && <div className="text-sm text-slate-400 text-center py-6">No tasks yet.</div>}
      </Card>

      <Card title={`Daily metrics log (${data.daily.length} rows)`} subtitle="Every dashboard number is recomputed from these rows (and 2025 person-level records)" action={<Button size="sm" onClick={() => setModal({ t: 'metric' })}><Plus size={13} /> Log metrics</Button>} pad={false}>
        <div className="max-h-80 overflow-auto scroll-thin">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 sticky top-0"><tr>{['Date', 'Impr.', 'Clicks', 'Sessions', 'Reg starts', 'Regs (logged)', 'Spend', 'Source', ''].map((h) => <th key={h} className="text-left font-medium px-3 py-1.5">{h}</th>)}</tr></thead>
            <tbody>
              {data.daily.map((r) => (
                <tr key={r.id} className="border-b border-slate-50">
                  <td className="px-3 py-1.5">{r.date}</td><td className="px-3">{num(r.impressions)}</td><td className="px-3">{num(r.clicks)}</td><td className="px-3">{num(r.sessions)}</td>
                  <td className="px-3">{num(r.reg_starts)}</td><td className="px-3">{r.registrations == null ? <span className="text-slate-400">person-level</span> : num(r.registrations)}</td>
                  <td className={`px-3 ${r.spend_inr < 0 ? 'text-emerald-600' : ''}`}>{inr(r.spend_inr)}</td><td className="px-3"><SourceBadge s={r.source} /></td>
                  <td className="px-3 whitespace-nowrap text-right">
                    <button className="text-indigo-600 mr-2" onClick={() => setModal({ t: 'metric', row: r })}>edit</button>
                    {!r.source.startsWith('original') && <button className="text-rose-600" onClick={() => delMetric(r)}>delete</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {data.activity.length > 0 && (
        <Card title="Change history">
          <ul className="text-xs text-slate-600 space-y-1">{data.activity.map((a) => <li key={a.id}><span className="text-slate-400">{a.at.replace('T', ' ')}</span> · {a.actor} {a.action} {a.entity} {a.entity_id} <span className="text-slate-400">{String(a.detail || '').slice(0, 160)}</span></li>)}</ul>
        </Card>
      )}

      <Modal open={modal?.t === 'edit'} onClose={() => setModal(null)} title="Edit campaign" wide><CampaignForm initial={c} onCancel={() => setModal(null)} onSaved={() => setModal(null)} /></Modal>
      <Modal open={modal?.t === 'task'} onClose={() => setModal(null)} title={modal?.row ? 'Edit task' : 'New task'}>
        <TaskForm initial={modal?.row || { campaign_id: c.id, owner_id: c.owner_id }} campaigns={[c]} onCancel={() => setModal(null)} onSaved={() => setModal(null)} />
      </Modal>
      <Modal open={modal?.t === 'metric'} onClose={() => setModal(null)} title={modal?.row ? 'Edit metric row' : 'Log campaign metrics'}>
        {modal?.t === 'metric' && <MetricForm campaign={c} initial={modal.row} eventStarted={started} onCancel={() => setModal(null)} onSaved={() => setModal(null)} />}
      </Modal>
    </div>
  );
}

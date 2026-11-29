import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useApp, useData } from '../App.jsx';
import { qs, inr, num, pct } from '../api.js';
import { Card, Button, Modal, HealthBadge, SourceBadge, Badge, Spinner, ErrorBox, Input } from '../components/ui.jsx';
import { CampaignForm } from '../components/Forms.jsx';

export default function Campaigns() {
  const { edition, asOf } = useApp();
  const nav = useNavigate();
  const { data, error } = useData(`/api/campaigns${qs({ edition, as_of: asOf })}`);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('');
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Spinner />;
  const live = edition === 'AMD27';
  const rows = data.campaigns.filter((c) => (!filter || `${c.name} ${c.owner_name} ${c.channel} ${c.id}`.toLowerCase().includes(filter.toLowerCase())) && (!status || c.status === status));
  return (
    <div className="space-y-4 max-w-[1400px]">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Campaigns</h1>
        <span className="text-sm text-slate-500">{data.edition.name} · as of {data.as_of}</span>
        <div className="flex-1" />
        <div className="w-56"><Input placeholder="Search name, owner, channel…" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="border border-slate-300 rounded-lg text-sm px-2 py-1.5">
          <option value="">All statuses</option>{['planned', 'active', 'paused', 'completed', 'stopped'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <Button onClick={() => setOpen(true)}><Plus size={15} /> New campaign</Button>
      </div>
      <Card pad={false}>
        <div className="overflow-x-auto scroll-thin">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
              <tr>{['Campaign', 'Status', 'Health', 'Owner', 'Deadline', 'Budget', 'Spend', 'Registrations', live ? 'Target regs' : 'Attendees', live ? 'Pace' : 'Show rate', 'Cost/reg', 'Source'].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} onClick={() => nav(`/campaigns/${c.id}`)} className="border-b border-slate-50 hover:bg-indigo-50/40 cursor-pointer">
                  <td className="px-3 py-2.5"><Link to={`/campaigns/${c.id}`} className="font-medium text-slate-800">{c.name}</Link><div className="text-[10px] text-slate-400">{c.id} · {c.channel || '—'}{c.strategy_id ? ` · ${c.strategy_id}` : ''}</div></td>
                  <td className="px-3 py-2.5"><Badge>{c.status}</Badge></td>
                  <td className="px-3 py-2.5"><HealthBadge v={c.health.verdict} /></td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{c.owner_name || '—'}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{(c.planned_end || '—').slice(0, 10)}</td>
                  <td className="px-3 py-2.5">{inr(c.budget_inr)}</td>
                  <td className="px-3 py-2.5">{inr(c.spend_inr)}</td>
                  <td className="px-3 py-2.5">{num(c.registrations)}</td>
                  <td className="px-3 py-2.5">{live ? num(c.target_registrations) : num(c.attendees)}</td>
                  <td className="px-3 py-2.5">{live ? pct(c.pace_index, 0) : pct(c.show_rate)}</td>
                  <td className="px-3 py-2.5">{inr(c.cost_per_reg)}</td>
                  <td className="px-3 py-2.5"><SourceBadge s={c.source} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <div className="text-sm text-slate-400 text-center py-8">No campaigns match.</div>}
        </div>
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="New campaign" wide>
        <CampaignForm onCancel={() => setOpen(false)} onSaved={(c) => { setOpen(false); nav(`/campaigns/${c.id}`); }} />
      </Modal>
    </div>
  );
}

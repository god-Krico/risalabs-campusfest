import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { useApp, useData } from '../App.jsx';
import { api, qs } from '../api.js';
import { Badge, Button, Modal, Spinner } from '../components/ui.jsx';
import { TaskForm, useLookups } from '../components/Forms.jsx';

const PRI = { critical: 'red', high: 'amber', medium: 'blue', low: 'slate' };
const COLS = [['todo', 'To do'], ['in_progress', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']];

export function TaskRow({ t, onEdit }) {
  const { bump } = useApp();
  const setStatus = async (status) => { await api.put(`/api/tasks/${t.id}`, { status }); bump(); };
  return (
    <div className="flex items-center gap-3 px-4 py-2.5 text-sm">
      <select value={t.status} onChange={(e) => setStatus(e.target.value)} className="border border-slate-200 rounded text-xs px-1 py-0.5">{COLS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <button onClick={onEdit} className={`flex-1 text-left ${t.status === 'done' ? 'line-through text-slate-400' : 'text-slate-800'}`}>
        {t.title} {t.created_by === 'ai' && <Badge tone="indigo"><Sparkles size={10} /> AI</Badge>}
      </button>
      <Badge tone={PRI[t.priority]}>{t.priority}</Badge>
      <span className="text-xs text-slate-500 w-24 truncate">{t.owner_name || 'unassigned'}</span>
      <span className={`text-xs w-20 ${t.overdue ? 'text-rose-600 font-medium' : 'text-slate-500'}`}>{t.due_date || '—'}</span>
    </div>
  );
}

function TaskCard({ t, onEdit }) {
  const { bump } = useApp();
  const move = async (status) => { await api.put(`/api/tasks/${t.id}`, { status }); bump(); };
  const del = async () => { if (confirm('Delete task?')) { await api.del(`/api/tasks/${t.id}`); bump(); } };
  return (
    <div draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.id))} className="bg-white rounded-lg border border-slate-200 p-3 shadow-sm hover:border-indigo-300 cursor-grab">
      <div className="flex items-start gap-2">
        <button onClick={onEdit} className="text-left text-[13px] font-medium text-slate-800 flex-1">{t.title}</button>
        <button onClick={del} className="text-slate-300 hover:text-rose-500" aria-label="Delete"><Trash2 size={13} /></button>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <Badge tone={PRI[t.priority]}>{t.priority}</Badge>
        {t.created_by === 'ai' && <Badge tone="indigo"><Sparkles size={10} /> AI</Badge>}
        {t.campaign_id && <Link to={`/campaigns/${t.campaign_id}`} className="text-[11px] text-indigo-600">{t.campaign_id}</Link>}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-slate-500">
        <span>{t.owner_name || 'unassigned'}</span>
        <span className={t.overdue ? 'text-rose-600 font-medium' : ''}>{t.due_date ? `due ${t.due_date}` : ''}{t.overdue ? ' · overdue' : ''}</span>
      </div>
      {t.rationale && <div className="mt-1.5 text-[11px] text-slate-500 line-clamp-2" title={t.rationale}>Evidence: {t.rationale}</div>}
      <div className="mt-2 flex gap-1">{COLS.filter(([k]) => k !== t.status).map(([k, l]) => <button key={k} onClick={() => move(k)} className="text-[10px] rounded border border-slate-200 px-1.5 py-0.5 text-slate-500 hover:bg-slate-50">→ {l}</button>)}</div>
    </div>
  );
}

export default function Tasks() {
  const { edition, bump } = useApp();
  const [f, setF] = useState({ campaign_id: '', owner_id: '', created_by: '' });
  const [modal, setModal] = useState(null);
  const { team } = useLookups();
  const camps = useData(`/api/campaigns?edition=${edition}`).data?.campaigns || [];
  const { data } = useData(`/api/tasks${qs({ edition, ...f })}`);
  const drop = async (e, status) => { const id = e.dataTransfer.getData('text/plain'); if (id) { await api.put(`/api/tasks/${id}`, { status }); bump(); } };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Tasks</h1>
        <span className="text-sm text-slate-500">{data ? `${data.length} tasks · ${data.filter((t) => t.overdue).length} overdue` : ''}</span>
        <div className="flex-1" />
        <select value={f.campaign_id} onChange={(e) => setF({ ...f, campaign_id: e.target.value })} className="border border-slate-300 rounded-lg text-sm px-2 py-1.5"><option value="">All campaigns</option>{camps.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.name}</option>)}</select>
        <select value={f.owner_id} onChange={(e) => setF({ ...f, owner_id: e.target.value })} className="border border-slate-300 rounded-lg text-sm px-2 py-1.5"><option value="">All owners</option>{team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <select value={f.created_by} onChange={(e) => setF({ ...f, created_by: e.target.value })} className="border border-slate-300 rounded-lg text-sm px-2 py-1.5"><option value="">Any source</option><option value="ai">Created by AI</option><option value="user">Created by user</option><option value="simulated">Seeded (simulated)</option></select>
        <Button onClick={() => setModal({})}><Plus size={15} /> New task</Button>
      </div>
      {!data ? <Spinner /> : (
        <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3">
          {COLS.map(([k, l]) => {
            const items = data.filter((t) => t.status === k);
            return (
              <div key={k} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, k)} className="bg-slate-100/70 rounded-xl p-2.5 min-h-[200px]">
                <div className="flex items-center justify-between px-1 pb-2"><span className="text-xs font-semibold text-slate-600 uppercase tracking-wide">{l}</span><span className="text-xs text-slate-400">{items.length}</span></div>
                <div className="space-y-2">{items.map((t) => <TaskCard key={t.id} t={t} onEdit={() => setModal(t)} />)}</div>
              </div>
            );
          })}
        </div>
      )}
      <Modal open={!!modal} onClose={() => setModal(null)} title={modal?.id ? 'Edit task' : 'New task'}>
        {modal && <TaskForm initial={modal} campaigns={camps} onCancel={() => setModal(null)} onSaved={() => setModal(null)} />}
      </Modal>
    </div>
  );
}

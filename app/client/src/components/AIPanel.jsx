import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Send, X, Check, Ban, Database, Plus, ChevronDown, ChevronRight } from 'lucide-react';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import Markdown from './Markdown.jsx';
import { Badge, Button } from './ui.jsx';

const SUGGEST = {
  AMD27: ['Which campaign is underperforming?', 'Why?', 'What should we do about it?', 'What is the expected impact?', 'Create a task for that', 'Are we on track for the attendee goal?', 'Where is the funnel bottleneck?', 'Which tasks are overdue?'],
  CF25: ['How many unique verified visitors came in 2025?', 'Compare cost per verified attendee across campaigns', 'What was the show rate of Paid Social in 2025?', 'Where is the funnel bottleneck?', 'How many people came both days?', 'What should we change next edition?', 'Which colleges did attendees come from?'],
};

function Proposal({ p, onDecided }) {
  const [state, setState] = useState(!p.status || p.status === 'pending_user_approval' ? 'pending' : p.status);
  const [busy, setBusy] = useState(false);
  const [secs, setSecs] = useState(0);
  useEffect(() => { if (!busy) return; setSecs(0); const t0 = Date.now(); const iv = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 1000); return () => clearInterval(iv); }, [busy]);
  const [err, setErr] = useState(null);
  const decide = async (d) => {
    setBusy(true); setErr(null);
    try { const r = await api.post(`/api/ai/proposals/${p.proposal_id || p.id}/${d}`); setState(r.status); onDecided(r); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const pl = p.payload || p;
  return (
    <div className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 text-xs">
      <div className="flex items-center gap-1.5 text-indigo-700 font-semibold mb-1"><Plus size={13} /> Proposed task</div>
      <div className="font-medium text-slate-800 text-[13px]">{pl.title}</div>
      <div className="text-slate-500 mt-0.5">{pl.campaign_name} ({pl.campaign_id}) · {pl.owner_name} · {pl.priority} · due {pl.due_date}</div>
      {pl.rationale && <div className="mt-1 text-slate-600"><span className="font-medium">Evidence:</span> {pl.rationale}</div>}
      {pl.expected_impact && <div className="mt-0.5 text-slate-600"><span className="font-medium">Expected impact:</span> {pl.expected_impact}</div>}
      {err && <div className="text-rose-600 mt-1">{err}</div>}
      <div className="mt-2 flex gap-2">
        {state === 'pending' ? (
          <>
            <Button size="sm" variant="success" disabled={busy} onClick={() => decide('approve')}><Check size={13} /> Approve & create</Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => decide('reject')}><Ban size={13} /> Reject</Button>
          </>
        ) : state === 'approved' ? <Badge tone="green">Approved — task created in Tasks</Badge> : <Badge tone="slate">Rejected</Badge>}
      </div>
    </div>
  );
}

function ToolTrace({ calls }) {
  const [open, setOpen] = useState(false);
  if (!calls?.length) return null;
  return (
    <div className="mt-1.5 text-[11px] text-slate-400">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-1 hover:text-slate-600">
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}<Database size={11} /> {calls.length} database quer{calls.length > 1 ? 'ies' : 'y'}
      </button>
      {open && <ul className="mt-1 pl-4 space-y-0.5">{calls.map((c, i) => <li key={i}><code>{c.tool}</code> {JSON.stringify(c.args || {})}</li>)}</ul>}
    </div>
  );
}

export default function AIPanel({ ai, onClose }) {
  const { edition, bump } = useApp();
  const [conv, setConv] = useState(() => { try { return localStorage.getItem('conv') || ''; } catch { return ''; } });
  const [msgs, setMsgs] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [secs, setSecs] = useState(0);
  useEffect(() => { if (!busy) return; setSecs(0); const t0 = Date.now(); const iv = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 1000); return () => clearInterval(iv); }, [busy]);
  const end = useRef(null);

  useEffect(() => {
    if (!conv) return;
    api.get(`/api/ai/conversations/${conv}`).then((c) => {
      const props = c.proposals || [];
      setMsgs(c.messages.map((m) => ({ role: m.role, content: m.content, meta: m.meta,
        proposals: props.filter((p) => (m.meta?.proposal_ids || []).includes(p.id)).map((p) => ({ ...p, proposal_id: p.id })) })));
    }).catch(() => {});
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, busy]);

  const send = async (text) => {
    const m = (text ?? input).trim();
    if (!m || busy) return;
    setInput('');
    setMsgs((x) => [...x, { role: 'user', content: m }]);
    setBusy(true);
    try {
      const r = await api.post('/api/ai/chat', { message: m, conversation_id: conv || undefined, edition });
      if (!conv) { setConv(r.conversation_id); try { localStorage.setItem('conv', r.conversation_id); } catch {} }
      setMsgs((x) => [...x, { role: 'assistant', content: r.answer, meta: { mode: r.mode, model: r.model, tool_calls: r.tool_calls, fallbackReason: r.fallback_reason }, proposals: r.proposals }]);
    } catch (e) {
      setMsgs((x) => [...x, { role: 'assistant', content: `Error: ${e.message}`, meta: {} }]);
    }
    setBusy(false);
  };
  const newChat = () => { setConv(''); setMsgs([]); try { localStorage.removeItem('conv'); } catch {} };

  return (
    <aside className="w-full sm:w-[420px] shrink-0 border-l border-slate-200 bg-white flex flex-col max-sm:fixed max-sm:inset-0 max-sm:z-40">
      <div className="flex items-center gap-2 px-4 h-12 border-b border-slate-100">
        <Sparkles size={16} className="text-indigo-600" />
        <div className="font-semibold text-sm">AI Growth Analyst</div>
        <Badge tone={ai?.provider === 'local' ? 'amber' : 'green'}>{ai ? (ai.provider === 'local' ? 'Local analyst (no LLM key)' : `${ai.provider} · ${ai.model}`) : '…'}</Badge>
        <div className="flex-1" />
        <button onClick={newChat} className="text-xs text-slate-500 hover:text-slate-800">New chat</button>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="Close"><X size={16} /></button>
      </div>
      <div className="flex-1 overflow-y-auto scroll-thin px-4 py-3 space-y-3">
        {!msgs.length && (
          <div className="text-xs text-slate-500 space-y-2">
            <p>I answer from the live database ({edition === 'AMD27' ? 'Ahmedabad 2027 plan, simulated data' : '2025 original dataset'}), show my calculations, separate evidence from hypotheses, and draft tasks you can approve.</p>
            <div className="flex flex-wrap gap-1.5">{SUGGEST[edition].map((s) => <button key={s} onClick={() => send(s)} className="rounded-full border border-slate-200 px-2.5 py-1 hover:bg-slate-50 text-slate-600">{s}</button>)}</div>
          </div>
        )}
        {msgs.map((m, i) => m.role === 'user' ? (
          <div key={i} className="flex justify-end"><div className="max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 text-white text-[13px] px-3 py-2">{m.content}</div></div>
        ) : (
          <div key={i} className="max-w-full">
            <div className="rounded-2xl rounded-bl-sm bg-slate-50 border border-slate-100 px-3 py-2"><Markdown text={m.content} /></div>
            {m.meta?.fallbackReason && <div className="text-[11px] text-indigo-600 mt-1">LLM unavailable ({m.meta.fallbackReason.slice(0, 160)}) — answered by the local analyst. Click “New chat” after fixing.</div>}
            <ToolTrace calls={m.meta?.tool_calls} />
            {(m.proposals || []).map((p) => <Proposal key={p.proposal_id || p.id} p={p} onDecided={() => bump()} />)}
          </div>
        ))}
        {busy && <div className="text-xs text-slate-400 flex items-center gap-2"><span className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" /> Querying the database · {secs}s{secs > 8 ? ' · the LLM is chaining tool calls' : ''}</div>}
        <div ref={end} />
      </div>
      {msgs.length > 0 && (
        <div className="px-4 pb-1 flex gap-1.5 overflow-x-auto scroll-thin">
          {SUGGEST[edition].slice(0, 6).map((s) => <button key={s} onClick={() => send(s)} className="shrink-0 rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-500 hover:bg-slate-50">{s}</button>)}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="p-3 border-t border-slate-100 flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about campaigns, funnel, budget, tasks…" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/40" />
        <Button type="submit" disabled={busy || !input.trim()}><Send size={15} /></Button>
      </form>
    </aside>
  );
}

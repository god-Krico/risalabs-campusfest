import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { LayoutDashboard, Megaphone, ListChecks, Target, Database, Sparkles, RotateCcw } from 'lucide-react';
import { api } from './api.js';
import Dashboard from './pages/Dashboard.jsx';
import Campaigns from './pages/Campaigns.jsx';
import CampaignDetail from './pages/CampaignDetail.jsx';
import Tasks from './pages/Tasks.jsx';
import Strategy from './pages/Strategy.jsx';
import DataPage from './pages/DataPage.jsx';
import AIPanel from './components/AIPanel.jsx';
import { Badge } from './components/ui.jsx';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

// useData: fetch helper that refetches whenever data changes anywhere in the app (version bump)
export function useData(url, deps = []) {
  const { version } = useApp();
  const [state, setState] = useState({ data: null, error: null, loading: true });
  useEffect(() => {
    let live = true;
    if (!url) return;
    setState((s) => ({ ...s, loading: true }));
    api.get(url).then((d) => live && setState({ data: d, error: null, loading: false })).catch((e) => live && setState({ data: null, error: e.message, loading: false }));
    return () => { live = false; };
  }, [url, version, ...deps]);
  return state;
}

const NAV = [
  ['/', 'Dashboard', LayoutDashboard], ['/campaigns', 'Campaigns', Megaphone], ['/tasks', 'Tasks', ListChecks],
  ['/strategy', 'Strategy & guardrails', Target], ['/data', 'Data & provenance', Database],
];

export default function App() {
  const [edition, setEdition] = useState(() => { try { return localStorage.getItem('edition') || 'AMD27'; } catch { return 'AMD27'; } });
  const [asOf, setAsOf] = useState('');
  const [version, setVersion] = useState(0);
  const [editions, setEditions] = useState([]);
  const [aiOpen, setAiOpen] = useState(true);
  const [ai, setAi] = useState(null);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => { api.get('/api/editions').then(setEditions); api.get('/api/ai/status').then(setAi); }, [version]);
  useEffect(() => { try { localStorage.setItem('edition', edition); } catch {} setAsOf(''); }, [edition]);
  const ed = editions.find((e) => e.id === edition);

  const reset = async () => {
    if (!confirm('Reset the database to the original dataset + simulated seed? All app changes will be lost.')) return;
    await api.post('/api/admin/reset');
    bump();
  };

  return (
    <Ctx.Provider value={{ edition, setEdition, asOf, setAsOf, version, bump, editions, ed }}>
      <div className="flex h-full">
        <aside className="hidden md:flex w-56 shrink-0 flex-col bg-slate-900 text-slate-300">
          <div className="px-4 py-4 border-b border-slate-800">
            <div className="text-white font-semibold text-[13px] tracking-[.14em] font-mono">FOOTFALL LAB</div>
            <div className="text-[10px] text-slate-400 tracking-wider">GROWTH CENTER · ATTENDEE GROWTH</div>
            <a href="/" className="mt-2 inline-block text-[11px] text-indigo-200 hover:text-white">[← BACK TO DOSSIER]</a>
          </div>
          <nav className="flex-1 p-2 space-y-0.5">
            {NAV.map(([to, label, Icon]) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-800/60'}`}>
                <Icon size={16} /> {label}
              </NavLink>
            ))}
          </nav>
          <div className="p-3 text-[11px] text-slate-500 border-t border-slate-800 space-y-2">
            <div>Data through <span className="text-slate-300">{ed?.as_of || '…'}</span></div>
            <button onClick={reset} className="flex items-center gap-1.5 hover:text-slate-300"><RotateCcw size={12} /> Reset demo data</button>
          </div>
        </aside>

        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-14 shrink-0 flex items-center gap-3 border-b border-slate-200 bg-white px-4">
            <div className="flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              {editions.map((e) => (
                <button key={e.id} onClick={() => setEdition(e.id)} className={`px-3 py-1 text-xs rounded-md font-medium ${edition === e.id ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'}`}>
                  {e.id === 'AMD27' ? 'Ahmedabad 2027 · live plan' : '2025 · original dataset'}
                </button>
              ))}
            </div>
            {ed && <Badge tone={ed.source === 'original' ? 'blue' : 'violet'}>{ed.source === 'original' ? 'Original records' : 'Simulated records'}</Badge>}
            {edition === 'CF25' && (
              <label className="flex items-center gap-1.5 text-xs text-slate-500">Snapshot
                <input type="date" value={asOf} min="2025-01-15" max="2025-04-20" onChange={(e) => setAsOf(e.target.value)} className="border border-slate-300 rounded px-1.5 py-0.5 text-xs" />
                {asOf && <button className="text-indigo-600" onClick={() => setAsOf('')}>clear</button>}
              </label>
            )}
            <div className="flex-1" />
            <nav className="md:hidden flex gap-1">{NAV.map(([to, , Icon]) => <NavLink key={to} to={to} end={to === '/'} className="p-1.5 text-slate-500"><Icon size={16} /></NavLink>)}</nav>
            <button onClick={() => setAiOpen((o) => !o)} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ${aiOpen ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-700'}`}>
              <Sparkles size={15} /> AI Growth Analyst
            </button>
          </header>
          <div className="flex-1 flex min-h-0">
            <main className="flex-1 overflow-y-auto scroll-thin p-4 md:p-6 min-w-0">
              <Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/campaigns" element={<Campaigns />} />
                <Route path="/campaigns/:id" element={<CampaignDetail />} />
                <Route path="/tasks" element={<Tasks />} />
                <Route path="/strategy" element={<Strategy />} />
                <Route path="/data" element={<DataPage />} />
              </Routes>
            </main>
            {aiOpen && <AIPanel ai={ai} onClose={() => setAiOpen(false)} />}
          </div>
        </div>
      </div>
    </Ctx.Provider>
  );
}

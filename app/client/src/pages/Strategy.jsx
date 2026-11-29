import React from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../App.jsx';
import { inr, num, pct } from '../api.js';
import { Card, Badge, HealthBadge, Spinner } from '../components/ui.jsx';

const DEC = { 'DOUBLE DOWN': 'green', 'TEST, THEN SCALE': 'blue', 'RUN LEAN (cross-cutting)': 'violet', 'DEPRIORITIZE (capped)': 'amber' };

export default function Strategy() {
  const s = useData('/api/strategies').data;
  const live = useData('/api/campaigns?edition=AMD27').data;
  const ov = useData('/api/overview?edition=AMD27').data;
  if (!s || !live || !ov) return <Spinner />;
  return (
    <div className="space-y-4 max-w-[1400px]">
      <div>
        <h1 className="text-xl font-semibold">Strategy & guardrails</h1>
        <p className="text-sm text-slate-500">Five ranked bets from Slide 2 with the Slide 3 scale / change / stop rules. Live status is computed from Ahmedabad 2027 campaign data (simulated).</p>
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        <Card title="Base case"><div className="text-2xl font-semibold">{num(ov.target.attendee_goal)}</div><div className="text-xs text-slate-500">verified attendees · {num(ov.target.registration_goal)} registrations · {inr(ov.target.budget_inr)}</div></Card>
        <Card title="Stretch"><div className="text-2xl font-semibold">{num(ov.target.stretch_attendee_goal)}</div><div className="text-xs text-slate-500">same budget, better unit costs, k-factor and show-up lift</div></Card>
        <Card title="Live projection"><div className="text-2xl font-semibold">{num(ov.totals.projected_attendees)}</div><div className="text-xs text-slate-500">{pct(ov.progress.attendees_vs_goal, 0)} of base goal · capacity {num(ov.target.capacity_unique)}</div></Card>
      </div>
      <div className="space-y-3">
        {s.map((x) => {
          const camps = live.campaigns.filter((c) => c.strategy_id === x.id);
          return (
            <Card key={x.id}>
              <div className="pt-3.5 flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-indigo-600">#{x.rank} · {x.id}</span>
                <h3 className="font-semibold">{x.name}</h3>
                <Badge tone={DEC[x.decision] || 'slate'}>{x.decision}</Badge>
                <span className="text-xs text-slate-500">RICE score {x.score} · budget {inr(x.budget)} · +{num(x.incremental_attendees)} attendees base / +{num(x.incremental_attendees_stretch)} stretch · confidence {x.confidence} · effort {x.effort} person-weeks</span>
                <div className="flex-1" />
                {camps.map((c) => <Link key={c.id} to={`/campaigns/${c.id}`} className="flex items-center gap-1 text-xs text-indigo-600">{c.id} <HealthBadge v={c.health.verdict} /></Link>)}
              </div>
              <div className="grid lg:grid-cols-3 gap-3 mt-2 text-xs">
                <div><div className="font-medium text-slate-500">Concept</div><p className="text-slate-700">{x.concept}</p><div className="font-medium text-slate-500 mt-1.5">Why it works</div><p className="text-slate-700">{x.why}</p></div>
                <div><div className="font-medium text-slate-500">Test</div><p className="text-slate-700">{x.test}</p><div className="font-medium text-slate-500 mt-1.5">KPIs · leading indicator</div><p className="text-slate-700">{x.kpis} · <b>{x.leading}</b></p><div className="font-medium text-slate-500 mt-1.5">Risks</div><p className="text-slate-700">{x.risks}</p></div>
                <div className="grid grid-cols-2 gap-1.5">
                  {[['Success', x.success, 'bg-emerald-50'], ['Failure', x.failure, 'bg-rose-50'], ['Scale', x.scale, 'bg-emerald-50'], ['Change', x.change, 'bg-amber-50'], ['Stop', x.stop, 'bg-rose-50'], ['Owner / timeline', `${x.owner} · ${x.timeline}`, 'bg-slate-50']].map(([k, v, bg]) => (
                    <div key={k} className={`rounded p-1.5 ${bg}`}><div className="font-medium text-slate-500">{k}</div><div className="text-slate-700">{v}</div></div>
                  ))}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

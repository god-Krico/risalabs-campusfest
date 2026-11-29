import React from 'react';
import { Link } from 'react-router-dom';
import { Users, UserPlus, Wallet, IndianRupee, CalendarClock, ListChecks, AlertTriangle } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, Legend, CartesianGrid, BarChart, Cell } from 'recharts';
import { useApp, useData } from '../App.jsx';
import { qs, inr, num, pct, short } from '../api.js';
import { Card, KPI, HealthBadge, Spinner, ErrorBox, Badge } from '../components/ui.jsx';

const C = { indigo: '#121212', sky: '#6d6c66', emerald: '#d9480f', amber: '#a3a198', rose: '#d9480f', slate: '#c9c7bd', violet: '#6b5b2e' };
const HCOL = { scale: '#1f7a3a', on_track: '#121212', change: '#c9a227', stop: '#d9480f', insufficient_data: '#c9c7bd', not_started: '#c9c7bd', stopped: '#a3a198', paused: '#a3a198' };

export function Funnel({ stages, walkIns }) {
  const max = Math.max(...stages.map((s) => s.value || 0), 1);
  return (
    <div className="space-y-1.5">
      {stages.map((s, i) => (
        <div key={s.key} className="grid grid-cols-[130px_1fr_70px] items-center gap-2 text-xs">
          <div className="text-slate-600 truncate" title={s.label}>{s.label}</div>
          <div className="h-6 bg-slate-50 rounded relative">
            <div className={`h-6 rounded ${s.kind === 'anonymous' ? 'bg-slate-300' : s.kind === 'projection' ? 'bg-violet-300 bg-[repeating-linear-gradient(45deg,transparent,transparent_4px,rgba(255,255,255,.4)_4px,rgba(255,255,255,.4)_8px)]' : 'bg-indigo-500'}`}
              style={{ width: `${Math.max(1.5, Math.sqrt((s.value || 0) / max) * 100)}%` }} />
            <span className="absolute left-2 top-1 text-[11px] font-semibold text-slate-800">{num(s.value)}</span>
          </div>
          <div className="text-right text-slate-500">{i ? pct(s.conv_from_prev) : ''}</div>
        </div>
      ))}
      <div className="flex gap-3 pt-1 text-[11px] text-slate-400">
        <span className="flex items-center gap-1"><span className="h-2 w-3 rounded bg-slate-300" />anonymous events</span>
        <span className="flex items-center gap-1"><span className="h-2 w-3 rounded bg-indigo-500" />distinct people</span>
        <span className="flex items-center gap-1"><span className="h-2 w-3 rounded bg-violet-300" />projection</span>
        <span>bar width √-scaled · % = conversion from previous stage</span>
      </div>
      {walkIns ? <div className="text-[11px] text-slate-500">+ {num(walkIns)} unattributed walk-in visitors (no registration)</div> : null}
    </div>
  );
}

export default function Dashboard() {
  const { edition, asOf } = useApp();
  const q = qs({ edition, as_of: asOf });
  const ov = useData(`/api/overview${q}`);
  const fu = useData(`/api/funnel${q}`);
  const tr = useData(`/api/trend${qs({ edition, as_of: asOf, granularity: 'week' })}`);
  if (ov.error) return <ErrorBox error={ov.error} />;
  if (!ov.data) return <Spinner />;
  const o = ov.data, t = o.target, x = o.totals, p = o.progress;
  const started = o.event_started;
  const live = edition === 'AMD27';
  const att = started ? x.attendees : x.projected_attendees;
  const camps = o.campaigns;
  const attention = camps.filter((c) => ['stop', 'change'].includes(c.health.verdict));

  const campChart = camps.filter((c) => (live ? c.target_attendees : c.attendees) != null).map((c) => ({
    name: c.id, full: c.name,
    target: live ? (c.strategy_id === 'S4' ? 0 : c.target_attendees) : null,
    value: live ? c.projected_attendees || 0 : c.attendees,
    cost: live ? c.projected_cost_per_attendee : c.cost_per_attendee, verdict: c.health.verdict,
  }));
  const budgetChart = camps.map((c) => ({ name: c.id, full: c.name, budget: c.budget_inr, spend: c.spend_inr }));

  return (
    <div className="space-y-4 max-w-[1400px]">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{o.edition.name}</h1>
          <p className="text-sm text-slate-500">
            {live ? `Event 20–21 Feb 2027 · data through ${o.as_of} · ${p.days_to_event} days to go` : `Event 12–13 Apr 2025 · snapshot ${o.as_of}`} · target version <b>{t.target_version}</b>
          </p>
        </div>
        {live && <Badge tone="violet">All Ahmedabad 2027 activity is simulated for demonstration</Badge>}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <KPI icon={Users} label={started ? 'Verified attendees' : 'Projected attendees'} value={att == null ? '—' : num(att)}
          sub={<>goal {num(t.attendee_goal)}{t.stretch_attendee_goal ? ` · stretch ${num(t.stretch_attendee_goal)}` : ''} · <b>{pct(p.attendees_vs_goal, 0)}</b></>}
          progress={p.attendees_vs_goal} tone={p.attendees_vs_goal >= 1 ? 'green' : p.attendees_vs_goal >= 0.9 ? 'amber' : 'red'}
          foot={started ? `${num(x.attendees_attributed)} attributed + ${num(x.walk_ins)} walk-ins` : att == null ? 'no planned show rates in this snapshot' : `incl. +${num(x.projected_show_up_uplift)} show-up uplift & ${pct(x.walkin_ratio_assumed)} walk-ins`} />
        <KPI icon={UserPlus} label="Registrations" value={num(x.registrations)}
          sub={<>goal {num(t.registration_goal)} · {pct(p.registrations_vs_goal, 0)}{!started && x.projected_registrations != null ? <> · proj. <b>{num(x.projected_registrations)}</b></> : null}</>}
          progress={p.registrations_vs_goal} marker={!started && live ? null : null} foot={started ? `show rate ${pct(x.show_rate)} (reg → verified)` : `blended cost/reg ${inr(x.cost_per_reg)}`} />
        <KPI icon={Wallet} label="Spend vs budget" value={inr(x.spend_inr)} sub={<>of {inr(x.budget_inr)} · {pct(p.budget_used, 0)} used</>} progress={p.budget_used}
          tone={p.budget_used > 1 ? 'red' : 'indigo'} foot={live ? `unallocated contingency ${inr(x.unallocated_budget)}` : 'dataset has no per-campaign budgets'} />
        <KPI icon={IndianRupee} label={started ? 'Cost per verified attendee' : 'Cost per registration'} value={inr(started ? x.cost_per_attendee : x.cost_per_reg)}
          sub={started ? `${inr(x.spend_inr)} / ${num(x.attendees)}` : `${inr(x.spend_inr)} / ${num(x.registrations)}`}
          foot={!started && att ? `full budget / projected attendees = ${inr(Math.round(x.budget_inr / att))}` : started ? `cost/reg ${inr(x.cost_per_reg)}` : null} />
        <KPI icon={CalendarClock} label={live ? 'Capacity headroom' : 'Identified people'} value={live ? num(p.capacity_headroom) : num(x.identified)}
          sub={live ? `cap ${num(t.capacity_unique)} unique (${num(t.daily_entry_cap)}/day)` : `goal ${num(t.identified_goal)} · ${pct(p.identified_vs_goal, 0)}`}
          progress={live ? (att || 0) / (t.capacity_unique || 1) : p.identified_vs_goal} tone={live && att / t.capacity_unique > 0.9 ? 'red' : 'indigo'} />
        <KPI icon={ListChecks} label="Execution" value={`${num(o.tasks.open || 0)} open`} sub={<><span className={o.tasks.overdue ? 'text-rose-600 font-medium' : ''}>{num(o.tasks.overdue || 0)} overdue</span> · {num(o.tasks.ai || 0)} from AI</>}
          foot={<Link to="/tasks" className="text-indigo-600">Open task board →</Link>} />
      </div>

      <div className="grid lg:grid-cols-5 gap-4">
        <Card className="lg:col-span-2" title="Growth funnel" subtitle={live ? 'Reach → registrations → projected attendees' : 'Reach → identified → registered → confirmed → verified attendance'}>
          {fu.data ? <Funnel stages={fu.data.stages} walkIns={fu.data.walk_ins_unattributed} /> : <Spinner />}
        </Card>
        <Card className="lg:col-span-3" title="Weekly registrations & cost per registration" subtitle="Bars: registrations per week · line: cumulative · dashed: cost/registration">
          <div className="h-64">
            {tr.data && (
              <ResponsiveContainer>
                <ComposedChart data={tr.data.series} margin={{ top: 5, right: 5, left: -10, bottom: 0 }}>
                  <CartesianGrid stroke="#ecebe4" vertical={false} />
                  <XAxis dataKey="period" tick={{ fontSize: 10 }} tickFormatter={(v) => v.slice(5)} />
                  <YAxis yAxisId="l" tick={{ fontSize: 10 }} />
                  <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 10 }} tickFormatter={short} />
                  <YAxis yAxisId="c" hide domain={[0, 'dataMax']} />
                  <Tooltip formatter={(v, n) => (n === 'Cost/reg' ? inr(v) : num(v))} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar yAxisId="l" dataKey="registrations" name="Registrations" fill={C.indigo} radius={[3, 3, 0, 0]} />
                  <Line yAxisId="r" dataKey="cum_registrations" name="Cumulative" stroke={C.emerald} dot={false} strokeWidth={2} />
                  <Line yAxisId="c" dataKey="cost_per_reg" name="Cost/reg" stroke={C.amber} dot={false} strokeDasharray="4 3" />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title={live ? 'Projected vs target attendees by campaign' : 'Verified attendees & cost per attendee by campaign'} subtitle={live ? 'Projection = pace on 2025 curve, capped by remaining budget, × planned show rate' : 'Colour = health verdict'}>
          <div className="h-60">
            <ResponsiveContainer>
              <BarChart data={campChart} margin={{ top: 5, right: 5, left: -10, bottom: 0 }}>
                <CartesianGrid stroke="#ecebe4" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip labelFormatter={(l, pl) => pl?.[0]?.payload.full || l} formatter={(v, n) => num(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {live && <Bar dataKey="target" name="Target attendees" fill="#e2e8f0" radius={[3, 3, 0, 0]} />}
                <Bar dataKey="value" name={live ? 'Projected attendees' : 'Verified attendees'} radius={[3, 3, 0, 0]}>
                  {campChart.map((d) => <Cell key={d.name} fill={HCOL[d.verdict] || C.indigo} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Budget utilisation" subtitle={live ? 'Budget vs spend to date per campaign' : 'Spend per campaign (no per-campaign budget in dataset)'}>
          <div className="h-60">
            <ResponsiveContainer>
              <BarChart data={budgetChart} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#ecebe4" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={short} />
                <Tooltip labelFormatter={(l, pl) => pl?.[0]?.payload.full || l} formatter={(v) => inr(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {live && <Bar dataKey="budget" name="Budget" fill="#e2e8f0" radius={[3, 3, 0, 0]} />}
                <Bar dataKey="spend" name="Spend" fill={C.indigo} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {attention.length > 0 && (
        <Card title={<span className="flex items-center gap-1.5"><AlertTriangle size={15} className="text-amber-500" /> Needs attention</span>} subtitle="Threshold breaches from the Slide 3 guardrails (live-computed)">
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
            {attention.map((c) => (
              <Link key={c.id} to={`/campaigns/${c.id}`} className="rounded-lg border border-slate-200 p-3 hover:border-indigo-300">
                <div className="flex items-center justify-between"><span className="font-medium text-sm">{c.name}</span><HealthBadge v={c.health.verdict} /></div>
                <ul className="mt-1 text-xs text-slate-600 list-disc pl-4">{c.health.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
              </Link>
            ))}
          </div>
        </Card>
      )}

      <Card title="Campaign performance" subtitle="Click a campaign for details, metrics log and tasks" pad={false}>
        <div className="overflow-x-auto scroll-thin">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 border-y border-slate-100">
              <tr>{['Campaign', 'Health', 'Owner', 'Spend', live ? 'Budget used' : 'Identified', 'Registrations', live ? 'Pace vs 2025 curve' : 'Show rate', 'Cost/reg', live ? 'Proj. cost/attendee' : 'Cost/attendee', live ? 'Proj. attendees' : 'Attendees'].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr>
            </thead>
            <tbody>
              {camps.map((c) => (
                <tr key={c.id} className="border-b border-slate-50 hover:bg-slate-50/70">
                  <td className="px-3 py-2"><Link to={`/campaigns/${c.id}`} className="font-medium text-slate-800 hover:text-indigo-600">{c.name}</Link><div className="text-[10px] text-slate-400">{c.id} · {c.channel}{c.strategy_id ? ` · ${c.strategy_id}` : ''}</div></td>
                  <td className="px-3 py-2"><HealthBadge v={c.health.verdict} /></td>
                  <td className="px-3 py-2 whitespace-nowrap">{c.owner_name}</td>
                  <td className="px-3 py-2">{inr(c.spend_inr)}</td>
                  <td className="px-3 py-2">{live ? pct(c.budget_used_pct, 0) : num(c.identified)}</td>
                  <td className="px-3 py-2">{num(c.registrations)}{live && c.target_registrations ? <span className="text-slate-400"> / {num(c.target_registrations)}</span> : null}</td>
                  <td className="px-3 py-2">{live ? (c.pace_index != null ? <span className={c.pace_index < 0.8 ? 'text-rose-600 font-medium' : ''}>{pct(c.pace_index, 0)}</span> : '—') : pct(c.show_rate)}</td>
                  <td className="px-3 py-2">{inr(c.cost_per_reg)}</td>
                  <td className="px-3 py-2">{inr(live ? c.projected_cost_per_attendee : c.cost_per_attendee)}</td>
                  <td className="px-3 py-2 font-medium">{num(live ? c.projected_attendees : c.attendees)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

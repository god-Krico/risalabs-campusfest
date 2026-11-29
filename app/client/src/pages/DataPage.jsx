import React from 'react';
import { useData } from '../App.jsx';
import { num } from '../api.js';
import { Card, SourceBadge, Spinner } from '../components/ui.jsx';

export default function DataPage() {
  const imp = useData('/api/import-log').data;
  const att = useData('/api/attendance-detail').data;
  const act = useData('/api/activity?limit=40').data;
  if (!imp || !att || !act) return <Spinner />;
  return (
    <div className="space-y-4 max-w-[1200px]">
      <div>
        <h1 className="text-xl font-semibold">Data & provenance</h1>
        <p className="text-sm text-slate-500">Where every number comes from, what was cleaned, and what changed.</p>
      </div>
      <Card title="Record sources">
        <div className="grid md:grid-cols-2 gap-3 text-sm">
          <div className="flex gap-2"><SourceBadge s="original" /><span>Imported verbatim from <i>Attendee Dataset.xlsx</i> (CampusFest 2025, fictional). The workbook itself is never modified.</span></div>
          <div className="flex gap-2"><SourceBadge s="simulated" /><span>Generated for the Ahmedabad 2027 plan by <code>app/db/gen_seed.py</code> (seed 2027) from the growth model. Not real activity.</span></div>
          <div className="flex gap-2"><SourceBadge s="user" /><span>Created or logged in this app.</span></div>
          <div className="flex gap-2"><SourceBadge s="original_edited" /><span>An original row edited in the app (logged below; “Reset demo data” restores it).</span></div>
        </div>
      </Card>
      <Card title="Import & de-duplication log" subtitle="Exact import-retry copies are removed by stable ID, as the dataset Read-me instructs" pad={false}>
        <table className="w-full text-xs"><thead className="bg-slate-50 text-slate-500"><tr>{['Table', 'Rows in source', 'Imported', 'Duplicates skipped'].map((h) => <th key={h} className="text-left px-4 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{imp.map((r) => <tr key={r.table_name} className="border-t border-slate-50"><td className="px-4 py-1.5">{r.table_name}</td><td className="px-4">{num(r.rows_in_source)}</td><td className="px-4">{num(r.rows_imported)}</td><td className="px-4">{num(r.duplicates_skipped)}</td></tr>)}</tbody></table>
      </Card>
      <Card title="2025 attendance definition" subtitle="Verified attendee = distinct EXTERNAL person with an admitted + verified check-in">
        <div className="grid md:grid-cols-2 gap-4 text-sm">
          <ul className="list-disc pl-5 space-y-0.5">
            <li>Unique verified external visitors: <b>{num(att.unique_verified_external_visitors)}</b></li>
            <li>One day: {num(att.one_day)} · both days: {num(att.both_days)}</li>
            {att.by_day.map((d) => <li key={d.day}>{d.day}: {num(d.visitors)} visitors</li>)}
            <li>Confirmed registrants who never attended: {num(att.no_show_confirmed)}</li>
          </ul>
          <div>
            <div className="text-xs font-medium text-slate-500 mb-1">Excluded check-in records</div>
            <table className="w-full text-xs"><tbody>{att.excluded_records.map((r, i) => <tr key={i} className="border-t border-slate-50"><td className="py-1">{r.person_type}</td><td>{r.result}</td><td>{r.verification}</td><td className="text-right">{r.records} rows</td></tr>)}</tbody></table>
          </div>
        </div>
      </Card>
      <Card title="Activity log" subtitle="Every create / update / delete and AI-approved task" pad={false}>
        <div className="max-h-96 overflow-auto scroll-thin">
          <table className="w-full text-xs"><tbody>{act.map((a) => <tr key={a.id} className="border-t border-slate-50"><td className="px-4 py-1.5 whitespace-nowrap text-slate-400">{a.at.replace('T', ' ')}</td><td className="px-2">{a.actor}</td><td className="px-2">{a.action}</td><td className="px-2">{a.entity} {a.entity_id}</td><td className="px-2 text-slate-500">{String(a.detail || '').slice(0, 180)}</td></tr>)}</tbody></table>
        </div>
      </Card>
    </div>
  );
}

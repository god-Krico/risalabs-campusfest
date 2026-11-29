"""
Generates the Growth Center seed files (run from repo root):
    python3 app/db/gen_seed.py

  app/db/seed/original_2025.json   - verbatim export of every row of the ORIGINAL attendee workbook
                                     (duplicates kept; the Node importer de-duplicates by stable ID and logs it)
  app/db/seed/simulated_2027.json  - CLEARLY SIMULATED live-campaign data for CampusFest Ahmedabad 2027,
                                     generated deterministically (seed 2027) from model/model.json targets.
The original .xlsx is only read, never written.
"""
import json, os, math
import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
XLSX = os.path.join(ROOT, "Datasets-20261128T051026Z-1-001", "Datasets", "Attendee Dataset.xlsx")
OUT = os.path.join(ROOT, "app", "db", "seed")
os.makedirs(OUT, exist_ok=True)
MODEL = json.load(open(os.path.join(ROOT, "model", "model.json")))

def iso(v):
    if isinstance(v, pd.Timestamp):
        return v.strftime("%Y-%m-%dT%H:%M:%S") if (v.hour or v.minute or v.second) else v.strftime("%Y-%m-%d")
    if isinstance(v, float) and math.isnan(v):
        return None
    if isinstance(v, (np.integer,)): return int(v)
    if isinstance(v, (np.floating,)): return float(v)
    if isinstance(v, (np.bool_,)): return bool(v)
    return v

# ---------------------------------------------------------------- original
x = pd.ExcelFile(XLSX)
orig = {}
for s in x.sheet_names:
    d = x.parse(s)
    orig[s] = [{k: iso(v) for k, v in r.items()} for r in d.to_dict("records")]
json.dump(orig, open(os.path.join(OUT, "original_2025.json"), "w"))
print("original sheets:", {k: len(v) for k, v in orig.items()})

# ---------------------------------------------------------------- simulated 2027
rng = np.random.default_rng(2027)
base = MODEL["base"]; stretch = MODEL["stretch"]
B = MODEL["baseline_2025"]["campaigns"]
ch = {c["strategy"]: c for c in base["channels"]}
DATA_END = pd.Timestamp("2026-11-28")
team = [
    dict(id="T01", name="Riya Kapoor", role="Ambassador programme lead"),
    dict(id="T02", name="Kabir Shah", role="Organic & community lead"),
    dict(id="T03", name="Meera Iyer", role="College partnerships lead"),
    dict(id="T04", name="Arjun Verma", role="Lifecycle & CRM lead"),
    dict(id="T05", name="Nisha Rao", role="Paid & creator lead"),
    dict(id="T06", name="Dev Malhotra", role="Referral & product lead"),
]
# (code, strategy, name, channel, owner, ratio-source campaign, start, sim totals to date: regs, spend, cpr drift)
spec = [
    ("L01", "S1", "College Club Squads", "college_partners", "T03", "C04", "2026-11-02", 310, 24200, 0.0,
     "Cultural, tech and sports clubs in priority colleges registering as squads of 5+"),
    ("L02", "S2", "Verified-Attendance Referral Loop", "referrals", "T06", "C05", "2026-11-09", 66, 4300, 0.0,
     "Friends invited by registrants; reward unlocks on the friend's verified check-in"),
    ("L03", "S3", "Pay-per-Attendee Ambassadors", "ambassadors", "T01", "C01", "2026-11-02", 120, 15400, 0.1,
     "Students in non-partner colleges reached by paid-per-attendee ambassadors"),
    ("L05", "S5", "Retargeting Paid Social + Creators", "paid_social", "T05", "C02", "2026-11-02", 170, 34800, 0.6,
     "Site visitors, lookalikes of 2025 verified visitors, college meme-page creators"),
    ("L06", "BASE", "Organic Search + Community", "organic", "T02", "C06", "2026-11-02", 130, 8600, 0.0,
     "People searching for the festival and members of student community groups"),
]
camps, metrics = [], []
for code, sid, name, channel, owner, src, start, regs_td, spend_td, drift, aud in spec:
    c = ch[sid]
    days = pd.date_range(start, DATA_END)
    n = len(days)
    w = np.linspace(0.6, 1.4, n) * rng.uniform(0.75, 1.25, n)
    if code == "L01":
        w[days.get_loc(pd.Timestamp("2026-11-21"))] *= 3.0     # squad drive day (spike for trend detection)
    regs = np.floor(w / w.sum() * regs_td).astype(int)
    regs[-1] += regs_td - regs.sum()
    # cost-per-reg drift: later days cost more when drift>0 (paid fatigue)
    sw = w * np.linspace(1 - drift / 2, 1 + drift / 2, n)
    spend = np.round(sw / sw.sum() * spend_td / 100).astype(int) * 100
    spend[-1] += spend_td - spend.sum()
    r = B[src]
    for i, d in enumerate(days):
        rs = max(regs[i], int(round(regs[i] * rng.uniform(1.25, 1.45))))
        lps = int(round(rs * rng.uniform(4.5, 6.5)))
        clk = int(round(lps * rng.uniform(1.2, 1.45)))
        imp = int(round(clk / max(0.012, (0.02 if channel == "paid_social" else 0.04) * rng.uniform(0.8, 1.2))))
        metrics.append(dict(campaign_code=code, date=d.strftime("%Y-%m-%d"), impressions=imp, clicks=clk,
                            reach=int(imp * rng.uniform(0.55, 0.7)), sessions=lps, reg_starts=rs,
                            registrations=int(regs[i]), attendees=0, spend_inr=int(spend[i])))
    camps.append(dict(code=code, strategy_id=sid, name=name, channel=channel, owner_id=owner, status="active",
                      budget_inr=c["budget"], planned_start=start, planned_end="2027-02-14",
                      target_registrations=c["registrations"], expected_show_rate=c["base_show"],
                      target_attendees=c["attendees_before_uplift"], target_audience=aud,
                      objective=f"Deliver {c['registrations']:,} registrations at <= Rs {c['cost_per_reg']:.0f}/registration (model base case)"))
# Show-up engine: no acquisition; setup spend only
camps.append(dict(code="L04", strategy_id="S4", name="Show-Up Engine", channel="crm_whatsapp", owner_id="T04",
                  status="planned", budget_inr=base["show_engine_budget"], planned_start="2026-11-16",
                  planned_end="2027-02-21", target_registrations=0, expected_show_rate=None,
                  target_attendees=base["show_engine_attendees"],
                  target_audience="All registrants (reminders, QR pass, waitlist release)",
                  objective=f"Lift registration->attendance by +{base['show_uplift_pp']*100:.0f}pp (~{base['show_engine_attendees']} extra attendees)"))
metrics.append(dict(campaign_code="L04", date="2026-11-20", impressions=0, clicks=0, reach=0, sessions=0, reg_starts=0,
                    registrations=0, attendees=0, spend_inr=6000))

tasks = [
    ("L01", "Sign 30 more clubs before Dec 15", "T03", "high", "in_progress", "2026-12-15"),
    ("L01", "Design squad perk: reserved zone + fast lane", "T03", "medium", "done", "2026-11-12"),
    ("L01", "Publish weekly inter-college squad leaderboard", "T02", "medium", "todo", "2026-12-01"),
    ("L02", "Move referral CTA onto registration confirmation page", "T06", "high", "todo", "2026-12-03"),
    ("L02", "Fraud rules: one reward per verified friend, dedupe by phone", "T06", "medium", "done", "2026-11-08"),
    ("L03", "Replace ambassadors with 0 registrations after 14 days", "T01", "high", "todo", "2026-11-25"),
    ("L03", "Ambassador onboarding kit v2", "T01", "low", "done", "2026-11-05"),
    ("L04", "Get WhatsApp reminder templates approved", "T04", "high", "in_progress", "2026-12-10"),
    ("L04", "Build 10% holdout group in CRM", "T04", "medium", "todo", "2027-01-20"),
    ("L05", "Refresh creatives for retargeting ad sets", "T05", "medium", "blocked", "2026-11-26"),
    ("L06", "Festival FAQ + local-train route page for SEO", "T02", "medium", "in_progress", "2026-12-05"),
]
tasks = [dict(campaign_code=a, title=b, owner_id=c, priority=d, status=e, due_date=f) for a, b, c, d, e, f in tasks]

sim = dict(
    note="SIMULATED data for the live CampusFest Ahmedabad 2027 plan. Not real activity.",
    edition=dict(id="AMD27", name=MODEL["fest"]["name"], city="Ahmedabad", event_start=MODEL["fest"]["event_start"],
                 event_end=MODEL["fest"]["event_end"], campaign_start=MODEL["fest"]["campaign_start"], data_through="2026-11-28"),
    targets=[dict(effective_at="2026-11-01T09:00:00", target_version="Ahmedabad 2027 base plan",
                  attendee_goal=base["attendees"], stretch_attendee_goal=stretch["attendees"],
                  registration_goal=base["registrations"], identified_goal=base["identified"],
                  budget_inr=MODEL["budget"], capacity_unique=MODEL["capacity_unique"], daily_entry_cap=MODEL["daily_entry_cap"])],
    team=team, campaigns=camps, metrics=metrics, tasks=tasks,
    strategies=[{k: s[k] for k in ["id", "name", "rank", "decision", "concept", "why", "owner", "timeline", "test", "kpis",
                                   "variables", "risks", "leading", "success", "failure", "scale", "change", "stop", "action",
                                   "incremental_attendees", "incremental_attendees_stretch", "budget", "confidence", "effort", "score"]}
                for s in MODEL["strategies"]],
    walkin_ratio=MODEL["baseline_2025"]["walkin_ratio"],
)
json.dump(sim, open(os.path.join(OUT, "simulated_2027.json"), "w"), indent=1, default=lambda o: o.item())
tot = pd.DataFrame(metrics).groupby("campaign_code")[["registrations", "spend_inr"]].sum()
print(tot, tot.sum())

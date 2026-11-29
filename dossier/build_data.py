"""Builds dossier/data.js (window.CASE) from model/model.json so the interactive dossier shows exactly the
numbers in strategy.pdf, the README and the Growth Center.   python3 dossier/build_data.py"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
M = json.load(open(os.path.join(ROOT, "model", "model.json")))
B, BA, ST = M["baseline_2025"], M["base"], M["stretch"]
C = B["campaigns"]
DS = "CampusFest 2025 attendee dataset (original, de-duplicated; external people; admitted + verified check-ins)"

SOURCES = {
    "S1": ["Tier 1 / X-class status", "Wikipedia, Classification of Indian cities", "https://en.wikipedia.org/wiki/Classification_of_Indian_cities"],
    "S2": ["Gujarat University 2 lakh+ students, 235 colleges; GTU ~485 colleges", "gujaratuniversity.ac.in; Wikipedia (GTU)", "https://www.gujaratuniversity.ac.in/University/jurisdiction"],
    "S3": ["Metro 69k/day (2023) -> 1.53 lakh (May 2026); >2 lakh on regular days; 4.11 lakh over two Coldplay days; BRTS ~1.6 lakh/day", "DeshGujarat, Gujarat Samachar, ANI (2026); AMC", "https://deshgujarat.com/2026/08/14/ahmedabad-metro-ridership-touches-2-lakh-daily-mark/"],
    "S4": ["IIM-A Chaos: 16-18 Jan 2026, from 9 Jan in 2025; Uttarayan 14-15 Jan", "iima.ac.in; Incredible India", "https://www.iima.ac.in/inmedia/iim-ahmedabads-annual-cultural-fest-chaos-2026-be-held-january-16-18-bringing-three-days"],
    "S5": ["Free-event no-show: 28% median (PheedLoop), 40-60% (Nunify)", "PheedLoop Event Data Lab #05; Nunify", "https://web.pheedloop.com/blog/event-data-lab-report-5"],
    "S6": ["Ahmedabad (Amdavad) confirmed host of the 2030 Commonwealth Games, 26 Nov 2025", "Commonwealth Sport", "https://www.commonwealthsport.com/news/4408937/commonwealth-sport-confirms-amdavad-india-as-host-of-the-2030-centenary-games"],
    "D": ["CampusFest 2025 original dataset", "Attendee Dataset.xlsx (assignment pack)", None],
}

channels25 = [dict(id=k, name=v["name"], channel=v["channel"], identified=v["identified"], regs=v["registrations"],
                   confirmed=v["confirmed"], attendees=v["visitors"], spend=v["spend"], reg_rate=v["reg_rate"],
                   show=v["show_rate"], cpr=v["cost_per_reg"], cpa=v["cost_per_visitor"]) for k, v in C.items()]

def params(case):
    s = case == "stretch"
    return dict(penalty=1.10 if s else 1.30, show_uplift=0.10 if s else 0.06, clubs=100 if s else 80, per_club=27 if s else 25,
                amb=110 if s else 90, per_amb=15, paid_budget=55000 if s else 90000, paid_mult=0.85 if s else 0.90,
                org_mult=2.2 if s else 2.0, ref_mult=1.5 if s else 1.0, walk_mult=1.2 if s else 1.0,
                reach_to_reg=0.045 if s else 0.04, show_engine_budget=40000, daily_cap=M["daily_entry_cap"], budget=M["budget"])

CASE = {
    "meta": dict(product="FOOTFALL LAB", subtitle="ATTENDEE GROWTH / APM TAKE-HOME / ASHWIN MANKAR",
                 dateline="DEPARTMENT OF GROWTH · CANDIDATE ASHWIN MANKAR · RISA LABS · NOVEMBER 2026",
                 city="Ahmedabad", fest=M["fest"]["name"], dates="20-21 Feb 2027",
                 live_app="https://campusfest-growth-center-ly8o.onrender.com",
                 repo="https://github.com/god-Krico/risalabs-campusfest"),
    "sources": SOURCES, "dataset_note": DS,
    "y2025": dict(identified=B["identified_external"], regs=B["registrations"], attendees=B["verified_visitors"],
                  attributed=B["registered_visitors"], walkins=B["walk_ins"], spend=B["spend"], targets=B["targets"],
                  reg_to_visit=B["reg_to_visit"], identified_to_reg=B["identified_to_reg"], walkin_ratio=B["walkin_ratio"],
                  days_per_visitor=B["days_per_visitor"], both_days_share=B["both_days_share"], cpa=B["blended_cost_per_visitor"],
                  no_shows=B["no_shows_confirmed"], referral_ratio=B["referral_ratio"], confirmed=sum(c["confirmed"] for c in channels25),
                  funnel=[["Impressions", 1029015, "anon"], ["Clicks", 32070, "anon"], ["Landing sessions", 24645, "anon"],
                          ["Identified people (attributed)", 3500, "person"], ["Registrations", 2800, "person"],
                          ["Confirmed (latest status)", 2500, "person"], ["Verified attendees (attributed)", 1925, "person"]],
                  checkins=[["Valid: external, admitted, verified", 3250], ["Duplicate import rows", 20], ["Denied at gate", 50],
                            ["Pending / unverified", 30], ["Internal people", 20], ["Staff", 10], ["Test records", 10]],
                  channels=channels25),
    "why_city": [
        dict(t="Tier 1", d="Ahmedabad is an X-class (Tier 1) city.", p="SOURCED", s="S1"),
        dict(t="Student base", d="Gujarat University: 2 lakh+ students in 235 colleges; GTU (HQ Ahmedabad) ~485 colleges statewide, plus private universities.", p="SOURCED", s="S2"),
        dict(t="Transit to a venue", d="Metro ~1.5-2 lakh riders/day and 4.11 lakh over the two Coldplay days; BRTS ~1.6 lakh/day.", p="SOURCED", s="S3"),
        dict(t="Rising potential", d="Metro use more than doubled, 69k/day (2023) -> 1.53 lakh (May 2026); confirmed 2030 Commonwealth Games host.", p="SOURCED", s="S6"),
        dict(t="Unclaimed slot", d="Fest market still forming, unlike saturated Mumbai/Delhi: an early mover can own February.", p="ASSUMPTION", s=None),
    ],
    "calendar": [["14-15 JAN", "Uttarayan (kite festival)", "AVOID", "S4"], ["MID-JAN", "IIM-A Chaos (16-18 Jan 2026; 9 Jan 2025)", "AVOID", "S4"],
                 ["20-21 FEB", "CampusFest Ahmedabad 2027", "OURS", None], ["MARCH", "University / board exam season", "AVOID", None]],
    "segments": [dict(id=s["id"], name=s["name"], size=s["size"], priority=s["priority"], why=s["why"], basis=s["basis"]) for s in M["segments"]],
    "params": dict(base=params("base"), stretch=params("stretch")),
    "fixed": dict(show_cap=0.92, org_cost_mult=1.1, day_skew=1.15,
                  cpr={k: C[k]["cost_per_reg"] for k in C}, show={k: C[k]["show_rate"] for k in C},
                  paid_cpr_raw=(C["C02"]["spend"] + C["C03"]["spend"]) / (C["C02"]["registrations"] + C["C03"]["registrations"]),
                  paid_show=round((C["C02"]["visitors"] + C["C03"]["visitors"]) / (C["C02"]["registrations"] + C["C03"]["registrations"]), 4),
                  org_regs=C["C06"]["registrations"] + C["C07"]["registrations"],
                  org_cpr_raw=(C["C06"]["spend"] + C["C07"]["spend"]) / (C["C06"]["registrations"] + C["C07"]["registrations"]),
                  org_show=round((C["C06"]["visitors"] + C["C07"]["visitors"]) / (C["C06"]["registrations"] + C["C07"]["registrations"]), 4)),
    "model_out": {k: dict(attendees=v["attendees"], registrations=v["registrations"], spend=v["spend"], walk_ins=v["walk_ins"],
                          show_engine_attendees=v["show_engine_attendees"], cost_per_attendee=v["cost_per_attendee"], capacity=v["capacity"],
                          peak=v["peak_day_entries"], reach=v["reach"]) for k, v in (("base", BA), ("stretch", ST))},
    "contributions": M["contributions"],
    "strategies": M["strategies"], "rejected": M["rejected"],
    "plan_30_60_90": [
        dict(w="DAYS 1-30 · 2 NOV - 1 DEC", items=["Launch S1 squads, S3 ambassadors, S5 retargeting, always-on organic", "Pilot 10 clubs: squad link vs individual link",
             "S5 spend gate: stop if > Rs 180/reg after Rs 30k", "Build S4 Show-Up Engine (WhatsApp templates, 10% holdout)"]),
        dict(w="DAYS 31-60 · DEC", items=["80 clubs signed by 15 Dec", "Week-6 gate: referral k >= 0.14, stretch go / no-go",
             "Reallocate failed bets to the best 'scale' bet; release Rs 33k contingency if projection < 90% of goal"]),
        dict(w="DAYS 61-110 · JAN - 20 FEB", items=["Stay quiet around Uttarayan and Chaos (mid-Jan); referral reward push 15 Jan - 14 Feb",
             "T-7 (13 Feb): re-confirm rate = day-of forecast", "T-2: release no-reply seats to the waitlist", "20-21 Feb: event; verify check-ins"]),
    ],
    "metric_tree": dict(name="Verified external attendees", id="ns", target=BA["attendees"], p="ESTIMATE", f="registered attendees + walk-ins",
        children=[
            dict(name="Registered attendees", id="ra", target=BA["registered_attendees"], p="ESTIMATE", f="sum over channels: registrations x show rate (incl. S4 lift)",
                 children=[dict(name=f"{ch['name'].replace(' (always-on)', '')} ({ch['strategy']})", id=ch["key"], target=ch["attendees"], p="ESTIMATE",
                                f=f"{ch['registrations']:,} regs x {ch['show_rate']*100:.1f}% show",
                                children=[dict(name="Registrations", id=ch["key"] + "_r", target=ch["registrations"], p="ESTIMATE", f=f"cost/reg Rs {ch['cost_per_reg']}", children=[]),
                                          dict(name="Show rate", id=ch["key"] + "_s", target=ch["show_rate"], pct=True, p="ESTIMATE", f=f"2025 {ch['base_show']*100:.1f}% + {BA['show_uplift_pp']*100:.0f}pp S4 lift", children=[])])
                           for ch in BA["channels"]]),
            dict(name="Walk-ins", id="wi", target=BA["walk_ins"], p="ESTIMATE", f=f"{B['walkin_ratio']*100:.2f}% of registered attendees (2025 ratio)", children=[]),
        ]),
    "guardrails": [["Budget spent", "<= Rs 6,00,000", "ASSUMPTION"], ["Peak-day entries", "<= 6,000 (safe-entry cap)", "ASSUMPTION"],
                   ["Projected unique visitors", f"<= {M['capacity_unique']:,} capacity", "ESTIMATE"], ["Cost per verified attendee", f"<= Rs {BA['cost_per_attendee']:.0f} (plan)", "ESTIMATE"],
                   ["WhatsApp opt-out", "<= 8% of recipients", "ASSUMPTION"], ["Registration pace", ">= 80% of the 2025 curve", "ASSUMPTION"]],
    "replay": [
        dict(t="MEASURE", d="The dashboard recomputes funnel, pace vs the 2025 curve, budget burn and projected attendees from the database on every edit.", n="4,932 projected vs 4,977 goal"),
        dict(t="FLAG", d="Guardrail engine: L05 paid retargeting = Rs 34,800 / 170 regs = Rs 204.7/reg, above the Rs 180 stop rule after Rs 30k spent.", n="Rs 204.7 / reg"),
        dict(t="DIAGNOSE", d="AI analyst queries the DB: cost/reg +20% in the last 14 days; CTR 2.0% vs 3.9% median. Causes listed as hypotheses, not facts.", n="+20% cost drift"),
        dict(t="DECIDE", d="Simulates moving Rs 55,200 to L01 squads: +399 attendees if squads scale up, only +58 at today's pace, so it pairs the move with S1's scale task.", n="+399 / +58"),
        dict(t="EXECUTE", d="User approves the drafted task (owner, due date, evidence attached). Logged metrics then update the projection.", n="1 task, human-approved"),
    ],
    "risks": [
        dict(id="R1", t="2025 unit economics don't transfer to Ahmedabad", l=2, i=3, m="Week-4 and week-6 gates on cost/reg and pace; re-plan to base if two bets fail"),
        dict(id="R2", t="Club leaders lose momentum after sign-up (S1)", l=2, i=3, m="Squad perks, weekly leaderboard, drop clubs with 0 regs after 14 days"),
        dict(id="R3", t="Long tail of inactive ambassadors (S3)", l=3, i=2, m="Pay per verified attendee; replace inactive at day 14"),
        dict(id="R4", t="Referral fraud / cannibalising squads (S2)", l=2, i=2, m="Reward only on verified check-in; dedupe by phone"),
        dict(id="R5", t="WhatsApp template approval delay (S4)", l=2, i=2, m="Build starts 16 Nov; email fallback"),
        dict(id="R6", t="Paid CPM inflation and low-intent registrants (S5)", l=3, i=1, m="Capped at Rs 90k; Rs 180/reg stop rule"),
        dict(id="R7", t="Exam or festival clash in February", l=2, i=3, m="Date set after Uttarayan and Chaos, before March exams; confirm college calendars"),
        dict(id="R8", t="Demand exceeds safe capacity", l=1, i=3, m="Stop marketing above ~8.5k projected; waitlist + time slots"),
    ],
    "assumptions": [
        ["Marketing budget", "Rs 6,00,000", "2x the 2025 revised budget"], ["Safe entries per day", "6,000", "venue licence limit"],
        ["Scale penalty on cost/reg", "1.30 base / 1.10 stretch", "channels scaled 2-4x"], ["Show-Up Engine lift", "+6pp base / +10pp stretch, cap 92%", "575 confirmed no-shows in 2025"],
        ["Reach -> registration", "4.0% base / 4.5% stretch", "warm student targeting"], ["Segment sizes", "A 1.8 L, B 1.5 L, C 3.0 L", "colleges x avg students"],
        ["Person-week opportunity cost", "Rs 10k", "used in attendee-RICE effort"], ["Risk likelihood / impact", "1-3 scale", "my judgement"],
    ],
    "limitations": [
        "All Ahmedabad 2027 campaign activity in the Growth Center is simulated; 2027 attendance is projected, never observed.",
        "Segment sizes and several inputs are assumptions; public figures vary by source and are used as ranges.",
        "Per-ambassador activity, ad-set frequency and the T-7 re-confirm rate are not in the data yet, so those rules show 'insufficient data' in the app.",
        "Early-campaign projections rely on the 2025 pacing curve and are uncertain.",
    ],
}

out = os.path.join(ROOT, "dossier", "data.js")
with open(out, "w", encoding="utf-8") as f:
    f.write("// Generated by dossier/build_data.py from model/model.json. Edit the model, then rebuild; or edit values here directly.\n")
    f.write("window.CASE = " + json.dumps(CASE, indent=1, ensure_ascii=False) + ";\n")
print("wrote", out, os.path.getsize(out), "bytes")

"""
CampusFest Ahmedabad 2027 - Attendee Growth Model (Challenge A)

Single source of truth for every number used in strategy.pdf, README.md and the
Growth Center seed (app/db/seed). Run:  python3 model/growth_model.py

Step 1 derives 2025 baselines from the ORIGINAL dataset, applying the dataset's
own rules (dedupe exact import copies, external people only, admitted+verified
check-ins only, latest status version per registration).
Step 2 projects the Ahmedabad 2027 plan. Every planning input is labelled ASSUMPTION.
"""
import json, math, os
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XLSX = os.path.join(ROOT, "Datasets-20261128T051026Z-1-001", "Datasets", "Attendee Dataset.xlsx")

# ---------------------------------------------------------------- 1. baseline
def baseline():
    x = pd.ExcelFile(XLSX)
    S = {s: x.parse(s).drop_duplicates() for s in x.sheet_names}
    p = S["People"]
    ext = p[p.person_type == "external"]
    reg = S["Registrations"].merge(p[["person_id", "person_type"]], on="person_id")
    reg = reg[reg.person_type == "external"]
    ck = S["Check-ins"].merge(p[["person_id", "person_type"]], on="person_id")
    v = ck[(ck.result == "admitted") & (ck.verification == "verified") & (ck.person_type == "external")]
    visitors = v.person_id.unique()
    days = v.assign(d=v.occurred_at.dt.date).groupby("person_id").d.nunique()
    dm = S["Daily Marketing"]
    rh = S["Registration History"].sort_values(["registration_id", "effective_at", "history_id"])
    latest = rh.groupby("registration_id").tail(1).set_index("registration_id").status
    reg["status"] = reg.registration_id.map(latest)
    reg["visited"] = reg.person_id.isin(set(visitors))
    camps = S["Campaigns"].set_index("campaign_id")
    out = {"campaigns": {}}
    for cid, c in camps.iterrows():
        r = reg[reg.campaign_id == cid]
        spend = int(dm[dm.campaign_id == cid].marketing_spend_inr.sum())
        ident = int((ext.first_campaign_id == cid).sum())
        vis = int(r.visited.sum())
        out["campaigns"][cid] = dict(
            name=c.campaign_name, channel=c.channel, identified=ident, registrations=len(r),
            confirmed=int((r.status == "confirmed").sum()), visitors=vis, spend=spend,
            reg_rate=round(len(r) / ident, 4), show_rate=round(vis / len(r), 4),
            cost_per_reg=round(spend / len(r), 1), cost_per_visitor=round(spend / vis, 1))
    walk = int(v[v.registration_id.isna()].person_id.nunique())
    tot_reg = len(reg); attributed_vis = int(reg.visited.sum())
    spend = int(dm.marketing_spend_inr.sum())
    out.update(
        identified_external=len(ext), registrations=tot_reg, verified_visitors=len(visitors),
        registered_visitors=attributed_vis, walk_ins=walk, spend=spend,
        reg_to_visit=round(attributed_vis / tot_reg, 4),
        identified_to_reg=round(tot_reg / (len(ext) - walk), 4),
        walkin_ratio=round(walk / attributed_vis, 4),
        days_per_visitor=round(days.sum() / len(visitors), 4),
        both_days_share=round((days == 2).sum() / len(visitors), 4),
        blended_cost_per_visitor=round(spend / len(visitors), 1),
        targets=dict(visitors=2200, registrations=3200, identified=3600, budget=300000),
        no_shows_confirmed=int(((reg.status == "confirmed") & ~reg.visited).sum()),
    )
    referral_regs = out["campaigns"]["C05"]["registrations"]
    out["referral_ratio"] = round(referral_regs / (tot_reg - referral_regs), 4)
    return out

# ---------------------------------------------------------------- 2. plan
B = baseline()
C = B["campaigns"]

CITY = "Ahmedabad"
FEST = dict(name="CampusFest Ahmedabad 2027", dates="20-21 Feb 2027", campaign_start="2026-11-02",
            event_start="2027-02-20", event_end="2027-02-21")
BUDGET = 600000                       # ASSUMPTION: 2x the 2025 revised budget (Rs 3,00,000)
DAILY_ENTRY_CAP = 6000                # ASSUMPTION: venue licence / safe-entry limit per day
CAPACITY_UNIQUE = math.floor(DAILY_ENTRY_CAP * 2 / B["days_per_visitor"])   # 2 days / avg days per visitor
SCALE_PENALTY = 1.30                  # ASSUMPTION (base): cost per registration rises 30% when channels scale ~2-4x
SCALE_PENALTY_STRETCH = 1.10          # ASSUMPTION (stretch): outcome-based payouts + squad mechanics hold costs near 2025 levels

# Segment sizing (sourced ranges + assumptions; see README §3)
SEGMENTS = [
    dict(id="A", name="UG students at 90 priority colleges (<=45 min by metro/BRTS/2-wheeler)", size=180000,
         basis="ASSUMPTION 90 colleges x ~2,000 students; Gujarat University reports 2 lakh+ students in 235 colleges, GTU (HQ Ahmedabad) ~485 colleges statewide",
         priority=1, why="Highest 2025 show rates (college/peer channels 75-86%), reachable via clubs & ambassadors"),
    dict(id="B", name="Other Ahmedabad-Gandhinagar students (private universities, Gandhinagar campuses, outer colleges)", size=150000,
         basis="ASSUMPTION: rest of the twin-city student base; longer commutes", priority=2,
         why="Reachable via referrals/communities; travel time lowers show rate"),
    dict(id="C", name="Young professionals & recent grads (21-26) in Ahmedabad", size=300000,
         basis="ASSUMPTION; reached via paid social / creators", priority=3,
         why="2025 paid social & creator registrants showed up only 50% of the time"),
    dict(id="D", name="Out-of-city students (Vadodara, Surat, Rajkot)", size=None, basis="Not sized", priority=4,
         why="Rejected: 2-4 h travel + overnight stay; low show-up"),
]

def plan(case):
    s = case == "stretch"
    show_uplift = 0.10 if s else 0.06                     # Show-Up Engine, pp on every registrant
    pen = SCALE_PENALTY_STRETCH if s else SCALE_PENALTY
    ch = []
    def add(key, strategy, name, regs, cost_per_reg, show, segment, src):
        ch.append(dict(key=key, strategy=strategy, name=name, registrations=int(round(regs)),
                       budget=int(round(regs * cost_per_reg / 1000) * 1000), cost_per_reg=round(cost_per_reg, 1),
                       base_show=show, segment=segment, source=src))
    # S1 College club squads: clubs x squad registrations; cost from C04 x scale penalty
    clubs, per_club = (100, 27) if s else (80, 25)
    add("squads", "S1", "College Club Squads", clubs * per_club, C["C04"]["cost_per_reg"] * pen,
        C["C04"]["show_rate"], "A", "C04 College Partnerships 2025")
    # S3 Pay-per-attendee ambassadors: ambassadors x regs each; cost from C01 x penalty
    amb, per_amb = (110, 15) if s else (90, 15)
    add("ambassadors", "S3", "Pay-per-Attendee Ambassadors", amb * per_amb, C["C01"]["cost_per_reg"] * pen,
        C["C01"]["show_rate"], "A+B", "C01 Campus Ambassadors 2025")
    # S5 Paid social + creators restricted to retargeting/lookalikes
    paid_cpr = (C["C02"]["spend"] + C["C03"]["spend"]) / (C["C02"]["registrations"] + C["C03"]["registrations"])
    paid_cpr *= 0.85 if s else 0.90    # ASSUMPTION retargeting warm audiences is 10-15% cheaper than 2025 cold mix
    add("paid", "S5", "Retargeting Paid Social + Creators", (55000 if s else 90000) / paid_cpr, paid_cpr,
        round((C["C02"]["visitors"] + C["C03"]["visitors"]) / (C["C02"]["registrations"] + C["C03"]["registrations"]), 4),
        "B+C", "C02+C03 2025")
    # Always-on: organic search + community groups (not a bet; baseline channel)
    org_regs = C["C06"]["registrations"] + C["C07"]["registrations"]
    org_cpr = (C["C06"]["spend"] + C["C07"]["spend"]) / org_regs
    org_show = (C["C06"]["visitors"] + C["C07"]["visitors"]) / org_regs
    add("organic", "BASE", "Organic Search + Community (always-on)", org_regs * (2.2 if s else 2.0), org_cpr * 1.1,
        round(org_show, 4), "A+B", "C06+C07 2025")
    # S2 Referral loop: referred regs = ratio x all non-referral regs (2025 ratio, stretch +50%)
    non_ref = sum(c["registrations"] for c in ch)
    ratio = B["referral_ratio"] * (1.5 if s else 1.0)
    add("referrals", "S2", "Verified-Attendance Referral Loop", non_ref * ratio, C["C05"]["cost_per_reg"] * pen,
        C["C05"]["show_rate"], "A+B", "C05 Student Referrals 2025")
    for c in ch:
        c["show_rate"] = round(min(c["base_show"] + show_uplift, 0.92), 4)
        c["attendees_before_uplift"] = int(round(c["registrations"] * c["base_show"]))
        c["attendees"] = int(round(c["registrations"] * c["show_rate"]))
    show_engine_budget = 40000
    regs = sum(c["registrations"] for c in ch)
    att_pre = sum(c["attendees_before_uplift"] for c in ch)
    att_post = sum(c["attendees"] for c in ch)
    walk_ratio = B["walkin_ratio"] * (1.2 if s else 1.0)
    walk = int(round(att_post * walk_ratio))
    total = att_post + walk
    capped = min(total, CAPACITY_UNIQUE)
    spend = sum(c["budget"] for c in ch) + show_engine_budget
    contingency = BUDGET - spend
    assert contingency >= 0, f"{case} plan exceeds budget by {-contingency}"
    # reach model: registrations / reach->registration rate (ASSUMPTION 4% blended for warm student targeting)
    reach_to_reg = 0.045 if s else 0.04
    reach = int(round(regs / reach_to_reg / 1000) * 1000)
    identified = int(round(regs / B["identified_to_reg"]))
    return dict(case=case, channels=ch, show_uplift_pp=show_uplift, show_engine_budget=show_engine_budget,
                show_engine_attendees=att_post - att_pre, registrations=regs, registered_attendees=att_post,
                walk_ins=walk, attendees_uncapped=total, attendees=capped, capacity=CAPACITY_UNIQUE,
                spend=spend, contingency=contingency, cost_per_attendee=round(spend / capped, 1),
                reach=reach, reach_to_reg=reach_to_reg, identified=identified,
                blended_show=round(att_post / regs, 4), walkin_ratio=round(walk_ratio, 4),
                peak_day_entries=int(round(capped * B["days_per_visitor"] / 2 * 1.15)))

base, stretch = plan("base"), plan("stretch")

# Strategy contributions (incremental, no double counting):
#  - each registrant belongs to exactly one acquisition channel (first-touch, as in the dataset)
#  - S4 (Show-Up Engine) only counts the show-rate delta on all registrants
#  - walk-ins are a separate bucket (not credited to any strategy)
def contributions(p):
    by = {c["strategy"]: c for c in p["channels"]}
    rows = []
    for sid in ["S1", "S2", "S3", "S5"]:
        c = by[sid]
        rows.append(dict(strategy=sid, attendees=c["attendees_before_uplift"], budget=c["budget"]))
    rows.append(dict(strategy="S4", attendees=p["show_engine_attendees"], budget=p["show_engine_budget"]))
    rows.append(dict(strategy="BASE", attendees=by["BASE"]["attendees_before_uplift"], budget=by["BASE"]["budget"]))
    rows.append(dict(strategy="WALKIN", attendees=p["walk_ins"], budget=0))
    assert sum(r["attendees"] for r in rows) == p["attendees_uncapped"], "contributions must reconcile"
    return rows

# Adapted RICE ("attendee-RICE"):
#   Score = expected incremental verified attendees (= Reach x Impact, taken from the base model)
#           x Confidence / Effort,  Effort = budget (Rs lakh) + team person-weeks x 0.1
#   (ASSUMPTION: Rs 10k opportunity cost per person-week). Unit: risk-adjusted attendees per Rs 1 lakh-equivalent.
# Thresholds are for the pre-event phase; "proj. cost/attendee" = spend / (registrations x expected show rate).
STRATEGIES = [
    dict(id="S1", name="College Club Squads", rank=1, decision="DOUBLE DOWN", confidence=0.8, effort=6,
         owner="Meera Iyer", timeline="Nov 2 - Feb 14 (80 clubs signed by Dec 15)",
         concept="Recruit 80 cultural/tech/sports clubs as squad captains: group registration link (5+), squad perks (fast-lane entry, reserved zone), inter-college leaderboard.",
         why="2025 College Partnerships: best show rate (85.6%) and Rs 80.5/visitor. Groups commit each other to turning up.",
         test="Pilot 10 clubs x 2 weeks: squad link vs individual link", kpis="Clubs signed, regs/club, avg squad size, confirm rate, cost/reg",
         variables="Club sign-up rate; regs per club; squad show rate", risks="Club leaders lose interest after sign-up; exam calendars",
         leading="Regs per active club per week; % squads with >=5 members",
         success="Cost/reg <= Rs 90 and >= 8 regs/club/week by week 4", failure="Cost/reg > Rs 120 or < 4 regs/club/week",
         scale="Add 20 clubs + move contingency when cost/reg < Rs 90 for 2 weeks", change="If regs/club < 4: switch perk to free squad pass for 6th member",
         stop="Not stopped (core bet); drop individual clubs with 0 regs after 14 days", action="Reallocate from S5 first"),
    dict(id="S2", name="Verified-Attendance Referral Loop", rank=2, decision="DOUBLE DOWN", confidence=0.7, effort=3,
         owner="Dev Malhotra", timeline="Live Nov 9; reward push Jan 15 - Feb 14",
         concept="Every registrant gets a personal link; the reward (merch, priority entry) unlocks only when the friend is check-in VERIFIED, not on sign-up.",
         why="2025 referrals were cheapest (Rs 69/visitor, 78.6% show). Paying on attendance removes fake sign-ups.",
         test="A/B: reward on registration vs reward on verified attendance (50/50 by registrant)", kpis="Share rate, referred regs per registrant (k), referred confirm rate",
         variables="Share rate x friend conversion (k-factor)", risks="Reward fraud; cannibalising squads (same friends)",
         leading="k = referred regs / non-referral regs (2025: 0.143)",
         success="k >= 0.14 by week 6", failure="k < 0.08 by week 6",
         scale="k >= 0.18: raise reward tier, add 'bring 3' badge", change="0.08 <= k < 0.14: change reward or move CTA to the confirmation page",
         stop="k < 0.05 after Rs 25k spent", action="Dedupe referred people already in a squad (first touch wins)"),
    dict(id="S3", name="Pay-per-Attendee Ambassadors", rank=3, decision="TEST, THEN SCALE", confidence=0.6, effort=5,
         owner="Riya Kapoor", timeline="Recruit Oct; active Nov 2 - Feb 14",
         concept="90 ambassadors in non-partner colleges: small stipend + payout per VERIFIED attendee from their code; tiered leaderboard.",
         why="2025 ambassadors: 520 regs at 75% show but Rs 107.7/visitor. Outcome-based pay should lift show rate and cut wasted effort.",
         test="Matched colleges: flat stipend vs per-attendee payout", kpis="% active ambassadors, regs/ambassador, cost/reg, proj. cost/attendee",
         variables="Active-ambassador share; regs per ambassador", risks="Long tail of inactive ambassadors; overlap with squads in same college",
         leading="% ambassadors with >= 3 regs in last 7 days",
         success=">= 60% active and cost/reg <= Rs 105", failure="< 35% active or cost/reg > Rs 150",
         scale="Recruit +20 in top-yield colleges", change="Replace inactive ambassadors after 14 days; shift payout to attendance",
         stop="Cost/reg > Rs 150 for 3 weeks", action="Never place an ambassador where a squad club already operates"),
    dict(id="S4", name="Show-Up Engine", rank=4, decision="RUN LEAN (cross-cutting)", confidence=0.6, effort=4,
         owner="Arjun Verma", timeline="Build Nov 16 - Jan 31; run Feb 13-21",
         concept="WhatsApp reminders T-7/T-1/T-0, wallet QR pass, nearest metro/BRTS stop + parking info, re-confirm tap, auto-release of no-reply seats to the waitlist, day-2 re-invite.",
         why="2025: 575 confirmed registrants never came, 88 waitlisted never got in; 31% of registrants were lost after sign-up.",
         test="10% holdout gets email-only reminders; compare verified show rate", kpis="Delivery/read rate, re-confirm rate, show rate vs holdout",
         variables="Re-confirm rate at T-7; show rate lift vs holdout", risks="WhatsApp template approval; message fatigue -> opt-outs",
         leading="T-7 re-confirm rate (re-confirmers are the likely attendees)",
         success="Re-confirm >= 70%; lift >= +6pp vs holdout", failure="Re-confirm < 50% or lift < +2pp",
         scale="Lift >= +6pp: release waitlist seats at T-2 by expected no-shows", change="Re-confirm < 60%: add T-3 call by squad captain/ambassador",
         stop="Opt-out > 8% of recipients", action="Use re-confirm count as the day-of capacity forecast"),
    dict(id="S5", name="Retargeting-only Paid Social + Creators", rank=5, decision="DEPRIORITIZE (capped)", confidence=0.5, effort=2,
         owner="Nisha Rao", timeline="Nov 2 - Feb 14, weekly budget gates",
         concept="No cold prospecting: retarget site visitors, lookalikes of verified 2025 visitors; creators only via college meme/club pages.",
         why="2025 paid social + creators: Rs 274-337/visitor at 50% show (3-4x peer channels). Kept small only to reach segment C.",
         test="Weekly audience split; kill any ad set > Rs 180/reg after Rs 10k", kpis="CTR, cost/reg, form completion, proj. cost/attendee",
         variables="Cost/reg and show rate of paid registrants", risks="Low-intent registrants; CPMs rise in festive season",
         leading="Cost/reg and registration-start -> complete ratio",
         success="Cost/reg <= Rs 135", failure="Cost/reg > Rs 180",
         scale="Never above Rs 90k total", change="Rs 135-180: refresh creative/audience once",
         stop="> Rs 180/reg after Rs 30k spent -> move remaining budget to S1", action="First source of reallocation"),
]
CONTRIB = {r["strategy"]: r for r in contributions(base)}
CONTRIB_S = {r["strategy"]: r for r in contributions(stretch)}
for st in STRATEGIES:
    r = CONTRIB[st["id"]]
    st["incremental_attendees"] = r["attendees"]
    st["incremental_attendees_stretch"] = CONTRIB_S[st["id"]]["attendees"]
    st["budget"] = r["budget"]
    st["effort_cost_lakh"] = round(r["budget"] / 1e5 + st["effort"] * 0.1, 2)
    st["score"] = round(r["attendees"] * st["confidence"] / st["effort_cost_lakh"])
    st["attendees_per_lakh"] = round(r["attendees"] / (r["budget"] / 1e5))
assert [x["id"] for x in sorted(STRATEGIES, key=lambda x: -x["score"])] == ["S1", "S2", "S3", "S4", "S5"], "rank must follow score"
REJECTED = [
    dict(name="Celebrity headliner as the growth lever", why="Rs 10L+ outside marketing budget; spikes demand beyond the 6,000/day safe-entry cap, and IIM-A's Chaos already owns the celebrity-night slot in mid-January."),
    dict(name="Cold, broad paid social at 2025 economics", why="Rs 274/visitor vs Rs 69-108 for peer channels; every Rs 1L moved to S1/S2 yields ~2.5-3x more attendees."),
    dict(name="Out-of-city bus packages (Vadodara, Surat)", why="High cost per head, 2-4 h travel and accommodation liability, and the lowest expected show-up."),
]

model = dict(city=CITY, fest=FEST, budget=BUDGET, daily_entry_cap=DAILY_ENTRY_CAP, capacity_unique=CAPACITY_UNIQUE,
             scale_penalty=SCALE_PENALTY, baseline_2025=B, segments=SEGMENTS, base=base, stretch=stretch,
             contributions=dict(base=contributions(base), stretch=contributions(stretch)),
             strategies=STRATEGIES, rejected=REJECTED)

if __name__ == "__main__":
    with open(os.path.join(ROOT, "model", "model.json"), "w") as f:
        json.dump(model, f, indent=2, default=str)
    for p in (base, stretch):
        print(f"\n== {p['case'].upper()}  reach {p['reach']:,}  regs {p['registrations']:,}  attendees {p['attendees']:,} (uncapped {p['attendees_uncapped']:,})  spend Rs {p['spend']:,}  contingency {p['contingency']:,}  CPA {p['cost_per_attendee']}")
        for c in p["channels"]:
            print(f"  {c['strategy']:5} {c['name'][:36]:36} regs {c['registrations']:5}  Rs{c['budget']:>7,}  cpr {c['cost_per_reg']:6}  show {c['base_show']:.3f}->{c['show_rate']:.3f}  att {c['attendees']}")
        print("  show engine +", p["show_engine_attendees"], " walk-ins", p["walk_ins"], " peak day entries", p["peak_day_entries"])
    print("capacity", CAPACITY_UNIQUE, "2025:", {k: B[k] for k in ['verified_visitors', 'registrations', 'spend', 'reg_to_visit', 'walkin_ratio', 'days_per_visitor', 'referral_ratio', 'blended_cost_per_visitor']})
    for s in STRATEGIES: print(s["id"], s["name"], "inc", s["incremental_attendees"], "/", s["incremental_attendees_stretch"], "budget", s["budget"], "score", s["score"], "per lakh", s["attendees_per_lakh"])
    print(model["contributions"])

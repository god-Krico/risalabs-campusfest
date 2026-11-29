"""Builds strategy.pdf (exactly three 16:9 slides) from model/model.json so every number reconciles
with the growth model, the README and the Growth Center seed.   python3 slides/build_slides.py"""
import json, os
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, Table, TableStyle
from reportlab.lib.styles import ParagraphStyle

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
M = json.load(open(os.path.join(ROOT, "model", "model.json")))
B, BA, ST = M["baseline_2025"], M["base"], M["stretch"]
S = {s["id"]: s for s in M["strategies"]}
W, H = 960, 540
SHORT = {"S1": "Club Squads", "S2": "Referral loop", "S3": "Ambassadors", "S4": "Show-Up Engine", "S5": "Paid retargeting"}

try:
    d = "/usr/share/fonts/truetype/crosextra/"
    pdfmetrics.registerFont(TTFont("F", d + "Carlito-Regular.ttf"))
    pdfmetrics.registerFont(TTFont("FB", d + "Carlito-Bold.ttf"))
    pdfmetrics.registerFont(TTFont("FI", d + "Carlito-Italic.ttf"))
    from reportlab.pdfbase.pdfmetrics import registerFontFamily
    registerFontFamily("F", normal="F", bold="FB", italic="FI", boldItalic="FB")
    F, FB = "F", "FB"
except Exception:  # fallback if Carlito is not installed (Helvetica lacks the rupee glyph)
    F, FB = "Helvetica", "Helvetica-Bold"
INK, MUTED, LINE = HexColor("#0f172a"), HexColor("#64748b"), HexColor("#e2e8f0")
IND, IND_L = HexColor("#4f46e5"), HexColor("#eef2ff")
GREEN, GREEN_L = HexColor("#059669"), HexColor("#ecfdf5")
AMBER, AMBER_L = HexColor("#b45309"), HexColor("#fffbeb")
RED, RED_L = HexColor("#be123c"), HexColor("#fff1f2")
SLATE_L = HexColor("#f8fafc")

def P(text, size=8, color=INK, bold=False, lead=None, align=0):
    st = ParagraphStyle("p", fontName=FB if bold else F, fontSize=size, leading=lead or size * 1.22, textColor=color, alignment=align)
    return Paragraph(text, st)

def para(c, text, x, y_top, w, size=8, color=INK, bold=False, lead=None):
    p = P(text, size, color, bold, lead)
    _, h = p.wrap(w, 1000)
    p.drawOn(c, x, y_top - h)
    return h

def box(c, x, y, w, h, fill=SLATE_L, stroke=LINE, r=6):
    c.setFillColor(fill); c.setStrokeColor(stroke); c.setLineWidth(0.6)
    c.roundRect(x, y, w, h, r, fill=1, stroke=1)

def header(c, n, title, sub):
    c.setFillColor(INK); c.rect(0, H - 46, W, 46, fill=1, stroke=0)
    c.setFillColor(IND); c.rect(0, H - 46, 6, 46, fill=1, stroke=0)
    c.setFillColor(HexColor("#a5b4fc")); c.setFont(FB, 10); c.drawString(22, H - 19, f"SLIDE {n} OF 3")
    c.setFillColor(white); c.setFont(FB, 19); c.drawString(22, H - 38, title)
    c.setFont(F, 9.5); c.setFillColor(HexColor("#cbd5e1")); c.drawRightString(W - 20, H - 19, "CampusFest Ahmedabad 2027  ·  Challenge A: Attendee Growth")
    c.drawRightString(W - 20, H - 33, sub)

def footer(c, text):
    c.setStrokeColor(LINE); c.line(20, 22, W - 20, 22)
    p = P(text, 6.3, MUTED)
    p.wrap(W - 40, 30); p.drawOn(c, 20, 6)

def table(c, data, x, y_top, widths, size=7.4, head_fill=INK, zebra=True, styles=None, pad=3):
    rows = [[cell if not isinstance(cell, str) else P(cell, size, white if r == 0 else INK, bold=(r == 0)) for cell in row] for r, row in enumerate(data)]
    t = Table(rows, colWidths=widths)
    st = [("BACKGROUND", (0, 0), (-1, 0), head_fill), ("VALIGN", (0, 0), (-1, -1), "TOP"),
          ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE), ("LEFTPADDING", (0, 0), (-1, -1), pad), ("RIGHTPADDING", (0, 0), (-1, -1), pad),
          ("TOPPADDING", (0, 0), (-1, -1), 2.2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.2)]
    if zebra:
        for r in range(1, len(rows)):
            if r % 2 == 0: st.append(("BACKGROUND", (0, r), (-1, r), SLATE_L))
    st += styles or []
    t.setStyle(TableStyle(st))
    _, h = t.wrap(sum(widths), 1000)
    t.drawOn(c, x, y_top - h)
    return h

n = lambda v: f"{v:,.0f}"
inr = lambda v: "₹" + (f"{v/1e5:.2f} L" if v >= 1e5 else f"{v:,.0f}")
pc = lambda v, d=1: f"{v*100:.{d}f}%"

# =====================================================================================  SLIDE 1
def slide1(c):
    header(c, 1, "How high can you aim?", "Ashwin Mankar  ·  Growth APM assignment, RISA Labs")
    # headline
    box(c, 20, H - 104, W - 40, 50, fill=IND_L, stroke=HexColor("#c7d2fe"))
    c.setFillColor(IND); c.setFont(FB, 9); c.drawString(32, H - 68, "TARGET")
    para(c, f"<b>{n(BA['attendees'])} verified external attendees</b> (base, {BA['attendees']/B['verified_visitors']:.1f}x the 2025 edition's {n(B['verified_visitors'])}) "
         f"and a <b>{n(ST['attendees'])} stretch</b> ({ST['attendees']/B['verified_visitors']:.1f}x) - on the same <b>₹6.0 L</b> marketing budget, inside a "
         f"<b>{n(M['capacity_unique'])}-visitor</b> safe-capacity ceiling. Cost per attendee falls from ₹{B['blended_cost_per_visitor']:.0f} (2025) to ₹{BA['cost_per_attendee']:.0f} base / ₹{ST['cost_per_attendee']:.0f} stretch "
         f"because the money moves to the channels that actually produced <i>verified check-ins</i> in 2025.", 82, H - 60, W - 115, size=10.5, lead=13.5)

    top = H - 114
    # ---- column 1: why Ahmedabad + segments
    x1, w1 = 20, 290
    c.setFillColor(INK); c.setFont(FB, 10.5); c.drawString(x1, top - 10, "Why Ahmedabad (Tier 1, X-class city [S1])")
    h = para(c, "• <b>Student base:</b> Gujarat University: 2 lakh+ students, 235 colleges [S2]; GTU (HQ Ahmedabad) ~485 colleges statewide, plus private universities in the twin city [S2].<br/>"
             "• <b>Transit to a venue:</b> metro carries ~1.5-2 lakh riders/day and moved 4.1 lakh over the two Coldplay days; BRTS ~1.6 lakh/day [S3].<br/>"
             "• <b>Clear calendar:</b> avoid IIM-A's Chaos (mid-Jan; 16-18 Jan 2026) and Uttarayan (14-15 Jan) [S4]. We pick <b>20-21 Feb 2027</b>, before Mar exams [A].<br/>"
             "• <b>Rising potential - why we bet on it:</b> metro use more than doubled, 69k/day (2023) -> 1.53 lakh (May 2026) [S3]; confirmed host of the 2030 Commonwealth Games [S6]; "
             "a growing student city whose fest market is still forming, unlike saturated Mumbai/Delhi [A] - an early mover can own the February slot. Compact twin city fits our peer channels [D].", x1, top - 16, w1, size=7.6, lead=9.6)
    y = top - 22 - h
    c.setFont(FB, 10.5); c.drawString(x1, y - 6, "Who we target (sized, prioritised)")
    seg = [["Segment", "Size", "Priority / why"],
           ["A. UG students, 90 priority colleges <=45 min", "1.8 L [A]", "<b>P1</b> - peer channels showed 75-86% show rates [D]"],
           ["B. Other Ahmedabad-Gandhinagar students", "1.5 L [A]", "<b>P2</b> - referrals/community; longer commute"],
           ["C. Young professionals 21-26", "3.0 L [A]", "<b>P3</b> - paid only; 50% show in 2025 [D]"],
           ["D. Out-of-city (Vadodara, Surat)", "-", "<b>Rejected</b> - 2-4 h travel, overnight stay"]]
    h2 = table(c, seg, x1, y - 12, [128, 40, 122], size=7)
    y = y - 12 - h2 - 4
    h3 = para(c, f"Base case needs {n(BA['registrations'])} registrations = <b>{BA['registrations']/3.3e5*100:.1f}%</b> of segments A+B, reached via "
         f"~{n(BA['reach'])} unique students (4% reach-to-registration [A]).", x1, y, w1, size=7.2, color=MUTED)
    y -= h3 + 6
    c.setFillColor(INK); c.setFont(FB, 10.5); c.drawString(x1, y - 6, "2025 baseline (original dataset) [D]")
    bl = [["Metric", "2025 target", "2025 actual", "2027 base"],
          ["Verified external attendees", n(B['targets']['visitors']), f"{n(B['verified_visitors'])} ({B['verified_visitors']/B['targets']['visitors']*100:.0f}%)", n(BA['attendees'])],
          ["Registrations", n(B['targets']['registrations']), f"{n(B['registrations'])} ({B['registrations']/B['targets']['registrations']*100:.0f}%)", n(BA['registrations'])],
          ["Marketing spend", inr(B['targets']['budget']), inr(B['spend']), "₹6.00 L"],
          ["Registration -> attendance", "-", pc(B['reg_to_visit']), pc(BA['blended_show'])]]
    table(c, bl, x1, y - 12, [110, 52, 66, 62], size=7)

    # ---- column 2: funnel
    x2, w2 = 325, 300
    c.setFillColor(INK); c.setFont(FB, 10.5); c.drawString(x2, top - 10, "Funnel: reach -> registrations -> attendees")
    c.setFont(F, 7.5); c.setFillColor(MUTED); c.drawString(x2, top - 21, "base  |  stretch     (rates from the 2025 dataset unless marked)")
    stages = [("Unique students reached", BA["reach"], ST["reach"], "4.0% / 4.5% reach -> registration [A]"),
              ("Identified (interest)", BA["identified"], ST["identified"], f"{pc(B['identified_to_reg'],0)} identified -> registered [D]"),
              ("Registrations", BA["registrations"], ST["registrations"], "channel mix below"),
              ("Attend from registration", BA["registered_attendees"], ST["registered_attendees"], f"show {pc(BA['blended_show'])} / {pc(ST['blended_show'])} vs 68.8% in 2025 [D]"),
              ("+ Walk-ins", BA["walk_ins"], ST["walk_ins"], f"{pc(B['walkin_ratio'])} of attendees in 2025 [D]"),
              ("= Verified attendees", BA["attendees"], ST["attendees"], f"cap {n(M['capacity_unique'])} unique")]
    yy = top - 34
    mx = BA["reach"]
    import math
    for i, (lab, b, s, note) in enumerate(stages):
        bw = max(6, math.sqrt(b / mx) * 118); sw = max(6, math.sqrt(s / mx) * 118)
        c.setFillColor(HexColor("#c7d2fe")); c.roundRect(x2 + 112, yy - 13, sw, 12, 2, fill=1, stroke=0)
        c.setFillColor(IND if i < 5 else GREEN); c.roundRect(x2 + 112, yy - 13, bw, 12, 2, fill=1, stroke=0)
        c.setFillColor(INK); c.setFont(FB if i == 5 else F, 7.6); c.drawString(x2, yy - 10, lab)
        c.setFont(FB, 7.6); c.drawRightString(x2 + w2, yy - 10, f"{n(b)} | {n(s)}")
        c.setFont(F, 6.4); c.setFillColor(MUTED); c.drawString(x2 + 112, yy - 21, note)
        yy -= 30
    # capacity / constraints box
    box(c, x2, 86, w2, yy - 86 - 4, fill=AMBER_L, stroke=HexColor("#fde68a"))
    para(c, f"<b>Capacity:</b> {n(M['daily_entry_cap'])} safe entries/day [A] x 2 days / {B['days_per_visitor']:.2f} days per visitor "
            f"({pc(B['both_days_share'],0)} came both days in 2025 [D]) = <b>{n(M['capacity_unique'])} unique</b>. Peak-day entries: base {n(BA['peak_day_entries'])}, stretch {n(ST['peak_day_entries'])} (incl. +15% day skew) - "
            f"the stretch uses {ST['attendees']/M['capacity_unique']*100:.0f}% of capacity, so above ~8.5k we would gate registrations, not market harder.<br/>"
            f"<b>Budget:</b> ₹{BA['spend']/1e5:.2f} L allocated + ₹{BA['contingency']/1e3:.0f}k contingency = ₹6.0 L. <b>Team:</b> 6 owners.<br/><br/>"
            f"<b>Acquisition cost:</b> ₹{BA['spend']/BA['registrations']:.0f} per registration and ₹{BA['cost_per_attendee']:.0f} per verified attendee "
            f"(2025: ₹{B['spend']/B['registrations']:.0f} and ₹{B['blended_cost_per_visitor']:.0f}). Stretch: ₹{ST['spend']/ST['registrations']:.0f} and ₹{ST['cost_per_attendee']:.0f}.<br/>"
            f"<b>Conversion assumptions:</b> reach -> registration 4.0% [A]; identified -> registered 80% [D]; channel show rates = 2025 actuals [D] "
            f"+6 pp from the Show-Up Engine [A]; walk-ins {pc(B['walkin_ratio'])} [D].", x2 + 8, yy - 10, w2 - 16, size=7.2, lead=9)

    # ---- column 3: channel build
    x3, w3 = 640, 300
    c.setFillColor(INK); c.setFont(FB, 10.5); c.drawString(x3, top - 10, "Bottom-up build (base case, no double counting)")
    rows = [["Channel (bet)", "Regs", "₹/reg", "Budget", "Show", "Attend."]]
    order = ["S1", "S3", "BASE", "S2", "S5"]
    chs = {ch["strategy"]: ch for ch in BA["channels"]}
    for sid in order:
        ch = chs[sid]
        rows.append([f"{ch['name'].replace(' (always-on)','')} <font color='#64748b'>({sid})</font>" if sid != "BASE" else "Organic + community (always-on)",
                     n(ch["registrations"]), f"{ch['cost_per_reg']:.0f}", inr(ch["budget"]), pc(ch["base_show"], 0), n(ch["attendees_before_uplift"])])
    rows.append(["Show-Up Engine (S4): +6 pp show on all regs", "-", "-", inr(BA["show_engine_budget"]), "+6pp", "+" + n(BA["show_engine_attendees"])])
    rows.append(["Walk-ins (not credited to any bet)", "-", "-", "-", "-", "+" + n(BA["walk_ins"])])
    rows.append(["<b>Total base</b>", f"<b>{n(BA['registrations'])}</b>", f"<b>{BA['spend']/BA['registrations']:.0f}</b>", f"<b>{inr(BA['spend'])}</b>", f"<b>{pc(BA['blended_show'],0)}</b>", f"<b>{n(BA['attendees'])}</b>"])
    h = table(c, rows, x3, top - 16, [112, 34, 30, 44, 32, 48], size=7, styles=[("BACKGROUND", (0, len(rows) - 1), (-1, len(rows) - 1), IND_L)])
    y3 = top - 22 - h
    h4 = para(c, "<b>How each row is built:</b> 2025 cost/registration and show rate of the matching channel [D] x a <b>1.3x scale penalty</b> on cost [A]. "
            "Squads = 80 clubs x 25 regs; ambassadors = 90 x 15; referrals = 2025 ratio of 0.143 referred regs per non-referral reg [D]. "
            "Each registrant counts once (first touch), and the Show-Up Engine is credited only with the show-rate change.", x3, y3, w3, size=7, lead=8.8)
    y3 -= h4 + 6
    box(c, x3, 86, w3, y3 - 86, fill=GREEN_L, stroke=HexColor("#a7f3d0"))
    h5 = para(c, f"<b>Stretch ({n(ST['attendees'])}) - what has to be true:</b> 100 clubs x 27 regs; cost penalty only 1.1x (outcome-based payouts); "
            f"referral ratio 0.21 (1.5x); show-up lift +10 pp; walk-ins +20%; paid social cut to ₹55k. "
            f"Same ₹6.0 L. <b>Gate:</b> stretch is declared only if week-6 signals hit every success threshold on Slide 3.", x3 + 8, y3 - 7, w3 - 16, size=7.2, lead=9)
    sc = {ch["strategy"]: ch for ch in ST["channels"]}
    srows = [["Stretch build", "Regs", "Attend.*"]] + [[sc[k]["name"].replace(" (always-on)", "") + f" <font color='#64748b'>({k})</font>", n(sc[k]["registrations"]), n(sc[k]["attendees"])] for k in ["S1", "S3", "S2", "BASE", "S5"]] + \
            [["<b>Total</b> (incl. +10 pp show-up lift and " + n(ST["walk_ins"]) + " walk-ins)", f"<b>{n(ST['registrations'])}</b>", f"<b>{n(ST['attendees'])}</b>"]]
    table(c, srows, x3 + 8, y3 - 7 - h5 - 5, [190, 42, 52], size=6.6, head_fill=GREEN, zebra=False, pad=2.5)

    # ---- bottom: why believe
    box(c, 20, 27, W - 40, 54, fill=white)
    c.setFillColor(INK); c.setFont(FB, 9); c.drawString(30, 71, "Why you should believe the number")
    para(c, f"<b>1. It is built from verified attendance, not reach.</b> 2025 (original dataset, de-duplicated, external people, admitted + verified check-ins only): "
            f"{n(B['registrations'])} registrations -> {n(B['registered_visitors'])} attended + {n(B['walk_ins'])} walk-ins = {n(B['verified_visitors'])}; ₹{B['spend']/1e5:.2f} L spent. "
            f"Peer channels cost ₹69-108 per verified attendee; paid social ₹274 and creators ₹337 [D]. "
            f"<b>2. Unit costs are penalised, not extrapolated:</b> +30% cost at scale, show rates capped at 92%. "
            f"<b>3. Show rates are conservative:</b> {pc(BA['blended_show'])} base vs 75-86% for the same channels in 2025; free-event no-show benchmarks are 28-60% [S5]. "
            f"<b>4. It is falsifiable early:</b> registrations should follow the 2025 pacing curve (12% of total by 25% of the window) - the Growth Center tracks this daily.",
         30, 67, W - 60, size=7.4, lead=9.2)
    footer(c, "[D] = computed from the original CampusFest 2025 attendee dataset. [A] = assumption. [S] = public source: [S1] Wikipedia, Classification of Indian cities (Ahmedabad = X / Tier 1); "
              "[S2] gujaratuniversity.ac.in (2 lakh+ students, 235 colleges), Wikipedia GTU (~485 colleges); [S3] DeshGujarat / Gujarat Samachar 2026 (metro 1.5-2 lakh/day), ANI/GoI (2023 avg 69k -> May 2026 1.53 lakh; Coldplay 4.11 lakh), AMC (BRTS ~1.6 lakh/day); "
              "[S4] iima.ac.in (Chaos 2026: 16-18 Jan; 2025: from 9 Jan); [S5] PheedLoop #05 (28% median free-event no-show), Nunify (40-60%); [S6] Commonwealth Sport, 26 Nov 2025 (Amdavad confirmed 2030 host). All Ahmedabad 2027 campaign data in the app is simulated.")

# =====================================================================================  SLIDE 2
def slide2(c):
    header(c, 2, "Where will you place your bets?", "Five ranked bets, one budget, no double counting")
    top = H - 58
    rows = [["#  Bet / decision", "Concept - and why it should work (evidence)", "+Attendees\nbase | stretch", "Budget · owner · timeline", "Experiment (first 2-3 weeks)", "KPIs", "Score"]]
    dec_col = {"DOUBLE DOWN": "#059669", "TEST, THEN SCALE": "#4f46e5", "RUN LEAN (cross-cutting)": "#7c3aed", "DEPRIORITIZE (capped)": "#b45309"}
    for sid in ["S1", "S2", "S3", "S4", "S5"]:
        s = {k: (v.replace('Rs ', '₹') if isinstance(v, str) else v) for k, v in S[sid].items()}
        rows.append([
            P(f"<b>{s['rank']}. {s['name']}</b><br/><font color='{dec_col[s['decision']]}'><b>{s['decision']}</b></font>", 7.4),
            P(f"{s['concept']}<br/><font color='#475569'><i>{s['why']}</i></font>", 7.6),
            P(f"<b>+{n(s['incremental_attendees'])}</b> | +{n(s['incremental_attendees_stretch'])}<br/><font color='#64748b'>{s['incremental_attendees']/BA['attendees']*100:.0f}% of base</font>", 7.4),
            P(f"<b>{inr(s['budget'])}</b> · {s['owner']}<br/>{s['timeline']}<br/><font color='#64748b'>{s['effort']} person-weeks</font>", 7.6),
            P(s["test"], 7.6), P(s["kpis"], 7.6),
            P(f"<b>{s['score']}</b><br/><font color='#64748b'>conf {s['confidence']}</font>", 7.4)])
    h = table(c, rows, 20, top, [118, 340, 62, 112, 132, 120, 36], size=7.4, pad=3.5)
    y = top - h - 8
    # left: framework + RICE table + reconciliation
    box(c, 20, 30, 300, y - 30, fill=SLATE_L)
    hh = para(c, "<b>Prioritisation: attendee-RICE</b> - Score = incremental verified attendees (Reach x Impact, from the bottom-up model) x Confidence "
            "÷ Effort, where Effort = budget (₹ lakh) + person-weeks x 0.1 (₹10k opportunity cost per person-week [A]). Ranking by risk-adjusted "
            "attendees per rupee-equivalent - not by reach - is what sends paid social to the bottom.", 28, y - 6, 284, size=7.3, lead=9)
    rt = [["Bet", "+Att.", "Conf.", "₹ L", "Wks", "Effort", "Score"]] + [[f"{k} {SHORT[k]}", n(S[k]['incremental_attendees']), f"{S[k]['confidence']}",
          f"{S[k]['budget']/1e5:.2f}", str(S[k]['effort']), f"{S[k]['effort_cost_lakh']:.2f}", f"<b>{S[k]['score']}</b>"] for k in ["S1", "S2", "S3", "S4", "S5"]]
    th = table(c, rt, 28, y - 10 - hh, [104, 34, 28, 30, 24, 30, 30], size=6.9, pad=2.5)
    contrib = {r["strategy"]: r["attendees"] for r in M["contributions"]["base"]}
    para(c, f"<b>Reconciliation (base):</b> S1 {n(contrib['S1'])} + S2 {n(contrib['S2'])} + S3 {n(contrib['S3'])} + S4 {n(contrib['S4'])} + S5 {n(contrib['S5'])} "
            f"+ always-on organic/community {n(contrib['BASE'])} + walk-ins {n(contrib['WALKIN'])} = <b>{n(BA['attendees'])}</b>. "
            f"Budget: ₹{sum(S[k]['budget'] for k in S)/1e5:.2f} L bets + ₹{chs_budget('BASE')/1e3:.0f}k always-on + ₹{BA['contingency']/1e3:.0f}k contingency = ₹6.0 L.",
         28, y - 16 - hh - th, 284, size=7.3, lead=9)
    # middle: efficiency chart + overlaps
    box(c, 330, 30, 300, y - 30, fill=SLATE_L)
    para(c, "<b>Attendees per ₹1 lakh (base model)</b>", 338, y - 6, 284, size=7.6)
    yy = y - 22
    mxa = max(S[k]["attendees_per_lakh"] for k in S)
    for k in ["S2", "S1", "S4", "S3", "S5"]:
        v = S[k]["attendees_per_lakh"]
        col = {"S1": GREEN, "S2": GREEN, "S3": IND, "S4": HexColor("#7c3aed"), "S5": AMBER}[k]
        c.setFont(F, 7); c.setFillColor(INK); c.drawString(338, yy - 7, f"{k} {SHORT[k]}")
        c.setFillColor(col); c.roundRect(448, yy - 9, v / mxa * 140, 9, 2, fill=1, stroke=0)
        c.setFillColor(INK); c.setFont(FB, 7); c.drawString(452 + v / mxa * 140, yy - 7, n(v))
        yy -= 13
    para(c, "<b>Overlaps, dependencies, risks</b><br/>"
            "• <b>Squads vs ambassadors</b> target the same students: no ambassador where a squad club operates; first touch decides credit.<br/>"
            "• <b>Referrals vs squads</b> share friends: a referred person already in a squad earns no second reward (dedupe by phone).<br/>"
            "• <b>S4 depends on S1-S3 volume</b> (it multiplies registrants) and on WhatsApp template approval - build starts Nov 16.<br/>"
            "• <b>Opportunity cost:</b> S5 is the first source of reallocation (lowest attendees per lakh).<br/>"
            "• <b>Capacity</b> is the hard ceiling: past ~8.5k projected attendees we stop marketing and open the waitlist.", 338, yy - 4, 284, size=7.7, lead=9.6)
    # right: decisions
    box(c, 640, 30, 300, y - 30, fill=white)
    para(c, "<b>Explicit bets</b>", 648, y - 6, 284, size=8.5)
    s12a = S['S1']['incremental_attendees'] + S['S2']['incremental_attendees']; s12b = S['S1']['budget'] + S['S2']['budget']
    s35a = S['S3']['incremental_attendees'] + S['S5']['incremental_attendees']; s35b = S['S3']['budget'] + S['S5']['budget']
    para(c, f"<font color='#059669'><b>Double down - S1 Squads + S2 Referral loop:</b></font> {n(s12a)} attendees ({s12a/BA['attendees']*100:.0f}% of base) at ₹{s12b/s12a:.0f} per attendee, "
            f"vs ₹{s35b/s35a:.0f} for S3 + S5. Both scale with clubs and friends, not ad spend; contingency goes here first.<br/>"
            "<font color='#4f46e5'><b>Test, then scale - S3 Ambassadors:</b></font> only with payout per verified attendee; replace inactive ones at day 14.<br/>"
            "<font color='#7c3aed'><b>Run lean - S4 Show-Up Engine:</b></font> ₹40k insurance on every registrant; proven with a 10% holdout before it is credited.<br/>"
            "<font color='#b45309'><b>Deprioritise - S5 paid:</b></font> capped at ₹90k, retargeting only, hard stop at ₹180/registration.<br/>"
            "<font color='#be123c'><b>Reject:</b></font><br/>"
            + "<br/>".join(f"• <b>{r['name']}</b> - {r['why'].replace('Rs ', '₹')}" for r in M["rejected"]), 648, y - 22, 284, size=7.8, lead=9.9)
    footer(c, "Scores: S1 573, S2 484, S3 316, S4 254, S5 154 (computed in model/growth_model.py; rank is asserted to follow score). Contributions are incremental and additive: each registrant belongs to one channel (first touch, as in the dataset), "
              "S4 counts only the show-rate delta, walk-ins are credited to no bet. All costs are INR; base case unless marked.")

def chs_budget(sid):
    return next(ch["budget"] for ch in BA["channels"] if ch["strategy"] == sid)

# =====================================================================================  SLIDE 3
def slide3(c):
    header(c, 3, "How will you know what's working?", "Leading indicators, hard thresholds, pre-agreed actions")
    top = H - 58
    rows = [["Bet", "Critical variable · biggest risk", "Leading indicator", "Success", "Failure", "Scale if", "Change if", "Stop if", "Also do"]]
    fs = 7.5
    for sid in ["S1", "S2", "S3", "S4", "S5"]:
        s = {k: (v.replace('Rs ', '₹') if isinstance(v, str) else v) for k, v in S[sid].items()}
        rows.append([P(f"<b>{sid} {SHORT[sid]}</b>", fs), P(f"{s['variables']}<br/><font color='#be123c'>Risk: {s['risks']}</font>", fs), P(s["leading"], fs),
                     P(f"<b>{s['success']}</b>", fs, GREEN), P(f"<b>{s['failure']}</b>", fs, RED), P(s["scale"], fs), P(s["change"], fs), P(s["stop"], fs), P(s["action"], fs)])
    h = table(c, rows, 20, top, [66, 150, 104, 92, 86, 108, 116, 98, 100], size=7.5, pad=3.5)
    y = top - h - 8
    # left column: cadence + cross-bet triggers
    box(c, 20, 30, 330, y - 30, fill=SLATE_L)
    hh = para(c, "<b>Decision cadence</b><br/>"
            "• <b>Daily:</b> spend, registrations and cost/reg logged per campaign; guardrail verdicts recomputed.<br/>"
            "• <b>Weekly growth review (Mon):</b> money moves only on a threshold breach; every move becomes an owned task.<br/>"
            "• <b>Gates:</b> week 2 (S5 ₹30k spend gate) · week 4 (S1 regs/club) · week 6 (S2 k-factor, stretch go/no-go) · T-7 (S4 re-confirm = day-of forecast) · T-2 (waitlist release).<br/>"
            "• <b>Pace check:</b> registrations vs the 2025 cumulative curve at the same % of the window; below 80% = change.", 28, y - 6, 314, size=7.5, lead=9.4)
    trig = [["When this happens (portfolio level)", "We do this"],
            ["Projected attendees < 90% of goal at week 6", "Release ₹33k contingency to the best 'scale' bet; add 20 clubs (S1)"],
            ["Projected attendees > 8,500 (capacity 8,864)", "Stop paid, close open registration, switch to waitlist + time slots"],
            ["Two or more bets in 'failure'", "Drop the stretch; re-plan to base with the surviving channels"],
            ["T-7 re-confirm < 50%", "Cut forecast show rate, captain/ambassador calls, release seats at T-2"],
            ["Cost/reg drifts > +20% in 14 days", "Refresh creative/offer once; if no recovery in 7 days apply Stop rule"]]
    table(c, trig, 28, y - 12 - hh, [150, 164], size=7, pad=2.8)
    # right: growth center flow
    bx = 360
    box(c, bx, 30, W - 20 - bx, y - 30, fill=IND_L, stroke=HexColor("#c7d2fe"))
    para(c, "<b>How the Growth Center turns signals into action</b> - working app; the live numbers below come from its <i>simulated</i> Ahmedabad 2027 data", bx + 8, y - 6, W - 36 - bx, size=8.2)
    steps = [("1 · Measure", "Dashboard recomputes funnel, pace vs the 2025 curve, budget burn and projected attendees from the database on every edit."),
             ("2 · Flag", "Guardrail engine applies the thresholds above: L05 paid = ₹204.7/reg (₹34,800 / 170) > ₹180 after ₹30k spent -> STOP."),
             ("3 · Diagnose", "AI analyst queries the DB: L05 cost/reg +20% in the last 14 days, CTR 2.0% vs 3.9% median. Causes shown as hypotheses."),
             ("4 · Decide", "Simulates moving ₹55,200 to L01 squads: +399 attendees if squads scale, only +58 at today's pace - so it pairs the move with S1's scale action."),
             ("5 · Execute", "User approves; the task is created with evidence, owner and due date. Metrics logged later update the projection.")]
    sw = (W - 36 - bx - 4 * 6) / 5
    sh = 96
    for i, (t, d) in enumerate(steps):
        xx = bx + 8 + i * (sw + 6)
        box(c, xx, y - 26 - sh, sw, sh, fill=white, stroke=HexColor("#c7d2fe"), r=5)
        para(c, f"<b><font color='#4f46e5'>{t}</font></b><br/>{d}", xx + 5, y - 31, sw - 10, size=7.2, lead=9)
    yb = y - 26 - sh - 8
    half = (W - 36 - bx - 10) / 2
    para(c, "<b>Dashboard views behind each decision</b><br/>"
            "• KPI cards: projected vs goal and stretch, capacity headroom, spend vs budget, open/overdue tasks.<br/>"
            "• Funnel (anonymous vs person stages), weekly registrations + cost/reg, projected vs target by campaign, budget utilisation.<br/>"
            "• 'Needs attention' list = live threshold breaches; every campaign page shows its success/failure/scale/change/stop rules.<br/>"
            "• 2025 snapshot slider rebuilds any past day (target version, latest status) without leaking later outcomes.", bx + 8, yb, half, size=7.3, lead=9.2)
    para(c, "<b>What the AI copilot will and won't do</b><br/>"
            "• Answers only from tool calls on the live DB and shows the arithmetic (e.g. ₹15,400 / 120 = ₹128.3).<br/>"
            "• Separates evidence, hypotheses and assumptions; quantifies impact and states the assumptions behind it.<br/>"
            "• Says when the data cannot answer (colleges, demographics, revenue, 2027 actual attendance).<br/>"
            "• Drafts tasks; nothing is created until a human approves. No LLM key? A labelled local analyst runs the same tools.", bx + 18 + half, yb, half, size=7.3, lead=9.2)
    footer(c, "Thresholds are the same constants the app enforces (server/analytics.js THRESHOLDS) and are shown on each campaign page. Success/failure for S2 uses k = referred registrations / non-referral registrations; "
              "the 2025 baseline is 0.143 [D]. Proj. cost/attendee = spend / (registrations x planned show rate) until check-ins exist.")

out = os.path.join(ROOT, "strategy.pdf")
c = canvas.Canvas(out, pagesize=(W, H))
c.setTitle("CampusFest Ahmedabad 2027 - Attendee Growth Strategy (Ashwin Mankar)")
c.setAuthor("Ashwin Mankar")
for fn in (slide1, slide2, slide3):
    fn(c); c.showPage()
c.save()
print("wrote", out)

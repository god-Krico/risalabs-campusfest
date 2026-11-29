# CampusFest Ahmedabad 2027: Growth Strategy and Growth Center

**RISA Labs Growth APM assignment, Challenge A (Attendee Growth).** Author: Ashwin Mankar

| Deliverable | Where |
|---|---|
| Interactive dossier, the front page of the live site (every number inspectable, live model, consistency checks, embedded AI analyst) | [`dossier/`](dossier) served at `/`. You can also double-click `dossier/index.html` offline; the analyst then needs the server. |
| Three-slide strategy | [`strategy.pdf`](strategy.pdf), built by [`slides/build_slides.py`](slides/build_slides.py) |
| Growth model (every number in the deck, README and seed comes from it) | [`model/growth_model.py`](model/growth_model.py) → [`model/model.json`](model/model.json) |
| Working product: dashboard, campaign/task management, AI Growth Analyst | [`app/`](app) (Node + Express + SQLite, React), served at `/app/` |
| Database schema and seed | [`app/db/schema.sql`](app/db/schema.sql), [`app/db/gen_seed.py`](app/db/gen_seed.py), [`app/db/seed/`](app/db/seed) |
| Environment template | [`app/.env.example`](app/.env.example) |
| Automated tests | [`app/tests/run-tests.js`](app/tests/run-tests.js) (48 checks), [`app/tests/llm-adapters.test.js`](app/tests/llm-adapters.test.js) |
| Original datasets (untouched) | `Datasets-20261128T051026Z-1-001/Datasets/*.xlsx` |

**Live submission:** **https://campusfest-growth-center-ly8o.onrender.com**  
- `/` opens the **FOOTFALL LAB** interactive dossier: the strategy as eight explorable exhibits, with the **AI Growth Analyst embedded** ([ASK THE AI] in the top bar).  
- `/app/` opens the **Growth Center**: dashboard, campaign and task management, and the same AI panel.  
- `/api/health` shows which AI provider is active.  

The app is hosted on Render's free plan, so the first load after an idle period takes 30 to 50 seconds and the demo data resets on restart.  
**Source code:** https://github.com/god-Krico/risalabs-campusfest

---

## 1. Summary

- **Target:** **4,977 verified external attendees** in the base case. That is 2.4 times the 2025 edition's 2,050. The stretch target is **6,615** (3.2 times). Both use the same **₹6.0 L** marketing budget, and both stay under a safe-capacity ceiling of **8,864 unique visitors**. Cost per verified attendee drops from ₹134 in 2025 to ₹114 (base) or ₹90 (stretch).
- **How:** the 2025 data shows that peer channels produced verified attendees at ₹69 to ₹108 each. Paid social cost ₹274 and creators ₹337. So the plan moves money into five ranked bets: College Club Squads, a referral loop that pays only on verified attendance, ambassadors paid per attendee, a Show-Up Engine, and paid retargeting capped at a small budget.
- **Product:** a working Growth Center with these parts:
  - It computes every metric from the database on demand.
  - It enforces the scale, change and stop thresholds from Slide 3.
  - It manages campaigns, metrics, tasks, owners and deadlines, and every change is saved.
  - An embedded AI analyst calls database tools to diagnose problems, explain them, recommend actions, size their impact, and draft tasks. A task is only created after a human approves it.

## 2. Choosing the challenge and the city

### Why Challenge A (attendee growth)

I read both workbooks before deciding.

| | Attendee dataset | Sponsor dataset |
|---|---|---|
| Granularity | Person-level: 3,685 people, 11,650 interactions, 2,840 registrations, 5,911 status versions, 3,390 check-ins, plus 483 daily marketing rows with spend | 180 brands, 270 contacts, 953 interactions, 58 opportunities, 230 opportunity versions |
| Outcome signal | Verified check-ins, so actual attendance can be measured | Confirmed values on a small number of deals (58 opportunities) |
| Cost data | Daily net spend per campaign | No outreach cost, so CAC cannot be computed |
| Room for experiments | Seven channels with very different unit economics (₹69 to ₹337 per attendee) | Few deals, so stage conversions are noisy |

Challenge A has a complete funnel with costs and a ground-truth outcome. That lets the deck, the dashboard and the chatbot all be quantitative and testable, which covers the most rubric weight (quantitative reasoning, experiments, dashboard, AI). It also contains deliberate data-quality traps that the analytics have to handle correctly:

- duplicate import rows
- internal, staff and test people
- denied and pending check-ins
- walk-ins
- vendor credits
- target versions that change over time
- status histories where only the latest version counts

### Why Ahmedabad

| Factor | Evidence | Type |
|---|---|---|
| Tier 1 status | Ahmedabad is an X-class (Tier 1) city under the 7th Pay Commission HRA classification | Sourced [S1] |
| Student base | Gujarat University: 2 lakh+ students in 235 colleges. GTU (headquartered in Ahmedabad) affiliates about 485 colleges statewide. Private universities add to this across Ahmedabad and Gandhinagar | Sourced [S2] |
| Transit to the venue | Metro: about 1.5 lakh riders a day on average, over 2 lakh on regular days since Aug 2026, and 4.11 lakh over the two Coldplay concert days. BRTS: about 1.6 lakh a day | Sourced [S3] |
| A clear calendar slot | **IIM Ahmedabad's Chaos runs in mid-January** (16 to 18 Jan 2026; from 9 Jan in 2025), and Uttarayan falls on 14 to 15 Jan, so the fest must avoid mid-January. We pick **20 to 21 Feb 2027**, before the March exam season | Sourced [S4] + assumption |
| **Rising potential (why we see it)** | Average daily metro ridership more than doubled, from 69,000 (2023) to 1.53 lakh (May 2026). Ahmedabad is the confirmed host of the 2030 Commonwealth Games. Its college-fest market is still forming, unlike saturated Mumbai or Delhi, so an early, well-run fest can own the February slot | Sourced [S3], [S6] + assumption |
| Fits the channels that work | A compact twin city (Ahmedabad and Gandhinagar) with a less crowded fest market than Ahmedabad or Delhi. The cheapest 2025 attendees came from clubs, referrals and peers, which need reachable campuses | 2025 dataset + assumption |

## 3. Research sources

These are the sources I used. They are web sources, and several are secondary, so the deck treats them as ranges.

- [S1] Tier 1 / X-class status: [Wikipedia, Classification of Indian cities](https://en.wikipedia.org/wiki/Classification_of_Indian_cities)
- [S2] Gujarat University (2 lakh+ students, 235 colleges): [gujaratuniversity.ac.in](https://www.gujaratuniversity.ac.in/University/jurisdiction). GTU (about 485 affiliated colleges): [Wikipedia](https://en.wikipedia.org/wiki/Gujarat_Technological_University)
- [S3] Metro ridership: [DeshGujarat, Aug 2026](https://deshgujarat.com/2026/08/14/ahmedabad-metro-ridership-touches-2-lakh-daily-mark/), [Gujarat Samachar](https://english.gujaratsamachar.com/news/ahmedabad/from-35000-to-2-lakh-daily-passengersahmedabad-metro-records-1586-crore-passengers-in-4-years-wiht-37811832505), [ANI](https://www.aninews.in/news/national/general-news/ahmedabad-metro-becoming-model-of-modern-public-transport-with-6828-km-network-and-54-stations20260610235641/). BRTS (about 1.6 lakh a day): [AMC](https://ahmedabadcity.gov.in/SP/BRTSCityTransport)
- [S4] IIM-A Chaos dates: [IIMA, Chaos 2026](https://www.iima.ac.in/inmedia/iim-ahmedabads-annual-cultural-fest-chaos-2026-be-held-january-16-18-bringing-three-days), [IIMA, Chaos 2025](https://www.iima.ac.in/inmedia/iim-ahmedabads-annual-cultural-extravaganza-chaos-2025-begin-january-9-phenomenal-line). Uttarayan 14 to 15 Jan: [Incredible India](https://www.incredibleindia.gov.in/en/festivals-and-events/gujarat/International-Kite-Festival0)
- [S5] Free-event no-show benchmarks: [PheedLoop Event Data Lab #05](https://web.pheedloop.com/blog/event-data-lab-report-5) (28% median), [Nunify](https://www.nunify.com/blogs/event-attendance-rate) (40 to 60%), [EventPlanner](https://www.eventplanner.net/news/11198_why-half-your-freeevent-registrations-wont-show-up-and-what-actually-fixes-it.html)
- [S6] 2030 Commonwealth Games host: [Commonwealth Sport, 26 Nov 2025](https://www.commonwealthsport.com/news/4408937/commonwealth-sport-confirms-amdavad-india-as-host-of-the-2030-centenary-games), [Olympics.com](https://www.olympics.com/en/news/commonwealth-games-2030-ahmedabad-india-host-city-confirmed)
- Instagram CPM in India, ₹45 to ₹400 (context for keeping paid social capped): [upGrowth](https://upgrowth.in/how-much-do-instagram-ads-cost/)
- WhatsApp reach in India, about 536 M users (DataReportal estimate), which supports a WhatsApp-first Show-Up Engine: [ChatMitra summary](https://chatmitra.com/blog/whatsapp-statistics/)

**Labels used throughout:** **[D]** means computed from the original dataset. **[S]** means a public source. **[A]** means an assumption. **Simulated** means generated data for the Ahmedabad 2027 live plan.

## 4. Original dataset and how it was processed

Source: `Attendee Dataset.xlsx`. It describes a fictional event, CampusFest 2025, held 12 to 13 Apr 2025, with records from 15 Jan to 20 Apr 2025. The workbook is never modified. `app/db/gen_seed.py` exports every row as is to `app/db/seed/original_2025.json`, and the Node importer loads that file into SQLite.

| Sheet | Rows | Key | Cleaning (as the workbook's Read-me instructs) |
|---|---|---|---|
| Event / Targets | 1 / 2 | – | Two target versions: launch plan (15 Jan) and revised plan (15 Mar). The dashboard picks the version in effect on the chosen date. |
| Campaigns | 7 | campaign_id | – |
| Daily Marketing | 483 | activity_id | **2 duplicate rows skipped.** Spend is net, including vendor credits (C03 −₹2,000, C05 −₹500). |
| People | 3,685 | person_id | Types: external 3,625, internal 40, staff 10, test 10. Only external people count. |
| Interest and Engagement | 11,650 | interaction_id | – |
| Registrations | 2,840 | registration_id | 2,800 belong to external people. |
| Registration History | 5,911 | history_id | **4 duplicates skipped.** The latest version at or before the as-of date wins. |
| Check-ins | 3,390 | event_id | **20 duplicates skipped.** Only rows with result *admitted* and verification *verified*, from external people, count as attendance. |

The import log is visible in the app under **Data & provenance**.

**Results for 2025 [D]** (computed by both `growth_model.py` with pandas and `server/analytics.js` with SQL, and the two agree):

- 3,625 identified external people
- 2,800 registrations
- 2,500 confirmed by latest status
- **2,050 unique verified external visitors**: 1,925 who registered plus 125 walk-ins. 1,325 came on one day and 725 came on both days.
- ₹2,74,000 net spend, which is **₹133.7 per verified visitor**
- 575 confirmed registrants never showed up

| ID | Campaign | Identified | Regs | Confirmed | Verified attendees | Spend ₹ | Reg rate | Show rate | ₹/reg | ₹/attendee |
|---|---|---|---|---|---|---|---|---|---|---|
| C01 | Campus Ambassadors | 600 | 520 | 480 | 390 | 42,000 | 86.7% | 75.0% | 80.8 | 107.7 |
| C02 | Paid Social | 960 | 680 | 580 | 340 | 93,000 | 70.8% | 50.0% | 136.8 | 273.5 |
| C03 | Creator Partners | 490 | 350 | 290 | 175 | 59,000 | 71.4% | 50.0% | 168.6 | 337.1 |
| C04 | College Partnerships | 500 | 450 | 420 | 385 | 31,000 | 90.0% | 85.6% | 68.9 | 80.5 |
| C05 | Student Referrals | 410 | 350 | 320 | 275 | 19,000 | 85.4% | 78.6% | 54.3 | 69.1 |
| C06 | Organic Search | 290 | 250 | 225 | 195 | 14,000 | 86.2% | 78.0% | 56.0 | 71.8 |
| C07 | Community Groups | 250 | 200 | 185 | 165 | 16,000 | 80.0% | 82.5% | 80.0 | 97.0 |

2025 against its own revised targets: visitors 2,050 of 2,200 (93%), registrations 2,800 of 3,200 (88%), identified people 3,625 of 3,600 (101%), spend ₹2.74 L of ₹3.0 L.

## 5. Quantitative model (Slide 1)

All inputs live in `model/growth_model.py`. Run `python3 model/growth_model.py` to regenerate `model/model.json`. The slides and the app seed both read from that file.

### Constraints and assumptions [A]

| Input | Value | Basis |
|---|---|---|
| Marketing budget | ₹6,00,000 | Twice the 2025 revised budget |
| Safe entries per day | 6,000 | Assumed venue licence limit |
| Days per visitor | 1.354 | From 2025: 2,775 visitor-days ÷ 2,050 visitors [D] |
| **Unique-visitor capacity** | floor(6,000 × 2 ÷ 1.354) = **8,864** | Derived |
| Scale penalty on cost per registration | 1.30 base, 1.10 stretch | Channels are scaled 2 to 4 times; outcome-based payouts in the stretch |
| Show-Up Engine lift | +6 pp base, +10 pp stretch, capped at 92% | 575 confirmed no-shows in 2025; free-event no-show benchmarks of 28 to 60% [S5] |
| Reach to registration | 4.0% base, 4.5% stretch | Warm student targeting |
| Identified to registered | 80% | 2,800 ÷ 3,500 attributed identified people [D] |
| Walk-ins | 6.49% of registered attendees (+20% in stretch) | 125 ÷ 1,925 [D] |
| Referral ratio | 0.143 referred registrations per non-referral registration (×1.5 in stretch) | 350 ÷ 2,450 [D] |

### Segments

| Segment | Size | Priority | Why |
|---|---|---|---|
| A. UG students at 90 priority colleges within 45 min | 1.8 L [A] | 1 | Peer channels showed 75 to 86% show rates |
| B. Other Ahmedabad and Gandhinagar students | 1.5 L [A] | 2 | Reachable through referrals and community groups; longer commutes |
| C. Young professionals aged 21 to 26 | 3.0 L [A] | 3 | Only reachable through paid channels, which showed 50% in 2025 |
| D. Out-of-city students (Vadodara, Surat) | – | Rejected | 2 to 4 hours of travel and an overnight stay |

The base case needs 5,632 registrations, which is **1.7% of segments A and B**.

### Bottom-up build

Each row is calculated as: registrations = volume driver × 2025 rate; budget = registrations × 2025 cost per registration × penalty; attendees = registrations × 2025 show rate.

**Base case**

| Bet | Driver | Regs | ₹/reg | Budget | Show (2025) | Attendees before lift |
|---|---|---|---|---|---|---|
| S1 College Club Squads | 80 clubs × 25 | 2,000 | 68.9×1.3 = 89.6 | 1,79,000 | 85.6% | 1,711 |
| S3 Pay-per-Attendee Ambassadors | 90 × 15 | 1,350 | 80.8×1.3 = 105.0 | 1,42,000 | 75.0% | 1,012 |
| S5 Retargeting Paid + Creators | ₹90k ÷ ₹132.8 | 678 | 147.6×0.9 = 132.8 | 90,000 | 50.0% | 339 |
| Always-on organic + community | 2 × 2025 volume | 900 | 66.7×1.1 = 73.3 | 66,000 | 80.0% | 720 |
| S2 Referral loop | 0.143 × 4,928 | 704 | 54.3×1.3 = 70.6 | 50,000 | 78.6% | 553 |
| **Subtotal** | | **5,632** | | **5,27,000** | 77.0% | **4,335** |
| S4 Show-Up Engine | +6 pp on every channel | – | – | 40,000 | – | +339 |
| Walk-ins | 6.49% × 4,674 | – | – | – | – | +303 |
| **Total** | | **5,632** | ₹101 | **5,67,000** (+₹33k contingency) | 83.0% | **4,977** |

Unit cost: ₹5,67,000 ÷ 4,977 = **₹113.9 per attendee**. Peak-day entries: 4,977 × 1.354 ÷ 2 × 1.15 (day skew) = 3,874, well under the 6,000 cap.

**Stretch case (6,615):**

- 100 clubs × 27 registrations, at a 1.10 cost penalty
- 110 ambassadors × 15
- referral ratio 0.214
- show-up lift +10 pp
- walk-ins at 7.8%
- paid cut to ₹55k
- 7,017 registrations, ₹5,94,000 spend, **₹89.8 per attendee**
- peak-day entries of 5,149, using 75% of capacity

## 6. Five growth strategies and prioritisation (Slide 2)

**Framework: attendee-RICE.** The score is incremental verified attendees (Reach × Impact, taken from the bottom-up model) × Confidence ÷ Effort. Effort is the budget in ₹ lakh plus person-weeks × 0.1, which assumes ₹10k of opportunity cost per person-week. The model asserts that the ranking follows the score.

| # | Bet | Decision | +Attendees base / stretch | Budget | Conf. | Person-weeks | Effort | Score | Attendees per ₹1 L |
|---|---|---|---|---|---|---|---|---|---|
| S1 | College Club Squads | Double down | 1,711 / 2,310 | 1,79,000 | 0.8 | 6 | 2.39 | **573** | 956 |
| S2 | Verified-Attendance Referral Loop | Double down | 553 / 973 | 50,000 | 0.7 | 3 | 0.80 | **484** | 1,106 |
| S3 | Pay-per-Attendee Ambassadors | Test, then scale | 1,012 / 1,238 | 1,42,000 | 0.6 | 5 | 1.92 | **316** | 713 |
| S4 | Show-Up Engine | Run lean (cross-cutting) | 339 / 605 | 40,000 | 0.6 | 4 | 0.80 | **254** | 848 |
| S5 | Retargeting-only Paid + Creators | Deprioritise (capped) | 339 / 219 | 90,000 | 0.5 | 2 | 1.10 | **154** | 377 |

**Reconciliation (no double counting):** 1,711 + 553 + 1,012 + 339 + 339 + 720 (always-on) + 303 (walk-ins) = **4,977**. Three rules keep the contributions additive:

- Each registrant belongs to exactly one channel (first touch, the dataset's own attribution rule).
- S4 is credited only with the change in show rate.
- Walk-ins are not credited to any bet.

**Overlaps and how they are handled:**

- Squads and ambassadors could target the same students, so no ambassador is placed in a college that has a squad club.
- Squads and referrals share friends, so a referred person who is already in a squad gets no reward (dedupe by phone).
- S4 depends on the volume from S1 to S3, and on WhatsApp template approval.

**Rejected:**

- A celebrity headliner as the growth lever: it costs ₹10 L+ outside the marketing budget, it pushes demand past the safe-entry cap, and IIM-A's Chaos already owns the celebrity-night slot in mid-January.
- Broad cold paid social at 2025 economics: ₹274 per attendee.
- Out-of-city bus packages.

The full concept, rationale, experiment, KPIs, owner and timeline for each bet are on Slide 2 and on the in-app **Strategy & guardrails** page.

## 7. Experimentation and guardrails (Slide 3)

Each bet has a leading indicator and numeric thresholds. The app enforces these in `server/analytics.js` (`THRESHOLDS`):

| Bet | Leading indicator | Success | Failure | Scale | Change | Stop |
|---|---|---|---|---|---|---|
| S1 | Registrations per active club per week | Cost/reg ≤ ₹90 and ≥ 8 regs per club per week by week 4 | > ₹120 or < 4 | +20 clubs and the contingency | Free pass for a squad's 6th member | Drop clubs with 0 registrations after 14 days |
| S2 | k = referred regs ÷ non-referral regs | k ≥ 0.14 by week 6 | k < 0.08 | k ≥ 0.18: raise the reward tier | Change the reward or move the call to action | k < 0.05 after ₹25k spent |
| S3 | % of ambassadors with ≥ 3 registrations in 7 days | ≥ 60% active and ≤ ₹105 per registration | < 35% active or > ₹150 | +20 ambassadors in the best colleges | Replace inactive ambassadors | > ₹150 for 3 weeks |
| S4 | Re-confirm rate at T-7 | ≥ 70%, and ≥ +6 pp above the holdout | < 50%, or < +2 pp | Release waitlist seats at T-2 | Calls at T-3 | Opt-outs > 8% |
| S5 | Cost per registration | ≤ ₹135 | > ₹180 | Never above ₹90k | Refresh creative once | > ₹180 after ₹30k: move the rest to S1 |

**Pace check:** registrations are compared with the 2025 cumulative registration curve at the same percentage of the campaign window. The curve is computed from the original data and stored in the `pacing_curve` table. Below 80% of expected pace means change.

## 8. Growth Center: product

### Screens

- **Dashboard.** KPI cards: actual or projected attendees against goal and stretch, registrations, spend against budget, cost per attendee or per registration, capacity headroom, and open, overdue and AI-created tasks. Below them:
  - a funnel that separates anonymous stages from person stages
  - weekly registrations with cumulative and cost-per-registration lines
  - projected against target attendees by campaign, coloured by health
  - budget utilisation
  - a "Needs attention" list of threshold breaches
  - a campaign performance table

  The 2025 view has a **snapshot date picker**. It rebuilds the dashboard for any past day using the target version in effect that day and the latest status at that time, so no later outcome leaks into the snapshot.
- **Campaigns.** Search and filter, create, edit (owner, budget, deadline, status, strategy, targets, expected show rate) and delete. Original-dataset campaigns cannot be deleted; set their status to stopped instead.
- **Campaign detail.** KPIs, health verdict with its reasons and threshold rules, funnel, weekly trend, tasks, a **daily metrics log** (add, edit or delete rows; every dashboard number recomputes from these), and change history.
- **Tasks.** Kanban board with drag-and-drop, plus filters by campaign, owner and source (AI, user, seeded). Each task has an assignee, priority, status, due date and an overdue flag. AI tasks carry their evidence and expected impact.
- **Strategy & guardrails.** The five bets with their live health from linked campaigns, and the base, stretch and projection figures.
- **Data & provenance.** Source legend, import and de-duplication log, the 2025 attendance definition with excluded records, and the full activity log.
- **AI Growth Analyst panel.** Available on every page.

### Two editions in one database

| Edition | Records | Purpose |
|---|---|---|
| `CF25`: CampusFest 2025 | **Original** (blue badge) | Historical analysis and chatbot tests on the real assignment data |
| `AMD27`: Ahmedabad 2027 live plan | **Simulated** (violet badge), generated deterministically with seed 2027 from the model's targets | Operating the plan: pacing, projections, guardrails, tasks |

**Simulated state as of 28 Nov 2026** (day 27 of 110):

| Campaign | Registrations | Spend | Note |
|---|---|---|---|
| L01 Squads | 310 | ₹24,200 | Ahead of pace; ₹78.1 per registration → **scale** |
| L02 Referrals | 66 | ₹4,300 | k = 0.090 → **change** |
| L03 Ambassadors | 120 | ₹15,400 | 72% of pace; ₹128.3 per registration → **change** |
| L05 Paid retargeting | 170 | ₹34,800 | ₹204.7 per registration after ₹30k, getting more expensive (+20% in 14 days) → **stop** |
| L06 Organic | 130 | – | On track |
| L04 Show-Up Engine | – | ₹6k setup | Insufficient data until the event |

Projection: 4,932 attendees, 99.1% of the 4,977 goal.

### How projections work (before the event)

For each campaign:

1. Pace projection = registrations ÷ the 2025 cumulative share at the same % of the window.
2. Budget cap = registrations + remaining budget ÷ marginal cost per registration, where marginal cost is the larger of the last-14-day and the cumulative cost per registration.
3. Projected registrations = the smaller of steps 1 and 2.
4. Projected attendees = projected registrations × planned show rate (the 2025 channel actual).

The edition total adds the S4 uplift (only if S4 is not stopped) and the 2025 walk-in ratio. Stopped or paused campaigns project no further registrations.

## 9. Architecture

```
React (Vite, Tailwind, Recharts)  ──HTTP/JSON──>  Express API  ──>  analytics.js (SQL, computed live)
        │  AI panel                                    │                    │
        └──── POST /api/ai/chat ──> agent.js ──> LLM (Anthropic / Gemini) with tool calling
                                         │             or local analyst (local.js)
                                         └──> tools.js ──> the same analytics + propose_task
                                                             │
                                     SQLite (sql.js, WebAssembly) ── persisted to app/data/growth.db after every write
```

- **Why this stack:** I wanted a single process with no native builds and no paid services, so it runs the same on Windows, macOS and Linux. sql.js is real SQLite compiled to WebAssembly. The whole database is about 5 MB and is written atomically to disk after each transaction.
- **No cached aggregates.** Every KPI, funnel stage, projection and health verdict is a query over the base rows. Editing a metric row, a budget or a status changes every view and every AI answer on the next request.

### Database schema (`app/db/schema.sql`)

| Table | Purpose |
|---|---|
| `editions`, `targets` | Event metadata and versioned goals (attendees, stretch, registrations, identified, budget, capacity) |
| `team_members` | Owners T01 to T06 (names and IDs from the datasets; roles assumed) |
| `strategies` | S1 to S5 with their thresholds, from the model |
| `campaigns` | Owner, strategy, status, budget, dates (deadline = `planned_end`), targets, expected show rate, `source` |
| `campaign_daily_metrics` | Impressions, clicks, reach, sessions, registration starts, registrations, attendees and spend per day. `activity_id` is the dedupe key. `source` is original, original_edited, simulated or user |
| `people`, `interactions`, `registrations`, `registration_history`, `checkins` | Original 2025 person-level records |
| `tasks` | Campaign, title, description, assignee, priority, status, due date, `created_by` (user, ai or simulated), `rationale`, `expected_impact` |
| `ai_proposals` | AI-drafted actions awaiting approval (pending, approved or rejected) and the task they produced |
| `ai_messages` | Conversation history, including context for follow-up questions |
| `activity_log` | Every create, update and delete, with before and after values |
| `import_log`, `pacing_curve` | Data provenance and the 2025 pacing curve |

## 10. Setup and running

You need **Node.js 18.18 or later**. Python is only needed to regenerate the model, the seed or the slides (pandas, openpyxl, reportlab).

```bash
cd app
npm install          # installs server + client build tools
npm start            # http://localhost:3000 (dossier) and http://localhost:3000/app/ (Growth Center); seeds app/data/growth.db on first run
```

The repo already contains a built client in `app/client/dist`. To work on the UI instead, run `npm run dev` (API on :3000, Vite on :5173), then `npm run build`.

| Command | What it does |
|---|---|
| `npm run seed` | Rebuild the database from the seed files. This wipes app changes. The **Reset demo data** link in the sidebar does the same. |
| `npm test` | 48 end-to-end checks against a temporary database |
| `npm run test:llm` | Anthropic and Gemini adapter loop against a mock API |
| `python3 model/growth_model.py && python3 app/db/gen_seed.py && python3 slides/build_slides.py` | Regenerate the model, the seed and the deck, all from the original xlsx |

### Environment variables (`app/.env.example`)

Copy the file to `app/.env`. API keys are read only on the server and are never sent to the browser.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | HTTP port |
| `DB_PATH` | `data/growth.db` | SQLite file |
| `LLM_PROVIDER` | auto | `anthropic`, `gemini` or `local`. Auto picks the first key it finds, otherwise local. |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | – / `claude-sonnet-5-5` | Claude Messages API with tool use |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | – / `gemini-2.5-flash` | Gemini function calling (Google AI Studio has a free tier) |
| `ALLOW_RESET` | true | Enables the reset endpoint |

### Hosting (Render, free)

The repo includes a Render Blueprint, [`render.yaml`](render.yaml). It builds `app/` (`npm install && npm run build`), starts it with `npm start` and checks health at `/api/health`.

1. Push this folder to a GitHub repository.
2. In Render, choose **New → Blueprint**, pick the repository and click **Apply**. Optionally add `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` when it asks.
3. After about 3 to 5 minutes the app is live at `https://campusfest-growth-center.onrender.com` (or a similar URL).

On Render's free plan the file system is temporary. Changes persist while the instance runs, but the database goes back to the seed after a restart or after about 15 idle minutes (the first request after that takes about 30 to 50 seconds). For permanent storage, use a paid instance with a persistent disk mounted at `/var/data` and set `DB_PATH=/var/data/growth.db`. Vercel serverless is not a good fit, for the same reason.

## 11. AI Growth Analyst

### Architecture

The analyst does not use hardcoded answers, and it does not paste the dataset into a prompt.

1. A user message goes to `POST /api/ai/chat`, together with the current edition and the conversation ID.
2. **LLM mode.** The model gets a system prompt with the rules (answer only from tools, show the arithmetic, separate evidence, hypotheses and assumptions, admit missing data, never create a task without approval) and **13 tools**:
   - `get_overview`, `get_campaign_metrics`, `get_funnel`, `get_trend`, `get_budget`
   - `get_tasks`, `get_team`, `get_strategies`, `get_attendance_detail`
   - `simulate_reallocation`, `get_recent_changes`
   - `run_readonly_sql` (a single SELECT statement only, capped at 200 rows)
   - `propose_task`

   It loops through up to 8 tool calls. The UI shows every tool call under "N database queries".
3. **Local mode** (no API key, or the LLM call failed). A deterministic analyst in `server/ai/local.js` works in three steps:
   - It parses the question into an intent (diagnose, why, recommend, impact, what-if, task, funnel, trend, compare, conversion, metric, budget, target, attendance, strategies, unsupported or fallback) and entities (edition, campaigns by ID, name or alias, owner, metric, a pair of stages, an as-of date).
   - It calls **the same tools**.
   - It writes the answer from the numbers the tools return, including the formulas.

   It keeps context (focus campaigns, last recommendations) in `ai_messages.meta`, so follow-ups like "why?", "what should we do about it?", "what's the impact?" and "create a task for that" work. Every answer is labelled with its mode.
4. **Execution.** `propose_task` only writes an `ai_proposals` row. The chat shows a card with the evidence and expected impact, plus Approve and Reject buttons. Approving creates the task inside one transaction, writes the activity log, and refreshes every view. A proposal can only be decided once.

### Honesty rules built into the analyst

- **Missing data.** Colleges, demographics, revenue or ROI, weather, sponsors, feedback, artists and contact details all get a clear "I can't answer that from the data", followed by what the data can say instead.
- **Future actuals.** It will not invent 2027 actual attendance. It gives the projection and the method behind it.
- **Show rate before the event.** It is reported as "not observable yet" and swapped for the planned rate, which is labelled as an assumption.
- **Causes.** Hypotheses are listed separately from evidence, together with the data that would confirm them.
- **What-if reconciliation.** The reallocation simulator reports two numbers: the full impact if the receiving campaign scales up, and the impact at its current pace. The second number matches what the dashboard projection will show. For example, moving ₹55,200 from L05 to L01 gives +399 attendees if squads scale, but only +58 at today's pace.

### End-to-end workflow (all of it in the UI)

1. Open the AI panel on the Ahmedabad 2027 view and ask "Which campaign is underperforming?". The analyst queries `get_campaign_metrics` and flags L05: ₹204.7 per registration = ₹34,800 ÷ 170, above the ₹180 stop rule after ₹30k, with 39% of budget used at 25% of the window. L03 and L02 are flagged as change.
2. "Why?" returns the evidence (cost per registration up 20% in the last 14 days, CTR 2.0% against a 3.9% median) and, separately, hypotheses such as audience fatigue and low intent.
3. "What should we do about it?" recommends: stop L05 and move ₹55,200 to L01, with the stop rule cited and the impact quantified.
4. "What is the expected impact?" explains the calculation and its assumptions.
5. "Create a task for that" shows a proposal card. Click **Approve & create**.
6. The task appears in **Tasks** with an "AI" badge, owner Nisha Rao, priority critical, and its evidence. The dashboard's "from AI" counter goes up.
7. To carry out the decision, set L05's status to *stopped* and its budget to ₹34,800, and raise L01's budget by ₹55,200. The L05 verdict becomes "Stopped" and the projection changes from 4,932 to 4,991. Log new daily metrics for L01 and the projection moves again.
8. Change any metric (for example, add 120 registrations to L03) and ask again. The analyst recomputes ₹15,400 ÷ 240 = ₹64.2.

## 12. Testing performed

`npm test` starts the real server on a temporary database and runs **48 checks, all passing**:

- **Startup and loading:** the server starts and the dashboard API loads.
- **2025 numbers match pandas exactly:** 2,050 visitors, 2,800 registrations, 3,625 identified, ₹2,74,000 spend, 2,500 confirmed, 125 walk-ins, ₹133.7 per visitor, and C02's 680 → 340 at ₹273.5.
- **Snapshots:** the launch-plan target applies before 15 Mar, and no attendance leaks into the snapshot.
- **Funnel math:** identified to registered is 80%.
- **Campaigns:** create, edit, validation (empty name, deadline before start), and original campaigns protected from deletion.
- **Live updates:** logging metrics raises registrations, spend, allocated budget and derived cost per registration.
- **Tasks:** create and update, with invalid status rejected.
- **AI diagnosis and follow-ups:** it finds L05 and cites live metrics; "why", recommendation and impact follow-ups work.
- **AI execution:** it drafts a proposal, approval creates the task, approving twice is rejected, and the dashboard counter updates.
- **AI calculations:** ₹128.3 (L03), 50.0% (2025 Paid Social), 2,050 total, 78.6% stage conversion.
- **AI honesty:** it refuses on colleges, gender and 2027 actuals.
- **Changed data:** after new metrics, the AI recalculates to ₹64.2 and the projection moves.
- **Persistence:** campaign, task, AI task and conversation all survive a server restart.

**Other checks:**

- `npm run test:llm` runs the Anthropic tool-use loop and the Gemini function-calling loop against a mock API, and checks the fallback to local mode when the LLM can't be reached.
- A UI render test in jsdom (not part of the repo) loaded every page against the running server, checked key content, sent chat messages through the AI panel, approved a proposal, and confirmed the task showed on the board and in the dashboard counter. It found no console errors.
- I ran about 35 unscripted questions against the local analyst and fixed the parsing gaps they exposed: "cheapest attendees", "combined" totals, "opted out", pronoun context leaking between editions, and "create a task for that" being read as a literal title.
- A fresh-folder install (`npm install && npm test`) passes.

## 13. Known limitations

- **No live LLM test.** No API key was available, so the Anthropic and Gemini adapters are tested against a mock that follows each API's documented shapes, not against the live services. The default demo uses the local analyst. It covers a wide range of question types but is not a general language model, so phrasing far outside its intents gets an honest "couldn't map that" reply instead of a guess.
- **Simulated 2027 data.** All Ahmedabad 2027 activity is simulated. Attendance for 2027 is projected, never observed.
- **Assumed segment sizes.** Segment sizes and several model inputs are assumptions, each labelled [A]. Public figures (enrolment, ridership, footfall claims) differ between sources and are used as ranges.
- **Missing tracking.** Per-ambassador activity, ad-set frequency and the T-7 re-confirm rate are not in the data, so those parts of the S3, S5 and S4 rules show "insufficient data" until they are tracked.
- **Rough early projections.** Projections early in a campaign are uncertain; they rely on the 2025 pacing curve.
- **Single-user app.** There is no authentication or role model. The whole database is held in memory, which is fine at this size of about 5 MB.
- **Free hosting.** The live demo runs on Render's free plan: it sleeps when idle and resets to the seed data on restart (see §10).

## 14. What was reused, modified and verified

- **Reused:** open-source libraries only, with no templates or generated scaffolding:
  - Express, sql.js, dotenv
  - React, React Router, Recharts, Tailwind CSS v4, lucide-react, Vite
  - pandas and openpyxl for the analysis, reportlab for the PDF
- **Written for this project:** the growth model, the seed generator, the schema, the analytics and guardrail engine, the AI agent (prompt, tool layer, both LLM adapters, local analyst), the UI, the tests and the slide builder.
- **Tools used:** I worked with an AI assistant (Claude, in Cowork mode on the Claude desktop app) for research, coding and testing. I used web search for the market facts in §3. No paid plans were needed to run the product.
- **Verified:** the 2025 metrics were computed twice (pandas and SQL) and agree. The deck, README and seed all come from `model.json`, and the model asserts that the budget fits, the contributions add up to the target, and the ranking follows the score. The end-to-end tests listed in §12 all pass.

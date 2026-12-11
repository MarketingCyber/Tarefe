# Tarefe — project status

**The single place that explains everything about the Tarefe project: what is built and live, what is being built, and
what comes next.** Updated with every change (see [Keeping this file current](#keeping-this-file-current)); the
[changelog](#changelog) at the end records each update.

Last updated: **2026-12-11**

---

## Contents

1. [What Tarefe is](#1-what-tarefe-is)
2. [The systems at a glance](#2-the-systems-at-a-glance)
3. [Where everything lives](#3-where-everything-lives)
4. [Website (tarefe.de) — built and live](#4-website-tarefede--built-and-live)
5. [Tracking, analytics and marketing — built and live](#5-tracking-analytics-and-marketing--built-and-live)
6. [Customer portal (/app) — built and live](#6-customer-portal-app--built-and-live)
7. [New CRM (/ops) — built and live](#7-new-crm-ops--built-and-live)
8. [Old CRM (Dynamics 365) integration](#8-old-crm-dynamics-365-integration)
9. [Mobile app — built, not published](#9-mobile-app--built-not-published)
10. [Infrastructure, deploys and backups](#10-infrastructure-deploys-and-backups)
11. [In progress right now](#11-in-progress-right-now)
12. [Plan for the future](#12-plan-for-the-future)
13. [Waiting on other people](#13-waiting-on-other-people)
14. [Owner's rules and decisions](#14-owners-rules-and-decisions)
15. [Known issues and risks](#15-known-issues-and-risks)
16. [How to work on the project](#16-how-to-work-on-the-project)
17. [Detailed documents](#17-detailed-documents)
18. [Keeping this file current](#keeping-this-file-current)
19. [Changelog](#changelog)

---

## 1. What Tarefe is

Tarefe (تعرفه) is a German insurance and energy brokerage for Persian-speaking (and Russian / German-speaking)
people in Germany. All services are free for the customer; Tarefe earns commission from providers. Customers get a
personal, Persian-speaking advisor who compares offers, closes contracts and handles the paperwork (cancellations,
claims, changes) for them.

**Business goals of the platform**
- **Website**: bring in new customers (Google Ads, Meta, organic), explain services in Persian, compare, and turn
  visitors into qualified consultation requests (leads).
- **CRM**: one place where staff manage customers, contracts, deadlines, tickets, leads and tasks. Today this is
  the old **Dynamics 365** CRM; a **new CRM** is being built inside the website's back office (`/ops`) and runs
  in parallel until it can replace Dynamics.
- **Mobile app**: existing customers see all their contracts, documents and support in one place, get reminders and
  can refer friends. The old app is still live; a new Expo app is built and waiting for launch.

## 2. The systems at a glance

| System | What it is | Status |
|---|---|---|
| **tarefe.de** (new website) | Next.js 16 site in Persian / German / Russian, with the customer portal (`/app`) and the staff back office / new CRM (`/ops`) | ✅ live |
| **New CRM** (`tarefe.de/ops`) | staff workspaces built on a live mirror of Dynamics + the website's own data | ✅ live, read + first write actions (test mode) |
| **Old CRM — Dynamics 365** (`tarefe.online/Tarefe`) | on-premise Dynamics 365 9.1, today's **system of record** for customers, contracts, tickets | live, run by the CRM developer (BayatSoft) |
| **Old site bridge** (`api.tarefe.de`, `panel.tarefe.de`, `cdn.tarefe.de`) | old Node.js server + PHP panel + file CDN behind the old app; syncs with Dynamics | live, to be retired |
| **Old mobile app** | the app customers use today (iOS v1.8.6, Android 1K+ installs) | live, to be replaced |
| **New mobile app** (Expo) | React Native app on the tarefe.de API | built, **not published** |
| **Old WordPress site** (`fa.tarefe.de`) | the previous marketing site | legacy |

**How data flows today**

| From → to | Status |
|---|---|
| Dynamics → new CRM | ✅ every record, every minute (mirror), attachments copied, nightly checks |
| New CRM → Dynamics | 🟡 close task / add note — built, switch on **dry** (test mode) |
| Website lead form → Dynamics | ✅ each lead is sent through `api.tarefe.de` into Dynamics |
| Website/app accounts ↔ Dynamics customers | ✅ linked (`User.crmContactId`): automatically when exactly one customer has the e-mail (else phone), or by staff — live 2026-11-11 |
| Dynamics → customer portal + new app | ✅ contracts and tickets of the linked customer (only «Send To Site» records, as the old app) — live 2026-11-11 (no customer accounts yet); documents (received letters + the customer's own old uploads) live 2026-11-11; points not yet |

## 3. Where everything lives

| What | Where |
|---|---|
| Website + CRM code | `C:\Claude\Tarefe` (git), GitHub **MarketingCyber/Tarefe**, branch `main` |
| Mobile app code | `C:\Claude\Tarefe-app` (git, **no remote** — laptop + local backup only) |
| Production server | **87.106.38.19** (Rocky Linux, host `tarefe-main`), our stack in `/opt/tarefe.de` |
| Other things on that server (not ours to change without OK) | OpenResty web server (`/opt/tarefesite/nginx`), old CRM bridge + CDN (`/opt/tarefesite`), WordPress (`/opt/wordpress`) |
| Old server 82.165.255.110 | dead since 2026-10-22, not used |
| Dynamics 365 server | `tarefe.online` (217.154.68.158), Windows domain PIDOLINK — run by the CRM developer, not by us |
| Local backups | `C:\Pourya\Tarefe\Local backups\` (see §10) |
| Owner's credential files (never in git, never in chat) | `C:\Pourya\Tarefe\…` (CRM login, CRM API, backup keys, Google OAuth client) |
| Design prototypes | app canvas https://claude.ai/artifact/BmB6h5Vbj7ShQLcHw6zfSJ, `docs/app-redesign/prototype/index.html` |
| Services taxonomy (source of truth) | `src/lib/taxonomy.ts` |

## 4. Website (tarefe.de) — built and live

**Stack**: Next.js 16 (App Router, Turbopack, `proxy.ts`), React 19, TypeScript, Tailwind v4, Prisma 7 + PostgreSQL
16, NextAuth v5, Motion + GSAP, Phosphor icons. Fonts: IRANSansX (Persian), Inter (Latin).

**Languages and layout**
- Three locales: `/fa` (main, right-to-left), `/de`, `/ru`; bare paths redirect to a locale.
- Right-to-left correctness: Latin runs (phone numbers, e-mails, IBANs, `§` references) are laid out left-to-right
  as isolated units — CSS rule on `.font-latin` in `globals.css`, `ltr()` helper (`src/lib/bidi.ts`) for text.

**Services and pages**
- Taxonomy-driven catch-all routing (`/[locale]/services/[...slug]`): Insurance (property, health, life/retirement),
  Energy, (Communication kept in the taxonomy) — category pages, sub-category pages, product lists (PLP), product
  pages (PDP), audience pages. 45 services reconciled from the old site.
- **Energy (electricity, gas)**: one guided page flow with a sticky section map; tariffs from the database
  (`EnergyTariff`, imported from provider Excel exports, admin in `/ops/energy-tariffs`); PLZ / consumption
  calculator; **live wholesale price chart** (electricity: Energy-Charts / SMARD day-ahead; gas: World Bank TTF +
  ECB rate) with price-guarantee message.
- **Dental**: before/after slider hero, dental cost map, real customer comments (fa/de/ru).
- **Google Ads landing journeys**: `/fa/landing/electricity`, `/fa/landing/gas` — calculator → tariff cards with
  price guarantee → form.
- **Qualification wizards** (one engine, config per service): PKV, dental, electricity, gas, car insurance, mobile
  contract, internet type.
- **Consultation / lead form** on every service page: German mobile numbers only (01…, 0049…, +49…), anti-abuse
  (`lead-guard.ts`: rate limit, bot and Tor checks), traffic-source attribution stored with each lead, then sent to
  Dynamics (via `api.tarefe.de`), GA4 (server-side) and Meta (Conversions API).
- **Content managed in /ops**: guides (`/guides`, CMS), FAQ (CMS), testimonials (real customer comments only).
- Global search (Persian + German terms resolve to the same service), compare tray (up to 3 products), SEO:
  sitemap, robots, JSON-LD (Organization, Breadcrumb, FAQ, Product), canonical/hreflang on the main templates.
- Legal pages in fa/de/ru: imprint, privacy policy (names GTM, sGTM, GA4, Ads, Meta Pixel + CAPI, Clarity), terms,
  cookie policy.
- Cookie notice (owner's design): neutral notice with "تنظیمات کوکی" + ×; settings dialog with necessary /
  analytics / ads switches that really work; tracking is on by default (owner's decision, §14).
- Security: CSP and security headers, per-IP and per-account sign-in rate limits.
- **Sign-in security (2026-12-11, owner):**
  - **Staff:** every CRM sign-in needs two steps, always. Step two is the authenticator app if set up on
    `/ops/security`, otherwise a 6-digit code e-mailed to them. A staff session lasts **12 hours** (one working day);
    sessions from before the change were ended.
  - **Customers on the website** sign up and sign in with an e-mail + 6-digit code (`/api/login-code` + the
    `email-code` provider). This is also the way back in without a password ("forgot password"). Google stays.
    Password sign-up was retired (`/api/register` answers 410).
  - **E-mail proof:** `User.emailVerifiedAt` records it (code, Google or the app's code). A password set before the
    address was proven is dropped when the owner proves it.
  - **Lead forms have no code** (owner).
  - **Sign-in log + new-device alert** (`sign_in_events`): every staff sign-in is recorded (time, browser, IP, app or
    e-mail code) and listed on `/ops/security` (own sign-ins; admins see all staff). A sign-in from a browser not seen
    before for that person e-mails them a warning. An admin can reset a person's authenticator on `/ops/team`.
  - Codes live in `app_login_codes` with a `purpose` (`app` / `web` / `staff`), are hashed, valid 10 minutes,
    5 tries, at most 3 per 10 minutes.
- **Customer data linking (fixed 2026-12-11):** a website account links to an old-CRM customer **only when its e-mail
  is proven**. Before, anyone could register with a customer's e-mail, or type their phone on the profile, and see
  that customer's contracts and documents. Phone numbers no longer link automatically (staff link by hand on
  Customer 360). Live check that day: no customer account had been linked; the only linked account is staff (Elham
  Mohammadi, kept as the owner asked).
- `/m` serves the new app's home-screen web build (when present).
- Automated end-to-end tests: Playwright suite in `e2e/` (auth, MFA, consultation, qualification, CRM pages,
  tasks, Customer 360, GDPR, CMS, uploads).

## 5. Tracking, analytics and marketing — built and live

- **Google Tag Manager** web container `GTM-M2LGN5WC` (live version 10) with tags: GA4, Google Ads, Meta Pixel
  (base / PageView / ViewContent / Lead), Microsoft Clarity; Consent Mode v2.
- **Server-side GTM** `GTM-TBWPZ97V` on `https://sgtm.tarefe.de` (own tagging server on our VPS).
- **GA4** + server-side lead event via Measurement Protocol (joins the visitor's session).
- **Meta Pixel 1440924411342428** + **Conversions API** for Lead, PageView, ViewContent, de-duplicated with a
  shared event id.
- **First-party analytics** (`/ops/analytics`, English): cookie-free visit counter (`landing_hits`, no IP / user
  agent stored, daily-rotating visitor hash), funnels for all visitors (calculator, tariff clicks, form starts and
  submissions), landing-journey funnel, events table groupable by arrival source; source attribution with
  visit / first / last touch (UTM > click ids gclid/msclkid/ttclid > referrer > direct).
- Lead funnel per source with conversion rate and closing reasons (in the new CRM, §7).

## 6. Customer portal (/app) — built and live

Signed-in customers: contracts, applications, documents (upload / download), support tickets with chat, profile,
GDPR data export (instant) and deletion request (reviewed by staff).

**Real data from the old CRM (live since 2026-11-11)** — `src/lib/crm/customer-link.ts`:
- Each account is linked to its Dynamics customer (`User.crmContactId`): automatically when exactly one customer
  has the account's e-mail (else exactly one has its phone) — ambiguous matches are left to staff, never guessed;
  staff can link by customer number or unlink on Customer 360; a staff-unlinked account is never re-matched.
- The linked customer's Dynamics contracts and tickets are projected into the site's `Contract` / `ServiceRequest`
  tables (tagged `crmId`), so the portal and the app (chat + requests per contract) show them unchanged. Read-only:
  Dynamics stays the master, refreshed when the portal / app loads and only if something changed in the mirror.
- Only records with Dynamics' «Send To Site» flag — what the old app showed customers (e.g. 33 of 34 contracts,
  31 of 72 tickets for a test customer; internal tickets like «خوش‌آمد گویی» stay hidden).
- Mapping: Dynamics contract type → website service (Persian name + icon), provider, contract number, dates,
  price converted to monthly from the payment interval, status (open/won → active, Angebot → pending, ended →
  cancelled). Active contracts' deadlines / end dates that have passed are hidden (Dynamics doesn't move them on
  automatic renewal — they showed as "overdue for 2 years").
- **Documents** (live 2026-11-11) — only what the old app showed (owner's decision 2026-11-11):
  - letters received for the customer (`new_receive_letter`, addressed to the customer or one of their contracts):
    the PDF is stored in the Dynamics record (`new_file_content`) and read from the mirror only when opened; the
    letter's short German summary (from its description JSON) is shown under the title;
  - files the customer uploaded on the old site / app: notes written on their tickets / contracts / contact by the
    integration accounts «tarefe site», «tarefe site2», «tarefe app» with a `cdn.tarefe.de/ticket|opportunity/…`
    link — one document per link, titled by the note («File uploaded: …» or its subject); test links to
    localhost are skipped;
  - never operators' notes, «System Administrator» notes (e-mail templates, generated letters), commission papers.
  - Copied into `Document` (tagged `crmId`, new `summary` column), linked to the contract when the letter / ticket
    belongs to a shown one; refreshed with contracts and tickets (a new note on one of the customer's tickets also
    triggers it); removed when gone from Dynamics. Staff can't delete them and the Customer 360 site list skips them.
  - Files are served only through the login-checked routes (`/api/documents/[id]`, `/api/v1/documents/[id]`):
    `Document.fileUrl` is `crm-letter:<id>` or `crm-cdn:<url>` (only exact `https://cdn.tarefe.de/ticket|opportunity/…`
    links are fetched, streamed through). When the CDN files move behind the login, only `readDocumentFile` in
    `src/lib/document-storage.ts` changes.
  - Test (local, sample customer): 3 letters with summaries + 53 own uploads; letter PDF downloads in the portal.
- **Referral codes** (live 2026-11-14) — `src/lib/referral.ts`:
  - Code: a linked customer's old-CRM code (contact `new_id`, e.g. `274259`, `000026`) — the code they already know;
    without one a random `TRF-XXXX-XXXX` (never from the name). A random code is replaced by the old one when the
    account gets linked. Share link keeps the old form `https://tarefe.de/referral/<code>`.
  - **Old share links work again**: `tarefe.de/referral/<code>` was a 404 on the new site (found 2026-11-14 — every
    link customers had shared was broken); now `src/app/[locale]/referral/[code]/route.ts` remembers the code (cookie
    `tarefe_ref`, 30 days, http-only) and opens the home page tagged `utm_source=referral`.
  - The code is stored with a lead from the site (`Lead.referralCode`) and on a new account (website sign-up, Google
    sign-up: from the cookie; app sign-in: optional «کد معرف داری؟» field → `User.referredByCode`). Leads sent to
    the old CRM carry a first description line «کد معرف: 000026 (name, customer number)» so operators credit the
    referrer; automatic crediting in Dynamics waits for step 4 (write-back). Staff see it on the lead page and on
    Customer 360 («معرفی‌شده با کد»).
  - **No points** (owner, 2026-11-14): the old CRM's points / star levels are left behind; customers see only the
    code, the link and the rule. Since 2026-11-28 staff don't see them either (owner: the points system is not used anymore) — the data stays in the mirror only.
  - Reward rule (owner, 2026-10-23): €10 voucher for the referrer when the referrer has an active (= open, statecode 0; since 2026-11-28 won no longer counts) contract AND the
    referred person signs a contract and doesn't cancel it within 14 days.
  - **Automatic rule check** (live 2026-11-14) — `src/lib/referral-check.ts`, staff page
    **/ops/referrals** («معرفی‌ها»): every account / lead that came with a code becomes a `Referral`; re-checked
    from the mirror (with the per-minute sync, at most every 15 min, and when the page opens). Statuses: waiting for
    the friend in the CRM (lead matched by exactly one contact's e-mail, else phone) → waiting for the friend's
    contract (stage Aktuell / AktuellT, made after the referral) → waiting out the 14 days → **voucher due** (when
    the referrer has an active contract) / referrer without active contract / friend cancelled within 14 days /
    invalid (unknown code, self-referral, friend already referred). Dynamics has no "signed on" date: the 14 days
    start when the check first sees the contract signed (first check: the contract's creation date); a cancellation
    after the 14 days doesn't count, a contract closed as replaced isn't a cancellation. Staff press «کارت هدیه
    فرستاده شد» (logged, can be undone); a sent voucher is never re-checked.
  - Test (local, 7 made-up referrals on real sample data): qualifies → due; inside 14 days → waiting with the end
    date; unknown friend; unknown code; self-referral; referrer without active contract; same friend twice → only
    the first counts. Second run kept the dates; «sent» button recorded and logged.
  - Portal dashboard «معرفی به دوستان»: rule, code, copy code / copy link. App: profile card (code, share, rule);
    `/api/v1/referral` returns `code`, `link`, `rule`, `shareText`.
  - Test (local): sample linked customer → code 274259 (= Dynamics); unlinked account → random code; old-style link →
    cookie + home; test lead stored with the code.
- Not yet: customer actions written back to Dynamics (§12 step 4), incl. crediting referrals automatically.

## 7. New CRM (/ops) — built and live

Staff back office in Persian (right-to-left), in its own soft pale-blue theme (2026-11-14, owner: operators work in it
~9 hours a day — lower glare and contrast than the brand purple on white, still WCAG AA; `html.ops-theme` in
`src/app/globals.css`, public site and portal unchanged). Roles: ADMIN, ADVISOR, LEAD_MANAGER, CONTENT_EDITOR, ANALYST;
pipeline pages need ADMIN / ADVISOR / LEAD_MANAGER. Staff accounts in `/ops/team`, MFA in `/ops/security`.

**Workspaces across both CRMs** (Dynamics mirror + website data together):
- **«کارهای من» My work** (`/ops/my-work`): each operator's day — overdue / today's Dynamics tasks, calls,
  appointments, cancellation deadlines of their contracts, ticket follow-ups, open leads; plus site tasks / leads /
  tickets. Staff pick "who I am in the old CRM" once (`User.crmUserId`).
- **Customers** (`/ops/customers`): search across all 6,854 Dynamics customers + site accounts (name, e-mail, phone
  in any format, customer number); the account ↔ CRM-customer link with how it was made, unlink / link by customer
  number (live 2026-11-11); **Customer 360** — header facts (customer number, referral code, points, IBAN
  masked, services), contracts, tickets, merged history (e-mails, calls, tasks, appointments, notes incl. those on
  their contracts/tickets), points, other records, site applications / documents / conversations.
- **Contracts** (`/ops/contracts`): cancellation-deadline list (Kündigungsfrist, last 30 / next 90 days, bucketed),
  all contracts with search and filters, site contracts; **Contract 360** page.
- **Tasks** (`/ops/tasks`): open Dynamics tasks / calls / appointments by due date per operator; site tasks tab.
- **Tickets** (`/ops/tickets`): needs-attention list (open tickets + overdue follow-ups), all tickets, ticket page
  (request, operator note, follow-up date, history); site / app tickets with SLA tab.
- **Leads** (`/ops/leads`): funnel per period, conversion per source, closing reasons, open and all leads, lead
  page linking to the contract it became and to matching website form submissions; website forms tab.
- **CRM قدیم Old CRM** (`/ops/old-crm`): every mirrored Dynamics table, record pages laid out like the Dynamics
  forms (same tabs, sections, labels), sync status, nightly reconciliation result, attachment copy progress.
- **Automations in test mode** (`/ops/old-crm/automations`): §8.
- **Write-back** (**on** since 2026-11-14, owner's go-ahead; `CRM_WRITES=on` in the server .env, the previous file kept as
  `.env.before-crmwrites-on-20261114`): «انجام شد» close a task / call / appointment, «ثبت یادداشت» add a note — §8.
- **«ویرایش در CRM قدیم» edit panel** (live 2026-11-14) on old-CRM leads, customers, contracts and
  tickets (`CrmEditPanel` / `CrmEditForms`, `lib/dynamics/write.ts`): lead stage («مرحله», new_status) and follow-up
  reason («وضعیت», statuscode — open values only), close a lead with one of Dynamics' 5 closing reasons + optional
  explanation (`new_disqualified_desc`), assign to an active old-CRM user (system / integration accounts left out),
  schedule the next call (a Dynamics phone call activity, due at the operator's local time, for any operator — shows
  in their «کارهای من»), upload a file (PDF / photo ≤ 5 MB, a Dynamics note with the document). Each change goes to
  Dynamics first, is read back into the mirror, and logged under the operator. Converting a lead to a contract and
  editing contract fields come next (they trigger the old CRM's own logic). Server actions accept 16 MB now
  (`next.config.ts`; the 1 MB default had refused document uploads above 1 MB).
- **Customer requests are handled in the new CRM** (owner, 2026-11-15: the old CRM is retired after the switch, so
  portal / app requests are NOT sent to Dynamics): new portal requests and customer replies alert the assigned
  operator, or every CRM staff member while nobody is assigned (`notifyStaff`, also for app messages / requests);
  staff reply on `/ops/tickets/[id]` with several lines and an optional attachment (PDF / photo ≤ 15 MB, saved as
  one of the customer's documents, sent by Tarefe); the customer sees it in the portal (and the app chat) and gets
  an e-mail with a link (`emailCustomer`, also on status changes) — outgoing e-mail (Zoho SMTP) is **on since
  2026-11-17**. Old-CRM tickets a customer writes on in the
  portal now show in the staff ticket list, «کارهای من» and the overview count. **Live 2026-11-15.**
- **CRM language switch fa / EN / DE (owner 2026-11-18) — whole CRM, live 2026-11-18**: switch at the bottom of the
  side menu, remembered per browser (`ops_locale` cookie, staff only); Persian right-to-left, English / German
  left-to-right (layout, fonts, drawer, back arrows, date / number formats). `src/lib/ops-i18n/` — texts keyed by
  their Persian original (`t("…")`, `tn()` for old-CRM values), dictionary `dict.ts` (~800 entries); anything not
  translated yet stays Persian. Phase 1: side menu, overview, My work, tasks, leads (list, queue, call list, lead
  page, edit panel, call result, convert, bulk, lead links), customers + Customer 360, tickets, problem report,
  save messages, and the fixed old-CRM labels (stages, statuses, reasons, sources, contract terms, task types,
  customer fields, table names). Free text (names, notes, messages) is never translated; texts written into the
  old CRM and everything sent to customers (notifications, e-mails) stay Persian. Phase 2 (same day): contracts,
  applications, app conversations, referrals, QC, old-CRM browser + automations, lead reports, tasks, website-content
  editors (guides, FAQ, reviews, energy tariffs, app slider), team, security. Names and people's own text are never
  translated (owner). Dictionary ~1,150 entries.
- **Linking leads «سرنخ‌های مرتبط»** on an old-CRM lead page (`lib/crm/lead-links.ts`, table `lead_links`): other
  leads with the same phone / e-mail are shown as possible duplicates; any lead can be found by name, mobile, e-mail
  or lead code; «تکراریِ همین سرنخ است» / «همین سرنخ تکراری است» closes the duplicate in Dynamics (reason
  «جواب نداد-تکراری بود», explanation naming the main lead; already closed ones stay as they are), notes it on the
  main lead, and both pages show the link («سرنخ اصلی» / «تکراریِ این سرنخ»). No Dynamics merge (irreversible, runs
  its automations). **Live 2026-11-15.**
- **Lead management** (owner, 2026-11-15; built + deployed 2026-11-15) — `lib/crm/lead-work.ts`, `lib/crm/lead-score.ts`:
  - **«نتیجه تماس» call result** (edit panel on leads / customers / contracts / tickets, and the call list): one
    click — جواب نداد / بعداً تماس بگیریم / علاقه‌مند است / علاقه‌ای ندارد / شماره اشتباه (+ optional note, next-call
    time). Logs a completed Dynamics phone call (a planned call from the list is completed itself), moves the lead's
    stage / follow-up (no answer → «هنوز جواب نداده»; call back → «تماس در آینده»; interested → «در دست بررسی» /
    «درحال پیگیری»; not interested → «عدم نیاز»; wrong number → closed), and plans the next call (no answer → tomorrow;
    call back → the chosen time) for the operator (their old-CRM user) or the record's owner.
  - **«صف سرنخ‌ها» lead queue** `/ops/leads/queue`: open leads — new without a call (longest waiting first, red after
    2 hours), not answered yet, in follow-up (best score first); all / only mine. **Speed-to-lead alert**: a new
    lead (last 7 days) waiting > 2 h without a call notifies its owner's staff account (else all CRM staff), once,
    from the CRM sync every 15 min.
  - **«لیست تماس امروز» call list** `/ops/calls`: an operator's planned calls due today / overdue, then their new
    leads without a call; phone numbers clickable; call result on each.
  - **Lead score** (queue, call list, lead page): estimated chance of becoming a contract from the last 12 months
    of the old CRM — conversion of the lead's source and contract type (smoothed), adjusted for complete contact
    details, age and unanswered calls; shown as % with its reasons (hover) and «داغ / خوب / سرد».
  - **«گزارش لیدها» lead reports** `/ops/leads/reports` (30 / 90 / 365 days): per owner — leads, contracts,
    conversion, closed, open, share with a logged call, median time to first logged call, median days to the
    contract; per contract type — leads, conversion. (Funnel per source + closing reasons stay on `/ops/leads`.)
    Contact-speed figures only cover calls logged on the lead (the call-result button logs every call from now on).
  - **«تبدیل به قرارداد» convert** (open lead's edit panel): Dynamics' own Qualify (QualifyLead) after a
    confirmation naming the customer — the lead's customer, else the one customer with its phone / e-mail, else
    Dynamics creates a new one; Dynamics' lead → contract mapping and automations run as when operators do it there;
    links to the new contract page.
  - **Bulk actions** in the queue: select up to 50 leads → assign / set stage + follow-up / close with a reason
    (confirmation for closing); each written to Dynamics, failures listed.
  - Tested locally in test mode on staged sample leads (queue order and red > 2 h, scores with reasons, bulk assign
    2/2, call result on a planned call + next call, convert recognising the existing customer, reports).
- **«گزارش مشکل» QC button** on every CRM page (bottom-left): an operator writes what's wrong; the page and the
  sender are saved; **/ops/qc «گزارش‌های مشکل»** lists them (open / all), staff answer and mark fixed / not a bug, the
  reporter is notified. Table `qc_reports`. **Live 2026-11-15.**
- Other: applications, app conversations and app banners (hidden unless `APP_ENABLED`), energy tariffs admin,
  guides / FAQ / testimonials CMS, analytics, team, security.

## 8. Old CRM (Dynamics 365) integration

**Access**: Web API `http://tarefe.online/Tarefe/api/data/v9.1/`, Windows sign-in (NTLM). The server uses the
**owner's own login (PIDOLINK\p.hamid)** until the CRM developer creates a service user. That login reads almost
everything, can create/edit contacts, contracts, tickets, leads, notes, activities; it **cannot read** finance
records (`new_finance_record`), `new_contact_opp_count_saver`, webhooks (service endpoints), solutions.

**Mirror** (`src/lib/dynamics/`):
- Every readable table copied into `crm_records` (389k records: contacts, accounts, opportunities = contracts,
  incidents = tickets, leads, notes, tasks, e-mails, calls, appointments, points and ~30 custom tables), field
  labels (`crm_fields`), form layouts (`crm_forms`).
- Compose service `crm-sync` triggers a round every minute (change tracking where Dynamics allows it, otherwise by
  `modifiedon`); nightly deletion check + reconciliation report (`crm_checks`: counts + field-by-field sample) and
  label / form refresh.
- **Secrets are never copied** (Dynamics stores API keys, tokens and old site passwords in plain text).
- Indexed links between records (`refs`) and filter columns (`dueAt`, `state`, `ownerId`).
- **Attachments**: files of Dynamics notes copied into the private upload folder (1,700 files), served to staff
  only via `/api/crm-files/[id]`.

**Write-back** (`src/lib/dynamics/write.ts`, phase 2): Dynamics first, then read back into the mirror; each action
logged under the staff member; note titles carry «tarefe.de · name». Switch `CRM_WRITES`: off / **dry** (current on
the server) / on. Tested for real on 2026-11-04 with one TEST task (create, edit, complete) — works; Dynamics renames
task subjects with a "Sonstig-" prefix.

**Automations in test mode** (`src/lib/automations/`): our code plans what Dynamics would do (05:00–06:00 Berlin)
and compares with what Dynamics did (after 07:00); nothing is written. Running:
- **Kündigungsfrist** (task on a contract's cancellation deadline): live comparisons since 2026-11-04 —
  46 of 54 predicted tasks matched exactly, 0 created only by Dynamics; misses look like "Won" contracts.
- **Vertragsende** (task on a contract's end date): live since 2026-11-04 — many predicted tasks not created by
  Dynamics, so the rule for which contracts get one still has to be found.

**Facts about Dynamics** (for the migration): 581 tables (~40 own), 388 active processes (195 workflows, 143
actions, 41 business rules, 9 process flows), custom plugins (TarefeSiteSyncer, TarefeBusiness2, DateCalcPlugin,
BayatSoft notifications, WhatsApp, …). Maps in `docs/crm-redesign/`.

## 9. Mobile app — built, not published

- Expo SDK 58 / React Native 0.88, expo-router, React Query; brand purple `#5d0089`. **Three languages since
  2026-12-11 (owner): Persian (right-to-left), German and Russian (left-to-right)** — picker on sign-in and profile,
  saved on the phone (`tarefe.lang`) and on the account (`PATCH /me locale`, so codes, push and e-mails follow it); the
  app restarts once when the direction flips (`supportsRTL`, `I18nManager.forceRTL`). Russian uses the system font
  (Vazirmatn has no Cyrillic).
- Screens: **Home redesigned 2026-12-11 (owner picked mockup option 2 + option 1's services grid in several colours;
  mockups: artifact "Tarefe app homepage — 5 options")** — purple top with the promise, active-contract card,
  nearest-deadline / send-a-letter tile, advisor tile, special-offer banners (built-in dental promo when the server has
  none), 8 coloured services, why Tarefe, referral. Tabs (owner): Contracts, Services, **Home in the middle**,
  Documents, Support. **Services tab + a product page per service** (31 services: what it is, benefits, coverage, who
  it suits, what Tarefe does, FAQ, related services for cross-sell, "you have this", sticky «درباره این خدمت بپرس»);
  texts copied from the website by `npm run sync-services` (`scripts/sync-services.mts` → `src/data/services.json`).
  Any service, banner or "ask" opens the chat over the current screen (`chat/[id]`) with the service as topic and the
  first message written. Contracts (+ contract page), Documents (+ upload), Support (per-contract conversations, new
  request), Profile (language, notifications, privacy, referral, delete account), **Privacy and my data** screen,
  sign-in with e-mail + 6-digit code.
- **Owner's bug list fixed 2026-12-11** (app commit `2a38324`, not yet in a build): email field moves above the
  keyboard (react-native-keyboard-controller, Android too); notifications row toggles on its text, remembers its
  state, explains a blocked permission; privacy row opens the new screen; languages added; referral link explained
  (it opens `tarefe.de/referral/<code>` and records who invited them); upload hardened (types read from the file name,
  HEIC → JPEG, permission refusals explained, distinct network / refused errors, Android modal instead of sheet) — the
  server never received an app upload, so the failure was on the phone; exact cause still to confirm with the owner;
  service tap opens a chat about that service.
- Back end in the website repo: `/api/v1/*` (sign-in codes, JWT + refresh tokens, contracts, conversations,
  documents, devices, banners, referral, me) — **closed test since 2026-11-20** (`APP_ENABLED=true`, `APP_BETA_EMAILS` = the owner's two test addresses; previous settings in `.env.before-app-beta-20261120`).
- E-mail for sign-in codes: **Zoho SMTP live on the server since 2026-11-17** (`EMAIL_PROVIDER=smtp`, smtp.zoho.eu:465,
  sender on tarefe.de; test e-mail delivered); closed-test list `APP_BETA_EMAILS`. **Designed e-mail layout live
  2026-11-17** (`src/lib/email-template.ts`: mobile first, fa right-to-left / de / ru, HTML + plain text; since 2026-11-18 the Tarefe logo
  `tarefe.de/email/tarefe-logo.png` (owner's logo files in `docs/brand/`); the one-tap select + copy hint was removed again the same day — owner: copying on tap doesn't work in mail apps) for
  the sign-in code and customer request e-mails. SPF still has two records (owner
  merges them in Cloudflare: `v=spf1 include:zohomail.eu include:eu.zcsend.net ~all`).
- Push: Firebase project `tarefe-app-cf696` (FCM v1, Installations, Registration APIs enabled — checked
  2026-11-03); the old app's Firebase apps are `com.app.tarefe` (Android + iOS).
- **Store identity decided 2026-11-17 (owner): the new app replaces the old one** — `com.app.tarefe` on both stores,
  version 2.0.0, Android versionCode 25 (old app: 1.8.6 / 24, Play App Signing on). The old upload key is not
  available → **upload-key reset**: new key created 2026-11-17 in `C:\Pourya\Tarefe\android-upload-key\` (keystore
  PKCS12, alias `upload`, passwords in the file next to it, certificate `upload_certificate.pem` valid to 2056); the
  owner requests the reset in Play Console (App integrity → App signing → Request upload key reset) with that
  certificate; Google approves in ~2 days. **Reset requested by the owner 2026-11-18.**
- **Expo / EAS set up 2026-11-18**: project `@pouryamarketings-team/tarefe-app` (ID `0bac5cfb-…`), robot token in
  `C:\Pourya\Tarefe\expo-token.txt`; Firebase files for `com.app.tarefe` in the app repo; the Android release is
  signed with the new upload key from the laptop (`credentials.json`, generated from the key folder, git-ignored —
  `credentialsSource: local`). First Android store build (AAB) started 2026-11-18. The Firebase service-account key
  (for Android push via Expo) is in `C:\Pourya\Tarefe\firebase\` — still to be added to the Expo project's credentials.
- Home-screen web build served at `tarefe.de/m` (laptop-built, not deployed).
- Shows the customer's **real contracts and tickets from Dynamics** once the account is linked (§6; live on the server
  2026-11-11, app itself still off) — checked locally through the real app API: 22 active contracts with Persian service
  names, monthly prices and upcoming deadlines, one conversation per contract created automatically.
- Docs: `docs/app-redesign/` (goals, architecture, old app inventory, environments, roadmap, data mapping,
  notifications, customer test).

## 10. Infrastructure, deploys and backups

**Server stack** (`/opt/tarefe.de`, docker compose project `tarefe-next`):
- `web` (Next.js, 127.0.0.1:3100, routed by OpenResty `tarefe-next.conf`), `db` (PostgreSQL 16, `./pgdata`),
  `backup` (nightly `pg_dump`, 14 days in `./backups`), `offsite` (restic → STRATO HiDrive S3 `tarefebackup`,
  nightly 03:30 UTC, 14 daily / 8 weekly / 12 monthly, check on Sundays), `crm-sync` (Dynamics mirror every minute).
- Separate: `tarefe-sgtm` (server-side GTM, `/opt/tarefe.de/sgtm`).
- Secrets in `/opt/tarefe.de/.env` (root-only): `POSTGRES_PASSWORD, AUTH_SECRET, META_CAPI_TOKEN,
  DYNAMICS_CLIENT_ID/SECRET (lead API), GA4_MEASUREMENT_ID, GA4_MP_API_SECRET, DYNAMICS_CRM_USER/PASSWORD,
  CRM_SYNC_SECRET, CRM_WRITES`; off-site keys in `offsite.env`.
- Uploaded files: `/opt/tarefe.de/uploads` (site documents + `crm-files/`).

**Deploy procedure** (from the laptop):
1. `git archive HEAD src public/email package.json package-lock.json next.config.ts prisma/schema.prisma` → upload to `/tmp`.
2. Check the archive exists on the server **before** deleting anything; back up `app/src` to
   `app-src-backup-YYYYMMDD.tgz`.
3. Replace `app/src`, `docker compose build web && docker compose up -d web`. The laptop's SSH link drops during long builds:
   run steps 2–4 on the server with `nohup sh -c "…" &` writing to a log, and poll the log.
4. If the schema changed: `docker compose exec -T web npx prisma db push` (additive changes only) — **after** step 3
   (`up -d`): run in the old container it sees the old schema and does nothing.
   Never while `scripts/local-backup.sh --full` is dumping the database — the change waits for the dump and blocks
   that table meanwhile.
5. Check `https://tarefe.de/fa` = 200 and `https://tarefe.de/api/v1/me` = **401** (app API on for the closed test since 2026-11-20, only `APP_BETA_EMAILS` get a code; a non-invited e-mail must get `not_invited`).
6. `git push`.
- **SSH note**: when direct connections from the laptop are blocked, SSH works through the local proxy:
  `-o "ProxyCommand=connect -S 127.0.0.1:10808 %h %p"`.

**Backups**
- Server: nightly database dump (14 days) + encrypted off-site copy (restic, STRATO `tarefebackup`): database dumps,
  uploads, `data`, `sgtm`, `.env`, and since 2026-11-16 the whole server setup under `/data/stack` (compose file,
  Dockerfile, ROUTING.md, tariff import script, the off-site script, the OpenResty routing `conf.d`).
- **Restore test 2026-11-16 passed** (off-site snapshot → scratch database, counts = live; a file byte-identical).
- Old system's restic backup (STRATO `tarefe`, daily 03:00): WordPress, `/opt/tarefesite/node-app` **including the
  34 GB `cdn.tarefe.de` files** (`public/`, checked 2026-11-16), php panel, MySQL; monthly config snapshot.
- **`RECOVERY.md`** (repo root): what must be in the owner's password manager, where every piece lives, step by
  step for a lost laptop / lost server / both.
- **Local**: `C:\Pourya\Tarefe\Local backups\` — full snapshot 2026-11-09 (code bundles, database dump test-restored,
  uploads byte-identical, server config, secrets, notes); refreshed with `scripts/local-backup.sh` (§18).

## 11. In progress right now

| Item | State | Next step |
|---|---|---|
| Document inbox «صندوق مدارک» (/ops/inbox) | **live 2026-11-29**; all 346 letters' summaries / letter types corrected by hand 2026-12-07 (the rule-based summaries were often wrong); **AI reading live 2026-12-09** (Claude Haiku 5.5) (Claude reads each file, scans included: Persian summary, kind, exact action, numbers / plates / name → CRM match in code; team rules: bills no task, policies tag + file, own Fonds Finanz letters archived) | then step 2 (CDN duplicate check, extras) |
| Write-back (close task, add note) | live in **dry** mode | team tries it → owner says go → switch to **on** |
| Automations test mode | Kündigungsfrist + Vertragsende comparing daily | find Vertragsende's real rule; confirm "Won" contracts are skipped |
| Mobile app | built, not published; redesign + bug fixes 2026-12-11 committed, not yet built | new EAS build for the owner's phone → owner tests → store release (needs owner's OK) |
| Old CDN files (34 GB, public by link) | decision pending | copy behind staff login, later close the public CDN |
| Customer link + real data in portal / app (plan steps 2–3) | **live** 2026-11-11, documents too; referral codes + voucher-rule check live 2026-11-14 | step 4 (customer actions into Dynamics) |

## 12. Plan for the future

In the order agreed / recommended (2026-11-07):

1. **Write-back fully on** (**on** since 2026-11-14; edit panel, call result, lead → contract, bulk live 2026-11-15),
   then more operator actions: create a task (with Dynamics' "Sonstig-" naming), ticket status and follow-up date,
   contract key fields, new lead / customer. Swap the owner's login for the CRM
   **service user** when it exists.
2. ~~One customer identity across platforms~~ — **live 2026-11-11**: link by e-mail / phone, staff
   link / unlink.
3. **Customer portal + app show the real data** — contracts, deadlines and tickets **live 2026-11-11**; documents
   (customer uploads + letters sent to the customer, as the old app) **live 2026-11-11**; still open:
   referral codes **live 2026-11-14** (no points — owner 2026-11-14); voucher-rule check + staff page live 2026-11-14. Required before the app can launch.
4. ~~Customer actions go into Dynamics~~ — **changed 2026-11-15 (owner)**: customer requests are handled in the new
   CRM (staff reply live 2026-11-15), not sent to Dynamics, because Dynamics is retired after the switch. Still open:
   portal / app profile changes and uploads only update the new CRM — fine once the new CRM is the master (step 7).
5. **Notifications from CRM events** (ticket status, deadlines, new documents) by push, e-mail and in-app — needs
   Expo + Zoho accounts.
6. **Automations take over**: finish the test-mode comparisons (next: birthday reminders, welcome tickets
   «خوش‌آمد گویی», lead follow-ups, points, date calculations), then switch each one over.
7. **Switch the system of record (phase 4)**: the new CRM becomes the master; Dynamics gets a copy, then read-only.
8. **Retire the old platform**: website leads go straight into the new CRM (not via `api.tarefe.de`); old app users
   move to the new app (e-mail code sign-in, no passwords needed); CDN files move behind the login; the old server
   is shut down; Dynamics archived (phase 5).

**Website, still open** (from the original Phase 2/3 specs): full content for every service page (only some have
real tariff data), canonical / hreflang on all page types, mobile-specific patterns (filter drawer, bottom
sheets) everywhere, Communication services decision.

**App launch checklist**: ~~app ID decision~~ (com.app.tarefe, 2026-11-17), upload-key reset (owner, Play Console), Expo account + EAS builds, Firebase config files, ~~Zoho sign-in e-mail~~ (done 2026-11-17),
Apple / Google store access, steps 2–5 above, closed test with customers (`docs/app-redesign/07-customer-test.md`),
then switch `APP_ENABLED` on in production (owner's OK) and publish.

## 13. Waiting on other people

| Who | What | Blocks |
|---|---|---|
| CRM developer (BayatSoft) | **service user** for tarefe.de (read all, create/write CRM tables, no delete, not admin) | long-term write-back, phase 4 |
| CRM developer | **HTTPS** for the Dynamics Web API (today plain HTTP) | security |
| CRM developer | C# source or description of custom logic (points, customer level, commission, letters, date calculations) | automations (§12 step 6) |
| CRM developer | read access: finance records, webhooks, solutions | complete mirror, integrations map |
| Owner | decision on the 34 GB CDN files | §12 step 8 |
| Owner | SPF merge in Cloudflare, Apple App Store Connect API key, FCM key upload in Expo, Google's approval of the upload-key reset | app launch, notifications, e-mail deliverability |

## 14. Owner's rules and decisions

- **Keep everything from the old CRM** — every field, label, stage, status and automation; operators must recognise
  every screen. Only exception: stored site passwords are not copied.
- **Parallel run**: both CRMs synced; one system of record at a time (Dynamics until the switch); after QA / QC the
  full migration. Exit criteria: 2 weeks with zero unexplained differences, every automation matched, operators sign off.
- **Never write to Dynamics** except through the approved write-back (switch `CRM_WRITES`); never delete there.
- **App stays off in production** until the owner publishes it (`APP_ENABLED` never set without the owner's OK).
- The app **never shows the website's energy tariffs**; app offers are the advisor's personal offers.
- Leads from 2026-10-22..25 were never sent to the CRM — **do not re-send** old leads.
- Tracking on by default (owner's decision 2026-10-29); **do not change the cookie banner**; policy texts stay
  accurate.
- **No fabricated** testimonials, reviews, ratings, prices or statistics.
- Secrets: never in chat, never in git; installed via files / hidden prompts; never printed.
- Server: only change `/opt/tarefe.de` unless the owner approves something else (approved before: OpenResty routing,
  sgtm, the old backup script fix).
- Sign-in for customers by e-mail code (no SMS); referral codes random, never from names.
- Referral codes (2026-11-11): existing customers keep their numeric code from the old system (e.g. `000026`), so
  links and codes they already shared keep working; new customers get random codes under the new rule.
- Referral reward (2026-10-23): €10 voucher for the referrer when the referrer has an active contract and the referred
  person signs a contract and doesn't cancel it within 14 days. **No points** in the new system (2026-11-14): the old
  points / star levels are left behind.
- In chat, the customer's messages on the right, the advisor's on the left.
- Design work uses the agreed design skills (taste, frontend-design, Emil Kowalski, GSAP, UI/UX Pro Max); brand
  purple `#5d0089`.

## 15. Known issues and risks

- **Dynamics runs on plain HTTP**; the owner's password travels inside NTLM sign-ins. Fix: HTTPS (CRM developer).
- **The owner's personal login is on the server** for the sync; a password change stops the mirror. Fix: service user.
- **Dynamics stores secrets in plain text** (API keys, tokens, old site passwords) — not copied by us; the keys that
  were briefly copied on 2026-10-30 should be **rotated** (ChatGPT, Gemini, WhatsApp token, site API password).
- **Old referral links were broken** (404) from the new site's launch until 2026-11-14; referrals made through them in
  that time arrived without a code.
- **`cdn.tarefe.de`**: 34 GB of customer documents readable by anyone with a link (random names, no login).
- **The app repo has no remote** — only the laptop and the local backup hold it. Private GitHub repo `MarketingCyber/Tarefe-app` to be created (owner signs in to GitHub, 2026-11-16), then pushed.
- **Recovery depends on the owner's password manager** (`RECOVERY.md` §1): server key, both backup passwords / keys, GitHub, Cloudflare — today some exist only on the laptop / server.
- Laptop: direct connections are sometimes blocked (use the proxy for SSH); Docker Desktop stops after restarts
  (local database needs it).
- **Fixed 2026-11-17: tarefe.de's HTTPS certificate expired** (17:46 UTC, ~2 h of browser errors): the server's
  `certbot-renew.timer` was enabled but never started. Renewed (valid to 2027-02-15), timer started (twice daily), and
  a deploy hook `/etc/letsencrypt/renewal-hooks/deploy/reload-openresty.sh` reloads OpenResty after each renewal.
  The old `api` / `cdn` / `panel` certificates (expired Aug–Sep 2026, `standalone` method that can't work while
  OpenResty holds port 80) were moved to the Cloudflare DNS method and renewed (valid to 2027-02-15); previous renewal
  settings kept in `/root/renewal-conf-before-20261117/`. `api-test.tarefe.de` (not used by OpenResty) is no longer
  renewed (`renewal/api-test.tarefe.de.conf.disabled-20261117`). Dry run of all five certificates passed 2026-11-17.
- **Fixed 2026-11-17: the server-side GTM container (`tarefe-sgtm`) reported unhealthy** (`/healthz` 503 since
  ~2026-11-05) after Google's tag server answered 503 to 6 config fetches (2, 9, 12 Nov); hits still went through.
  Restarted → healthy. Since 2026-11-17 a watcher (`tarefe-sgtm-watch`, service `sgtm-watch` in
  `/opt/tarefe.de/sgtm/docker-compose.yml`, official `docker:27-cli` image) checks every minute and restarts only
  `tarefe-sgtm` when it is unhealthy, at most once per 15 min (restarts logged: `docker logs tarefe-sgtm-watch`). Its image is "out of date, latest major version".
- Old leads 2026-10-22..25 not in Dynamics (by decision).
- **Fixed 2026-11-10 (live 2026-11-11): one person could get two accounts** — website sign-up stored the e-mail as
  typed, app sign-in looked it up lowercase and created a second account. E-mails are now stored lowercase and looked
  up ignoring case everywhere (`src/lib/email-address.ts`); production had no duplicates (3 staff accounts).
- The hourly notification rules (`scripts/run-notification-rules.ts`, in-app notifications only) are not scheduled on
  the new server.
- The cookie-free visit counter's legal basis (legitimate interest) was not reviewed by a lawyer.

## 16. How to work on the project

**Local development (website + CRM)**
- Database: Docker container `tarefe-local-db-1` (PostgreSQL 16, port 5434) — start Docker Desktop first.
- `npm run dev` in `C:\Claude\Tarefe` (or the "tarefe-dev" preview server); `npx prisma db push` after schema changes,
  restart the dev server after `prisma generate`.
- Laptop `.env`: `DATABASE_URL, AUTH_SECRET, APP_ENABLED (true locally), DYNAMICS_CRM_CREDENTIALS_FILE,
  CRM_SYNC_SECRET, CRM_WRITES (dry locally)`.
- Local test staff account from the seed: `advisor@tarefe.de` (seed with `SEED_TEST_USERS=1`).
- Never run a second full Dynamics import from the laptop while the server syncs (loads the CRM operators use).

**Local development (app)**: `C:\Claude\Tarefe-app`, `npx expo start`; `.env` points the API at the laptop
(`EXPO_PUBLIC_API_URL`).

**Checks before a deploy**: `npx tsc --noEmit`, `npx eslint <changed paths>`, verify in the browser.

## 17. Detailed documents

| Topic | File |
|---|---|
| Old CRM map, automations, data model, parallel-run plan | `docs/crm-redesign/01–04` |
| App redesign (goals, architecture, inventory, environments, roadmap, data mapping, notifications, customer test) | `docs/app-redesign/` |
| Design system | `docs/design-system.md` |
| Server routing | `deploy/ROUTING.md` |
| E2E tests | `e2e/README.md` |
| Scripts | `scripts/README.md` |
| Local backup contents and restore | `C:\Pourya\Tarefe\Local backups\<date>\README.md` |

---

## Keeping this file current

**After every change to the project** (code, server, settings, data, decisions):
1. Update the sections above that changed (status, plan, waiting-on, rules, risks) and the "Last updated" date.
2. Add a line to the [changelog](#changelog) (date, what changed, deployed or not).
3. Commit this file together with the change.
4. Refresh the local copy: `bash scripts/local-backup.sh` (code, this file, notes — quick);
   after a deploy or data change: `bash scripts/local-backup.sh --full` (adds the live database, uploads and server
   config into a new dated folder).

## Changelog

| Date | Change | Deployed |
|---|---|---|
| 2026-08-28..30 | Phase 1–2 website (taxonomy, routing, design system, wizards, search, compare), back end (Postgres, auth, CRM, portal, MFA, analytics), E2E tests — on the old server | yes (old server) |
| 2026-10-03 | Git repository started (MarketingCyber/Tarefe) | — |
| 2026-10-08..17 | Lead sync to Dynamics, energy pages redesign + gas, phone rules, anti-abuse, analytics v2 + attribution + cookie-free counter, wholesale price chart, Google Ads landing journeys, dental page | yes |
| 2026-10-22 | New server 87.106.38.19 with Docker stack; data restored | yes |
| 2026-10-23..24 | GTM + sGTM, Clarity, Meta Pixel + CAPI, app redesign plan, app back end (behind `APP_ENABLED`), Expo app | website yes, app no |
| 2026-10-29 | Tracking on by default, cookie settings dialog, Zoho e-mail prep, off-site backup of our stack | yes |
| 2026-10-30 | Meta PageView / ViewContent; Dynamics mirror (phase 1), old-CRM view, reconciliation, secrets stripping; Customer 360, contracts, tasks, tickets, leads workspaces | yes |
| 2026-11-03 | My work page, Dynamics attachments copy, automations test mode (Kündigungsfrist, Vertragsende) | yes |
| 2026-11-04 | Right-to-left number fix (phone numbers, § references); one real write-back test in Dynamics (TEST task) | yes |
| 2026-11-05 | Write-back: close task / add note, switch `CRM_WRITES=dry` on the server | yes (dry) |
| 2026-11-09 | Full local backup (`C:\Pourya\Tarefe\Local backups\2026-11-09`); this status file + `scripts/local-backup.sh` | file only |
| 2026-11-10 | Plan steps 2–3: account ↔ Dynamics-customer link (auto by e-mail/phone, staff link/unlink on Customer 360); the linked customer's Dynamics contracts and tickets («Send To Site» only) in the portal and app API; passed deadlines of active contracts hidden; staff site tabs skip the projected copies; fix: one account per e-mail (case-insensitive) | yes, 2026-11-11 |
| 2026-11-11 | Deployed plan steps 2–3 (database: new optional columns only, 0 errors); owner's decision: customers see only their own uploads and letters sent to them | yes |
| 2026-11-11 | Customer documents from the old CRM: received letters (PDF from the Dynamics record, with summary) and the customer's own old uploads (CDN links in the integration accounts' notes) in the portal and app, served only through the login-checked routes; staff can't delete them; database: `documents.crmId`, `documents.summary` (optional); app shows letter summaries | yes, 2026-11-11 |
| 2026-11-11 | Deploy note: the schema change waited ~13 min behind the running full backup's database dump (documents pages failed meanwhile); backup stopped on the owner's OK, change applied, site checked (no errors), backup restarted. Rule: never deploy a schema change while `local-backup.sh --full` is running | yes |
| 2026-11-11 | Owner's decision: existing customers keep their numeric referral codes, new customers get random codes | — |
| 2026-11-11 | `local-backup.sh --full` reworked for the slow laptop link: uses the server's nightly DB dump (no live dump from the laptop), resumable downloads checked by SHA-256, uploads via a local mirror (`Local backups/uploads-mirror`, only new files fetched), server setup packed on the server first | — (laptop script) |
| 2026-11-14 | Referral codes (+ points, removed before deploy): old-CRM code for linked customers (random TRF code otherwise), old share links `tarefe.de/referral/<code>` work again (were 404), code captured on leads / sign-ups / app sign-in and written into the lead sent to Dynamics, Dynamics points (total + history: earned / redeemed / pending) on the portal dashboard and in the app; database: `users.referredByCode`, `leads.referralCode` (optional) | yes, 2026-11-29 |
| 2026-11-14 | Owner: no points in the new referral system, only the €10 voucher rule — points removed from the portal, the app and the app API before deploy | yes, 2026-11-14 |
| 2026-11-14 | Deployed referral codes (database: `users.referredByCode`, `leads.referralCode`); first deploy's link redirect pointed at the internal address `0.0.0.0:3000` — fixed with a relative redirect and redeployed; old links `tarefe.de/referral/<code>` checked live (home page, code remembered) | yes |
| 2026-11-14 | Referral voucher rules checked automatically (lib/referral-check.ts, with the CRM sync every 15 min) + staff page /ops/referrals («معرفی‌ها»: status per referral, «voucher sent» button, logged); database: new table `referrals` | yes, 2026-11-14 (sync rounds OK, no referrals yet) |
| 2026-11-14 | Staff panel (/ops) in a soft pale-blue theme for all-day use (owner): off-white cards on a blue-grey page, steel-blue accent, softer headings; all text WCAG AA; only the panel changes | yes, 2026-11-14 |
| 2026-11-14 | Write-back to Dynamics switched **on** (owner) — notes and closing tasks / calls / appointments now really write to the old CRM | yes (server setting) |
| 2026-11-14 | Edit panel «ویرایش در CRM قدیم»: lead stage / follow-up / close with reason, assign, next call, file upload on leads, customers, contracts, tickets; server actions up to 16 MB; tested in test mode (all actions, file type / size checks, time-zone conversion) | yes, 2026-11-14 |
| 2026-11-15 | Owner: customer requests are handled in the new CRM, not sent to the old one. Staff reply launched: staff alerted on new requests / replies (assigned operator or all CRM staff), multi-line replies with attachment, customer e-mail with link (when e-mail is configured), old-CRM tickets with customer messages in the staff lists; «گزارش مشکل» QC button + /ops/qc; database: new table `qc_reports` | yes, 2026-11-15 |
| 2026-11-15 | Linking leads: possible duplicates (same phone / e-mail) on each lead page, search by name / mobile / e-mail / lead code, link closes the duplicate in Dynamics with a note on the main lead; database: new table `lead_links` | yes, 2026-11-15 |
| 2026-11-15 | Owner first put the proposed lead features on hold, then the same day asked for 1, 2, 4, 6, 7, 8, 9 (auto-assign and message templates not chosen) | — |
| 2026-11-15 | Lead management (owner's pick 1, 2, 4, 6, 7, 8, 9): call result, lead queue + speed-to-lead alerts, call list, lead score, lead reports, convert lead to contract (Dynamics Qualify), bulk actions; no database changes | yes, 2026-11-15 |
| 2026-11-16 | Recovery: server setup files + OpenResty routing added to the off-site copy; restore test from STRATO passed; old backup confirmed to include the cdn.tarefe.de files; `RECOVERY.md`; app code to GitHub (waiting for the owner's GitHub sign-in) | yes (server backup setting) |
| 2026-11-17 | Outgoing e-mail on: Zoho SMTP settings in the server `.env` (previous kept as `.env.before-email-20261117`), web restarted, test e-mail delivered; app still off. Expired tarefe.de HTTPS certificate renewed, renewal timer started, OpenResty reload hook added | yes (server settings) |
| 2026-11-17 | Second test e-mail (Gmail) sent; server-side GTM container restarted after it stayed unhealthy since a Google outage — healthy again | yes (restart only) |
| 2026-11-17 | Automatic restart of the server-side GTM container when unhealthy (`sgtm-watch`; previous compose kept as `docker-compose.yml.before-watch-20261117`) | yes |
| 2026-11-17 | HTTPS certificates for api / cdn / panel.tarefe.de renewed and moved to automatic renewal (Cloudflare DNS); api-test renewal switched off (unused) | yes |
| 2026-11-17 | Designed e-mail layout (sign-in code, request e-mails; fa / de / ru, mobile first); app store identity: replace the old app (`com.app.tarefe`, 2.0.0 / versionCode 25, app repo); new Android upload key for the Play upload-key reset | yes (e-mail layout) |
| 2026-11-18 | E-mail template: Tarefe logo; sign-in code selects in one tap (copy hint in fa / de / ru); logo files in `docs/brand/`; deploys now include `public/email` | yes, 2026-11-18 |
| 2026-11-18 | E-mail template: one-tap select and copy hint under the code removed (owner); logo kept | yes, 2026-11-18 |
| 2026-11-18 | App launch prep: Expo project + Firebase files (com.app.tarefe), Android release signing with the new upload key, first Android store build; owner requested the Play upload-key reset | app repo only |
| 2026-11-18 | CRM language switch fa / EN / DE, Phase 1 (menu, overview, My work, leads, calls, customers, tickets, old-CRM labels, save messages); first Android store build (Expo) finished | yes, with Phase 2 |
| 2026-11-18 | CRM language switch Phase 2: every remaining CRM page; dates and numbers in the chosen language | yes, 2026-11-18 |
| 2026-11-18 | Staff feedback on customer / contract pages: active and inactive contracts as separate lists (inactive folded), contract page in two columns (grouped details · notes and activities with the note box on top), back from a contract goes to its customer, «+ یادداشت» button jumps to the note box, edit panel folded, long ticket lists shortened | yes, 2026-11-18 |
| 2026-11-18 | Every back button returns to the page the user came from (browser history; fallback to the matching list or the customer); detail pages show two columns based on the space next to the side menu (customer page now at normal laptop widths) | yes, 2026-11-18 |
| 2026-11-18 | Old-CRM records without a name (points, consultation details …) show their topic / type / table · date instead of an ID fragment (`recordName`, `<RecordName>`); in English / German, mixed Persian-Latin inline text keeps its own direction | yes, 2026-11-18 |
| 2026-11-18 | CRM base font 15px instead of 16px (`html.ops-theme`, text and spacing scale together; public site unchanged) | yes, 2026-11-18 |
| 2026-11-18 | New staff role MARKETER «مارکتینگ» + menu section «مارکتینگ» (lead reports, analytics). Marketing data only for ADMIN / MARKETER: lead funnel and conversion rates on the leads page, traffic-source column and box, Google Ads click id, score reasons with conversion rates; analytics no longer for ADVISOR (ANALYST keeps it). Database: enum UserRole + MARKETER | yes, 2026-11-18 |
| 2026-11-18 | Lead reports (marketing): same KPIs by source / medium and by campaign, from the old CRM UTM fields (new_utm_*); leads without UTM as «(not set)» per «نحوه آشنایی»; coverage line (only leads from the new site carry UTM) | yes, 2026-11-18 |
| 2026-11-20 | Google approved the Play upload-key reset; Android build 2.0.0 (25), signed with the new upload key (fingerprint checked), uploaded to Play **internal testing as a draft** (not rolled out). Note: Play API calls from the laptop only work through the local proxy (direct = Google 403) | yes (Play draft) |
| 2026-11-20 | App API switched on for the closed test (owner): `APP_ENABLED=true`, `APP_BETA_EMAILS` = 2 owner addresses; checked /api/v1/me = 401, non-invited e-mail refused | yes (server settings) |
| 2026-11-23 | Sign-out no longer sends users to 0.0.0.0 (`signOut({ redirectTo })` + server `AUTH_URL=https://tarefe.de`, `AUTH_TRUST_HOST=true`). CRM on slow / throttled connections (staff in Iran): menu links no longer prefetch every page, no Google Tag Manager on /ops. Proxy log showed Iranian requests reach the server and succeed but arrive in ~20 s bursts (network throttling on the way) | yes, 2026-11-23 (server .env backup: .env.before-authurl-20261123) |
| 2026-11-23 | **Cloudflare test for staff in Iran: `ops.tarefe.de`** = same site through Cloudflare proxy (DNS record created via the server's Cloudflare token, certificate via certbot dns-cloudflare, OpenResty `/opt/tarefesite/nginx/conf.d/ops-tarefe.conf`, noindex). Script files served from Cloudflare cache (HIT). Auth route now takes the public address from X-Forwarded-Host (tarefe.de / ops.tarefe.de), AUTH_URL removed again, AUTH_TRUST_HOST=true (.env backup .env.before-authtrusthost-20261123); sign-out checked on both hosts. Note: `crm.tarefe.de` already exists and points to another server (85.215.240.130) — not ours, untouched. Undo test: delete ops-tarefe.conf + reload, delete the DNS record | yes, 2026-11-23 |
| 2026-11-23 | **Staff CRM moved to `ops.tarefe.de`** (owner: much faster through Cloudflare). OpenResty on tarefe.de: `location ^~ /ops` → 302 to ops.tarefe.de (backup `/opt/tarefe.de/tarefe-next.conf.before-ops-redirect-20261123`); CRM menu: sign-out → /login on ops.tarefe.de, «back to website» → https://tarefe.de/fa. Public site and customer portal stay on tarefe.de | yes, 2026-11-23 |
| 2026-11-28 | **CRM batch (local only)**: record pages (customer, contract, lead, ticket) now show the old CRM's own form — its sections, field order and labels, filled fields only, packed into 1–3 columns (`CrmFormSections`), so more fits on one laptop screen; HTML in Dynamics text fields shown as plain text. Tasks can be **reassigned** or **shared**: old-CRM tasks/calls/appointments via Dynamics assign + GrantAccess/RevokeAccess (shares mirrored in new table `crm_shares`), site tasks via new table `task_shares`; «my tasks» include shared ones; quick-add task can pick an assignee. Persian UI says «سرنخ» instead of «لید» like the old CRM | yes, 2026-11-29 |
| 2026-11-28 | **Excel-style column menus (local only)** on the old-CRM lists — customers, contracts (deadlines + all), tickets, leads, tasks: a ▾ button on each column header → sort A→Z / Z→A (dates: oldest / newest first), tick values from a searchable list with counts (incl. «(خالی)»), or «contains» text; date columns get a from / to range (Berlin calendar day). Works on the whole list in the database, not just the visible page; state in the URL (`s`, `v_<col>`, `c_<col>`, `f_<col>`, `t_<col>`) so paging, search and back keep it; active filters shown as removable chips. Code: `lib/crm/table-query.ts` (column SQL registry, `crmList`), `components/crm/ColumnMenu.tsx`. Search on contracts / tickets / leads no longer stops at 1,000 matches. Not yet on the smaller site-only tables and reports | yes, 2026-11-29 |
| 2026-11-28 | **Column menus on every CRM table + clearer record pages (local only).** Menus now also on the site lists (contracts, tickets, form leads, site-only customers), applications, referrals, team, old-CRM sync + automations, lead funnel, lead reports (3 tables), lead queue — lists loaded in full are sorted / filtered on the server in memory (`memoryTable`, URL keys prefixed when a page has several tables: `u.`, `f.`, `k.`, `o.`, `y.`), number columns sort numerically. Record pages (staff feedback: cramped, sections not distinguishable): every block is a `Panel` (white card, tinted title bar); the old-CRM form is one panel «اطلاعات CRM قدیم» with each section as its own block (purple-marked heading + hairline, column rules between columns), label 12px grey above a 14px semibold value, more space between fields | yes, 2026-11-29 |
| 2026-11-28 | **Sales-team feedback (meeting recording, local only).** (1) **Active contract = open only** (statecode 0); won (commission earned, contract over) and lost are both inactive — customer page split, contracts «فعال»/«پایان‌یافته» filter, cancellation-deadline view and my-work deadlines now use open only (referral voucher rule and the portal's contract status NOT changed — owner to decide). (2) Customer «توضیحات» (Dynamics description) shown at the top beside the details. (3) Full IBAN (groups of 4) + BIC instead of the masked one. (4) **«تاریخچه تغییرات»** per record = the old CRM's Audit History, read live (audits + RetrieveRecordChangeHistory, paired newest-first; `lib/dynamics/audit.ts`, page /ops/old-crm/[entity]/[id]/history; button on customer, contract, lead, ticket). (5) Lead page: timeline beside the form at the top. (6) **Saved views** on customers / contracts / tickets / leads / tasks: ready-made (active customers = has an open contract, without current contract, my customers, open contracts, Angebot, registered today, closed today, my contracts / tickets / leads, overdue …) + each person's own («ذخیره این نما», new table `saved_views`). Column-menu value counts now follow the other column filters (e.g. today's contracts per colleague). Contracts list: «ثبت» (created) column. (7) Activity timeline entries as cards with the person's initials, larger text. (8) Customer page tabs: همه / اطلاعات / قراردادها / تیکت‌ها / تاریخچه / سایت و اپ / تسک‌ها و سایر. (9) Labels: checked — the old CRM's forms only have English (1033) labels, so ours are identical; the "errors" seen were the dev-only notice, no runtime errors | yes, 2026-11-29 |
| 2026-11-28 | **Points retired in the CRM (owner) + referral rule on the new «active» (local only).** Customer and contract pages no longer show points; the old-CRM form view hides the points fields and the gold / silver level (`new_customer_type`, `new_star`, `new_total_point*`, `new_point_desc`, `new_opp_point`). Referral voucher: the referrer's «active contract» = an open one (statecode 0), as everywhere else; won no longer counts. Customer portal / app contract status unchanged (won still shown as ACTIVE there) | yes, 2026-11-29 |
| 2026-11-29 | **211 incoming insurer letters filed in the old CRM (one-time, owner-approved).** 242 PDFs from the owner: text read (241 had a text layer), customer found by searching every CRM customer name in the letter (+ postcode / street / e-mail), contract by the printed Vertragsnummer (72) or same insurer + product (83), else on the customer (56); 31 unclear ones left out for a person. Each = one note «نامه رسیده: type – insurer – date» with the PDF (Dynamics' own plugin then moves the file to cdn.tarefe.de, link in the note). Duplicate check by file name / size found none; the deeper CDN-content check was skipped on the owner's word. Uploads from the laptop fail for files > a few KB (NTLM POST 401/100), so the run was done once from the website container on the server with the site's own login (httpntlm); package deleted from the server afterwards. Review list: docs/letters-review (local only) | yes (data in the old CRM) |
| 2026-11-29 | **Document inbox «صندوق مدارک» (local only)** — owner's spec: upload any number of PDFs / photos (one request per file, ≤ 15 MB); text read with unpdf (no OCR yet: photos / scans go to «بدون صاحب»); customer matched by every CRM customer's full name in the letter + postcode / street / e-mail, contract by the printed number, else same insurer + product (`lib/crm/doc-inbox`); tabs پیشنهادها (always a person's click; «ثبت همه مطمئن‌ها» for contract-number matches) / بدون صاحب (pick customer by search, note, refer to a colleague = site task, archive) / ثبت‌شده (undo + «نمایش به مشتری» switch) / بایگانی (restore). Filing = note «نامه رسیده: …» with the file in the old CRM (`fileInboxNote`); undo deletes only a note the inbox made (prefix + record checked, `revertInboxNote`, new `crmDelete`) — the one exception to «never delete in Dynamics», owner asked for undo. Same file uploaded twice → archived as duplicate (SHA-256). Filed + «نمایش به مشتری» → appears in the customer's portal / app documents (customer-link projection). New table `inbox_documents`; dependency unpdf 2.2.0. Open to all CRM roles; menu «صندوق مدارک» | no |
| 2026-11-29 | **Deployed all CRM changes since 2026-11-28** (record-page redesign, column menus + saved views, task assign/share, sales-team feedback, points retired, document inbox). `db push` on prod: task_shares, crm_shares, saved_views, inbox_documents. Code backup `/opt/tarefe.de/app-src-backup-20261129.tgz`. Checks: /fa 200, tarefe.de/ops → ops.tarefe.de, /ops + /ops/inbox → login, /api/v1/me 401, non-invited e-mail → not_invited, no errors in the log | yes, 2026-11-29 |
| 2026-11-29 | «درخواست‌ها» (applications) hidden from the CRM menu (owner: not used while contracts are recorded in the old CRM); /ops/applications still works by its address | yes, 2026-11-29 |
| 2026-12-03 | **211 filed letters updated in the old CRM (owner OK)**: each note now titled like the operators' own («#Vertrag» 135 policies, «#SEPA» 1, else «نامه رسیده: …») with a Persian summary (kind, insurer, product, number, plate, dates, amount, «نیاز به اقدام»; rule-based, `lib/crm/doc-inbox/summary.ts`, no AI) — the CDN link kept; **207 follow-up tasks** for the customer's owner (elham 77, ali 67, sara 44, hana 17, raha 2) on the same record, due Fri 2026-12-04 10:00; none for Tarefe's own 4 outgoing e-mails. Run from the web container; log with each note's previous text + task ids: docs/letters-review/backfill-log.json (local). QC sheet (25 sample) and the 31 unassigned letters: docs/letters-review | yes (old CRM data) |
| 2026-12-03 | **Document inbox: summary + follow-up task (local only)** — summary on upload (shown on the card, written into the note), note title = operator tag (#Vertrag / #Rechnung / #SEPA) else «نامه رسیده: …», checkbox «تسک پیگیری برای مسئول مشتری» (on by default, off for Tarefe's own outgoing e-mails) → task for the customer's owner due the next working day 10:00 Berlin (`createInboxTask`); undo also cancels that task (statecode cancelled, never deleted); inbox records recognised by a mark line in note / task text. Reading: number stops at a date, insurer = the one named first. New columns on inbox_documents: summary, outgoing, followUp, crmTaskId | no |
| 2026-12-03 | **135 policy notes corrected after operator feedback (owner OK «yes do 1-4»)**: note text back to only the file link under «#Vertrag» (no summary); their follow-up tasks cancelled where still open and made by the inbox (128 cancelled, 7 already handled by operators left as they were; nothing deleted); empty Vertragsnummer filled from the policy on the contract (51 set, 19 already had one, kept). Log `docs/letters-review/policy-fix-log.json`. Found: 42 policies of the 2026-11-29 batch were filed on the customer although a matching contract exists (that batch's matching missed AUXILIA / Allianz letters and contracts created after the snapshot) — list `docs/letters-review/Policies-on-customer-not-contract.xlsx` (20 sure → proposed move to the contract, 21 operator picks, 1 customer without contracts); waiting on owner's OK before moving notes. Inbox rules (policy = tag + file only, no task, fill empty number) still to build | data in old CRM, yes |
| 2026-12-03 | **20 policies moved from the customer onto their contract in the old CRM (owner: «do as you see fit»)** — the clear ones from `Policies-on-customer-not-contract.xlsx` (contract number in the letter, or the customer's only contract with that insurer + product); note re-pointed (edit, nothing deleted), empty Vertragsnummer filled (2 set, 3 kept). Log `docs/letters-review/policy-move-log.json`. The other 21 are for the operators to place (list) | data in old CRM, yes |
| 2026-12-03 | **Document inbox: policy rules** — a policy («#Vertrag») is filed as tag + file only (no summary text, like the operators' notes), never gets a follow-up task, and fills the contract's Vertragsnummer from the letter when that field is empty (`fillContractNumber`; new `inbox_documents.numberSet`, emptied again on undo while unchanged). Undo recognises a text-free policy note by its stored id + «#Vertrag» title | yes, 2026-12-03 |
| 2026-12-04 | **Hamid Eshaghi's 10 AI-made policy notes (2026-11-28) tidied, owner OK «yes do both»**: long titles «#Versicherungsschein – …» shortened to the operators' plain «#Versicherungsschein» (files all open, edit only); our 6 «#Vertrag» notes that held the same letter on the same contract deleted (only notes our batch made: subject, record and time checked) so each policy is there once. A 7th contract holds a different letter of ours (international insurance card) — kept. Log `docs/letters-review/hamid-notes-fix-log.json` | data in old CRM, yes |
| 2026-12-04 | **Document inbox: contract update on policies + tasks only for important letters (boss's comment via owner, owner OK «build and deploy»)** — policy filed on a contract shows «تغییر در قرارداد هنگام ثبت» with ticks: «پلیسه دانلود شد» yes (`new_police_downloaded`), empty Vertragsnummer from the letter, start / end date (`new_startdate` / `new_dateend`, DateOnly user-local → Berlin midnight) when the letter's differs by more than a day (operators write the day before «Ablauf 01.01.»); a date > ~4 months off is shown unticked (renewals, scrambled AXA forms). Only the contract's own start is read (not «gültig ab»; Allianz layout handled). `applyContractChanges` reads live values and writes only real changes; `inbox_documents.crmChanges` keeps the old values, undo puts them back while unchanged. Follow-up task by default only for important letters (`IMPORTANT_KINDS`: اخطار پرداخت، تأیید لغو / لغو قرارداد، خسارت, or asks for documents / payment / signature — Ms. Saadati may extend the list); others only when ticked; policies never. Measured on the 93 batch policies on a contract: start same 78 / differs 9, end same 44 / differs 3 | yes, 2026-12-04 |
| 2026-12-04 | **Earlier letters brought in line with the new rules (old CRM data)**: 39 open follow-up tasks of not-important letters cancelled (6 already handled by operators, left; 27 tasks for cancellations / claims kept); «پلیسه دانلود شد» = yes on 64 contracts with a filed policy (47 were already yes). Log `docs/letters-review/tasks-police-cleanup-log.json` | data in old CRM, yes |
| 2026-12-04 | **Inbox: 45 letters uploaded 2026-12-03 14:07–14:09 UTC (before the summary feature) had no summary** → no policy detection, no contract-change list, task box ticked by the old default. Summary / outgoing / task default recomputed from their stored text on prod (our table only) — done. Two code fixes found on them (deployed 2026-12-04): Fonds Finanz letters addressed to «Tarefe GbR» were taken for Tarefe's own outgoing letters (now only «Tarefe GbR» as the very first line = sender); new kind «هشدار خطر لغو (Stornogefahr)», important (task) | yes, 2026-12-04 |
| 2026-12-04 | **Inbox «ثبت همه مطمئن‌ها» showed «Something went wrong» (owner's report)** — the run (33 letters into the old CRM, ~7 min) outlived the 60 s proxy timeout; the server finished it anyway (all 33 filed, none twice). Fix: the button starts the run in the background (`after()`), answers at once, and the inbox page shows «در حال ثبت دسته‌ای: x از y» / finished / stopped (`doc-inbox/bulk-state.ts`); one run at a time; a letter filed meanwhile by someone else is skipped | yes, 2026-12-04 |
| 2026-12-04 | **Site unreachable ~15:04–15:19 Tehran time during that deploy** — the server itself never went down (uptime 233 days, deploy finished 11:32 UTC); from the laptop the direct route to 87.106.38.19 failed (ping / ssh time out, only the local proxy works) and Cloudflare answered 522 for some minutes. SSH now via the SOCKS proxy (`ProxyCommand=connect -S 127.0.0.1:10808`). Seen in the kernel log: the web container's next-server was OOM-killed once at 11:01 UTC (≈1 GB cgroup limit, libvips image worker) and restarted itself — to look at | — |
| 2026-12-04 | **Website memory**: next-server had been OOM-killed 6× in 3 days at the web container's 1 GB cap (2 Dec 22:32, 3 Dec 20:51, 4 Dec 02:00 / 09:49 / 10:39 / 11:01 UTC — not the bulk filing, which ran 11:19–11:26 with none), half of them inside libvips (next/image resizing); memory sat at ~680 MB 30 min after a start. Now: `mem_limit: 2g`, `NODE_OPTIONS=--max-old-space-size=1280` (V8 cleans up before the cap), `VIPS_CONCURRENCY=1`. Server compose edited (backup `docker-compose.yml.before-mem-20261204`), container recreated from the same image (no build), repo `deploy/docker-compose.yml` matches | yes, 2026-12-04 |
| 2026-12-04 | **Inbox: letters «without owner» after the 300-file upload (owner's report)** — 30 of the day's letters had no customer. Cause: matching was name-only; a letter whose name is spelled differently («Sedighi» / «Sediqi»), shortened, a company, or a machine-made BiPRO letter got no owner even with a known contract number printed in it. Fix (`doc-inbox/match.ts`): when the name finds nobody or several people, a contract number printed next to a number label that belongs to exactly one CRM customer decides (placeholders 000000/XXXX and numbers on several customers ignored; only labelled numbers, because two CRM contracts carry an insurer agent number — 019135-000 VHV Seat, V90803001452 BavariaDirekt BMW X1 — that appears in many letters: data to correct). Reader: labels «Versicherungsnr» / «Police-Nr», names from «Vorname: … Name: …». Dry test on the 29 readable no-owner letters: 16 now found. Checked too: no filed letter went to a wrong customer (5 apparent cases = one contract linked to two family members). Not a bug: 1 scan without text, 5 near-empty files, 4 copies of one Allianz letter. Re-match run on prod 2026-12-05 (inbox table only): 15 of the 16 now PENDING with customer + contract (Mohsen Tajik's letter not matched yet) | yes, 2026-12-05 |
| 2026-12-05 | **Server froze during deploys (2026-12-04 afternoon ~15 min, evening until a hard reboot in IONOS on 2026-12-05 ~05:35 UTC)** — cause: `docker compose build web` on the live host (7.6 GB RAM, no swap); next build runs several workers + native code, the Dockerfile NODE_OPTIONS cap covers only one V8 heap, so memory ran out and the whole host stalled (site, old CRM, MySQL, SSH). The afternoon one was wrongly blamed on the laptop route at first. Fix: builds only via `deploy/build-capped.sh` (on the server `/opt/tarefe.de/build-capped.sh`): BuildKit container capped at 3 GB / 2 CPUs, nice 15, watchdog stops the build if host MemAvailable < 1 GB, then `compose up -d --no-build web`. First capped build: builder peak 1.9 GB, host never under 3.9 GB free, site stayed up. Plus (owner OK): 4 GB /swapfile, in fstab, vm.swappiness=10. Backup service now waits for pg_isready and deletes a failed dump (after the reboot it had left an empty 0-byte dump that broke the local backup) | yes, 2026-12-05 |
| 2026-12-06 | **Backups: can they be opened without the server? (owner's question)** — all three ran last night (nightly DB dump, off-site `tarefebackup` 03:30 UTC + weekly check, old restic `tarefe` 03:00 + maintenance). Tested from the laptop with restic 0.17.3: the off-site backup opens and a file was restored — but ONLY with the server's password; the owner's saved `restic-password.txt` was wrong (renamed «OLD … DOES NOT open the backup»). The old backup (WordPress / old CRM / MySQL) had its keys only on the server — now copied too, and it opens. Laptop folder `C:\Pourya\Tarefe\Backup server` now has both key sets, restic.exe and «README - how to restore.txt» for DevOps. To do (owner): rotate the HiDrive S3 key of `tarefebackup` (shown in a chat log by mistake), then update `/opt/tarefe.de/offsite.env` and the laptop file | — |
| 2026-12-07 | **Document inbox: wrong summaries, letter types and contract changes fixed by hand (owner: "just fix them manually using API", no deploy)** — the rule-based summaries were often wrong (bills read as policies, cancellation confirmations as policies, our own Fonds Finanz cancellation requests as cancellations, AUXILIA bill amounts taken from one line item, junk in contract numbers, birth dates as letter dates). (1) 17 contracts where filing a non-policy letter had changed start / end / number fields: put back in Dynamics where the value was still the inbox's (17/17 verified). (2) All 346 letters re-read: 201 summarised by hand, 145 from checked fixed-format templates; `inbox_documents` summary + docType (new German labels, e.g. Kündigungsbestätigung, Mahnung / Zahlungsstörung, Kündigung (unser Auftrag über Fonds Finanz), Versicherungsschein – Nachtrag) + docDate (44 birth dates replaced by the letter date) + follow-up default on unfiled letters. (3) Dynamics, inbox-made records only: 226 of 248 notes rewritten (22 were already right; subject + text, file link and CRM-number line kept), 23 open tasks rewritten, 21 open tasks with no action needed cancelled (our own requests, information letters), 47 tasks already closed by operators left alone. 44 filed letters need action but have no task — listed to the owner, none created. Scripts and plan in the session scratchpad; no code change | data only, not deployed |
| 2026-12-07 | **Inbox: team's filing rules (WhatsApp via owner) applied to the data** — rules: policies set contract number / plate / car model / start-end / HSN-TSN / SF-Klasse (other lines: number + dates); bills: no task, only a note with a real description; our own letters to Fonds Finanz: not needed in the CRM, no task; important letters: state the exact problem. Checked: every inbox note has its file. 25 filed policies compared with their contracts: all match except 2 plates, corrected with owner OK (Citroen C1 AS-6197131374 H-JC 140 → H-RS 4819 after Allianz reinstatement with new car data; Mitsubishi Eclipse LM - FS 22 → LM-FS 22E). 9 bill summaries / notes: action line made a plain «نکته» (no open bill tasks existed). Own letters: 43 filed notes left (owner's choice), 4 unfiled ones archived in our inbox. Rules saved for the code fix (summary / noteText / proposedChanges still need them; no deploy yet) | data only, not deployed |
| 2026-12-07 | **Inbox: 36 follow-up tasks created in Dynamics (owner: «create»)** for filed letters that need action but had no task (bills excluded per the team rule): on the letter's contract (1 on the customer), for the customer's owner, due 08.12.2026 10:00 Berlin, same shape as the app's inbox tasks (mark in the text); task ids stored in `inbox_documents.crmTaskId`, so undo cancels them | data only, not deployed |
| 2026-12-07 | **Inbox: the 78 waiting letters filed into Dynamics (owner: «file those too»)** — each match checked first against the letter (33 by plate, 1 by contract number, 44 by the customer's full name in the letter); 3 contracts the app had guessed were wrong and were corrected (Porsche Panamera instead of Renault Scenic, Amirabbas Esmaeili's and Soheil Rezaei's own Zahnzusatz); 1 VHV card filed on the customer (two VHV cars). Notes with the PDF uploaded from the web container (package removed afterwards), all 78 moved to the CDN by the CRM plugin; 23 policies: «پلیسه دانلود شد» + empty Vertragsnummer filled (17), dates already right; car policies: plate / HSN-TSN / SF / dates all already matched the contract; 5 follow-up tasks (due 08.12.); `inbox_documents` marked FILED with note / task ids and contract changes (undo works). Not filed: 1 weak match (INTER copy), 13 without a sure customer (incl. 4 unreadable scans, Mohsen Tajik, 2 with several same-name customers) | data only, not deployed |
| 2026-12-07 | **Inbox: 8 more letters filed + 1 letter that never reached the inbox (owner: «file those you can»)** — customer found by contract number / plate / company in the CRM: Provinzial bill (Hatron GmbH → Ghorashi's Betriebshaftpflicht), AUXILIA continuation form (Taheri Pasand, task), DA Direkt bill (Ali Hoseini's Golf, by plate), AXA acceptance + application K-DA 8384 (Shabnam Sarvi's Toyota Aygo 2027), Allianz policy FB EN 127 (Elnaz Fotoohi, on the customer: no 2027 contract yet), AXA broker-change letter (Ali Hajmohammadkarimi Akbarabad, task), INTER copy (Salome Alihadad, task). The owner's folder Downloads/docs had 346 PDFs: 344 in the inbox, 2 never uploaded — an AXA bill with 326,28 € arrears (Sadeq Walizada, filed as «#Rechnung» note on his Mercedes GLA contract, no inbox record) and our own Fonds Finanz cancellation request (not needed). Left: 6 letters (4 damaged scans with no legible name / number, an empty Continentale form, an AXA letter for «S&S GbR», not in the CRM) | data only, not deployed |
| 2026-12-09 | **47 new letters (owner's folder Downloads/Dokumente (4), never uploaded to the inbox) filed straight into Dynamics (owner: «do the process for this file»)** — same process as the inbox, no inbox records: 42 letters filed as notes with the PDF (uploaded from the web container, package removed; all moved to the CDN by the plugin), each on its contract found by the printed contract number (40), Khakinahad's new Concordia Zahnzusatz contract (by name), and Masume Ebrahimi's AXA Audi A4 (AXA asks for an application for MO-SI 255, probably the same car re-registered); Farshid Dolabi's AXA warning on the customer (two contracts share the number). Summaries by the checked templates (24) and by hand (20); 38 follow-up tasks for the customer's owner due 10.12.2026 10:00 (none for the final bill, the claim information letters and the VHV Hausrat continuation). Mostly payment problems: 16 Allianz / EUROPA failed debits, 3 AXA Stornogefahr, VHV cancellation for non-payment (Zamani Foroushani, 401,57 €), BavariaDirekt / Verti / ROLAND / VHV reminders; 5 cancellation confirmations; VHV refuses Taghi Rezaei's late cancellation. Not filed: 2 of our own Fonds Finanz cancellation requests (team rule), 1 exact copy (Nourmohammadan VHV), 2 copies of an Allianz double-insurance letter for AS-9719877903 (no name; number not in the CRM; Allianz cancels from the start if no answer by 18.12.2026) | data only, not deployed |
| 2026-12-09 | **153 new letters (owner's folders Downloads/Dokumente (1) (1) and (2) (1), 164 PDFs) filed straight into Dynamics (owner: «do these too»)** — same process as Dokumente (4): each letter read, Persian summary in the team's style, matched by contract number / plate / name (checked by hand where several customers), notes with the PDF (now on the CDN): 139 «#Rechnung» (bills, no task; arrears / transfer / termination right as «نکته»), 5 «#Vertrag» (Nachträge, file only), 9 «نامه رسیده: …»; 2 tasks due Thu 2026-12-10 10:00 for the customer's owner (Helvetia claim documents, ERGO previous-insurer proof within 4 weeks). 1 letter on the customer (Reza Salimi's VHV first bill DU-OA 149: no contract yet). Not filed (team rule): 11 of our own Fonds Finanz change requests → moved to a `not-filed` subfolder in each folder. Duplicates checked by checksum and filename: none | data in old CRM, yes |
| 2026-12-09 | **Document inbox reads letters with AI (owner: «change the inbox to an AI API based feature … like what we are doing here»; the CRM manager disliked the rule-based reading)** — `lib/crm/doc-inbox/ai.ts`: Claude (claude-opus-5-5, structured output) gets the PDF / photo itself (scans too) and returns kind, German doc type, insurer, Persian title / facts / action, letter date, contract numbers, plates, customer name, postcode; summary = title / facts / «نیاز به اقدام» (or «نکته» on bills); title's first word kept in line with the kind so the note tag stays right (#Rechnung / #Vertrag / #SEPA). Task only when an action is needed and not a bill / policy / own letter. Our own Tarefe / Fonds Finanz requests → archived with a comment (restorable). Matching in code (`matchAi`): contract number, else plate, open before closed, newest year; several customers → waits for a person; else the old name / postcode match with the name Claude read. Runs after upload in the background, 3 at a time, progress on the page; button «خواندن دوباره با هوش مصنوعی» re-reads all waiting letters. Filing still one click (or «ثبت همه مطمئن‌ها»). Without ANTHROPIC_API_KEY the old reading stays. New dependency @anthropic-ai/sdk. Tested 2026-12-09 after the owner added credit: 26 letters of the Dokumente batch read (4–12 s each), summaries correct and more detailed than the hand-made ones (e.g. old Allianz arrears found by itself); matching picked the hand-checked contract in 24 of 25 (2 fall back to the name match as meant); fixed after the test: «نکته: نکته:» doubled, ERGO numbers printed with a leading zero (digits compared without leading zeros). Model: **Claude Haiku 5.5** by default (owner: «less than 0.5 cent» a letter; measured 0.16 cent on 26 letters vs ~6 cent Opus 5.5, ~3 cent Sonnet 5.5; Sonnet 4 is retired) — same numbers / plates / names as Opus, matching = hand-checked contract on all 22 with a CRM number or plate, 2 own Fonds Finanz letters recognised, tasks exactly the 2 expected; bank details kept out of the text; `INBOX_AI_MODEL` env switches the model. The API is blocked from the owner's laptop without the proxy (the German server is fine) | yes, 2026-12-09 |
| 2026-12-09 | **Customer page: operators' feedback (Sara Yousefi)** — (1) each contract card shows its own owner («مسئول») under the title instead of last in the grey details line (contracts of one customer can belong to different colleagues; checked: Feredoon Rezaie's 11 open contracts are all Sara's in Dynamics too); (2) open old-CRM tasks coloured like Dynamics: due today or overdue red, later blue (new «info» colour), on the customer's open-task list, under each contract card (that contract's open tasks with owner) and in the history; (3) **«ویرایش اطلاعات و توضیحات»** under the customer header: description, first / last name, birth date, e-mail, mobile, phone, street, house no., postcode, city, IBAN, BIC — pre-filled, only changed fields sent, checked (e-mail, IBAN, date, last name not empty), written to Dynamics first and read back, logged with old → new value (`updateContact`). Not checked in a browser (local database not running; page needs the CRM mirror) | yes, 2026-12-09 |
| 2026-12-09 | **Deployed (owner: «deploy all but be careful not to overload the server»)**: AI document inbox + customer-page changes; 17 changed files copied over (server code checked first: only today's changes differed; backup `/opt/tarefe.de/app-src-backup-20261209.tgz`), ANTHROPIC_API_KEY added to `/opt/tarefe.de/.env` (sent over ssh stdin, never shown), new package @anthropic-ai/sdk; built with build-capped.sh (lowest free memory during the build 2.5 GB, DEPLOY_OK); checked: site answers, key + SDK in the container, test call to Claude from the server OK | yes |
| 2026-12-09 | **Browser check of /ops after the deploy (owner: «check whole pages via browser, it has some bugs»)** — 20 list pages + sample customer, contract, ticket, lead and old-CRM record pages scanned for raw HTML, entities, undefined/null/NaN, unfilled placeholders, error texts. Fixed: (1) the description in «ویرایش اطلاعات و توضیحات» showed Dynamics' rich-text HTML (owner's screenshot) — now edited as plain text and written back as Dynamics' own `<div>` HTML, unchanged text not re-sent; (2) old-CRM record pages (`/ops/old-crm/<table>/<id>`) showed HTML fields raw — now plain text with line breaks; (3) note texts showed the file plugin's «##https://cdn.tarefe.de/…» as a cut-off address — now a file button (PDF / JPG …); (4) date-only fields (birthday) showed a time «۱:۰۰» — date only. Deployed 2026-12-09 (6 files, server code backup `app-src-backup-20261209b.tgz`, build-capped DEPLOY_OK); checked live: no raw HTML or file markers on the sample pages, file buttons shown, birthday without time | yes |
| 2026-12-11 | **Tasks: bulk actions, cancel, contract owner (Sara Yousefi's feedback: «we assign 30–40 tasks to each other or move several to another day — one by one?», «automatic tasks we only cancel — there's no cancel», «how do we assign a contract?»)** — `/ops/tasks` (old CRM): a tick box per row + «select all on this page», a bar for the ticked tasks: assign to a colleague, move to a day (each keeps its Berlin time of day; none → 09:00; appointments keep their length), done, cancel — three at a time against Dynamics, each written + logged on its own, result «x of n done» with the reasons for failures, max 100. «لغو» next to «انجام شد» on /ops/tasks, «کارهای من» and the customer page (Dynamics «Canceled», never deleted; asks once). Contract page header: «مسئول: <owner>» with «واگذاری» next to it (before only in the folded edit panel). `cancelActivity`, `rescheduleActivity` (write.ts), `bulkCrmActivities` | yes, 2026-12-11 (9 files, server backup `app-src-backup-20261211.tgz`, build-capped DEPLOY_OK) |
| 2026-12-11 | **Laptop → server route down ~1 h**: the VPN's exit address 191.40.4.150 couldn't reach 87.106.38.19 on any port (ssh, http); the site worked through Cloudflare (ops.tarefe.de). Not a firewall ban (fail2ban / iptables / firewalld: nothing for that address). Fixed by the owner switching the VPN server (new exit 64.49.15.248). Lesson: when ssh times out, compare the proxy's exit address with and without the proxy and ask the owner to switch VPN server | — |
| 2026-12-11 | **Elham Mohammadi (elhamnosoohi0@gmail.com) made Lead manager (owner: «it is her email make her lead manager»)** — the team page refused the e-mail because it was a CUSTOMER account (signed up 2026-12-10; 4 contracts, 2 documents of her own, still linked). Role changed in the database: CUSTOMER → LEAD_MANAGER, same login and password | yes (data) |
| 2026-12-11 | **Team page: customer account → staff flow (owner: «I need a flow for these situations in my admin panel»)** — adding a member whose e-mail is a customer account now shows that account (name, e-mail, created, its contracts / documents) with «تبدیل این حساب به کارکنان» + role; keeps login, password and own data; ADMIN only, only from CUSTOMER, activity log `promoted_to_staff`. Other taken e-mails: same message as before | yes, 2026-12-11 (3 files, server backup `app-src-backup-20261211b.tgz`, build-capped DEPLOY_OK) |
| 2026-12-11 | **AI inbox: damaged PDFs get a plain message** — one scan from 04.12 (a7b2cd22-….pdf) lists 8 pages but 6 page objects are missing from the file itself (the laptop original is byte-identical, so not an upload fault); Claude refuses it ("PDF specified was not valid") and the inbox showed the raw API error. Now: «فایل خراب است: <file name>» in the banner and a reason on the letter telling the team to get a sound copy from the sender. That letter's reason was set by hand in the database | yes, 2026-12-11 (15 files with the assign/share change, server backup `app-src-backup-20261211c.tgz`, build-capped DEPLOY_OK, no errors in the log after start) |
| 2026-12-11 | **Assign + share for leads, customers, contracts, tickets — one by one and in bulk, as in the old Dynamics (owner: «make it as old dynamics. create assign and share options for others too»)** — Dynamics' own relationship settings were read: assigning / sharing a customer also moves / shares its phone calls, appointments, tickets and child contacts (not its contracts or tasks); a contract or ticket takes its calls and appointments; a lead nothing. We write the owner / GrantAccess to Dynamics and Dynamics cascades itself; a quick sync of those tables follows an assign, and shares are recorded in crm_shares for the record and its open cascaded calls / appointments / tickets. UI: tick boxes + a fixed bulk bar (colleague → «واگذاری» / «اشتراک») on /ops/customers, /ops/contracts (both views), /ops/tickets, /ops/leads; the tasks bar got «اشتراک» too; the edit panel on every customer / contract / lead / ticket page has «اشتراک با…», the shared-with chips (× = RevokeAccess) and a note on what moves along. Lists filtered to an owner also show what was shared with them (contracts, tickets, leads; the customers list filters by owner name, so not there yet) | yes, 2026-12-11 (15 files with the assign/share change, server backup `app-src-backup-20261211c.tgz`, build-capped DEPLOY_OK, no errors in the log after start) |
| 2026-12-11 | **Inbox updates itself while the AI reads / a bulk filing runs, and nothing can be filed before the AI has read it (owner: the notes only appeared after a reload, so letters were filed meanwhile)** — new `InboxLiveRefresh` (refresh every 6 s while running, once more at the end; only while the tab is visible), a second refresh 2.5 s after the last upload; «ثبت همه مطمئن‌ها» hidden while the AI reads and refused server-side; filing one letter still marked «در حال خواندن» is refused while the queue runs. Today 36 letters were filed while still waiting for the AI (their Dynamics notes carry the rule-based summary) | yes, 2026-12-11 (8 files, server backup `app-src-backup-20261211d.tgz`, build-capped DEPLOY_OK) |
| 2026-12-11 | **«مسئول: … · واگذاری / اشتراک» at the top of customer and contract pages (owner: «where are the assign and share options?» — they were only in the folded edit panel at the bottom)** — new `OwnerShareHeader`: owner, who it is shared with, and a fold-out with assign + share (same Dynamics writes). Replaces the contract header's assign-only fold-out | yes, 2026-12-11 (8 files, server backup `app-src-backup-20261211d.tgz`, build-capped DEPLOY_OK) |
| 2026-12-11 | **Logout during uploads — diagnosis running**: the app log shows `JWTSessionError: Failed to base64url decode the ciphertext` from the request after the first upload on, i.e. the sign-in cookie arrives mangled (not expired, not a key problem; our code never writes it). TEMPORARY OpenResty `log_by_lua_block` in `/opt/tarefesite/nginx/conf.d/ops-tarefe.conf` logs cookie NAMES and LENGTHS (never values) for /ops, /api/auth, /login as `CKDBG` lines (error level, docker logs openresty); backup of the conf: `/opt/tarefesite/ops-tarefe.conf.bak-20261211`. Remove it after the cause is found. The 142-letter upload at ~11:55 went through without a logout. 12:06:59 (first requests after the 12:06:15 restart): a session cookie of normal length (518) that the old process had accepted for hundreds of requests since 11:58 was refused by the new process with the same base64url error; Auth.js answered with Max-Age=0 (logout); a fresh sign-in gives 478 and works. Test in the container: fresh and rolled tokens for a sample user are 478; wrong secret / salt give "no matching decryption secret", not this error. The log now also records the token's segment lengths, whether it holds characters outside base64url, and a CRC of IP+user agent (to tell browsers apart) | server config, yes (temporary) |
| 2026-12-11 | **Inbox: second bulk button «ثبت بیمه‌نامه‌های تازه» (owner: 46 letters waited although the customer was found)** — why they waited: «ثبت همه مطمئن‌ها» only files letters whose number is already on a CRM contract; 34 of 35 contract matches were new policies whose contract has no number yet. New button (old one unchanged) files waiting letters that are a policy / Nachtrag / re-issue, customer certain, exactly one contract with the same insurer and kind, that contract's number empty in the CRM, and a policy number printed in the letter (`lib/crm/doc-inbox/new-policies.ts`; `fileNewPolicies` shares the background run). Filing as by hand: note + file, police downloaded, number written into the empty field, dates; undo clears it. 22 of the 46 waiting letters qualify on 2026-12-11 | yes, 2026-12-11 |
| 2026-12-11 | **Letter summaries readable in any UI language (owner: text alignment wrong in the English inbox)** — new `components/shared/MixedText.tsx`: each line takes its own direction (Persian right-aligned, German left-aligned) and runs of Latin words / numbers / amounts are isolated left-to-right, so «1.917,91 €» no longer shows as «€ 1.917,91» and quotes stay with their word. Used for the inbox summary; `MixedLine` also in the portal / app document previews (contract page, documents page). Checked in a browser test page with the owner's example: Persian lines rtl, German line ltr, € after the amount | yes, 2026-12-11 |
| 2026-12-11 | **Mixed Persian / German text readable across the CRM (owner: «check other CRM RTLs»)** — `MixedText` / `MixedLine` now also used for: customer description, ticket description + operator note, lead description, ticket and conversation messages (staff and portal), QC notes, old-CRM record field values, long field values on the Dynamics-style forms, and the activity timeline notes (links / file buttons kept). Each line takes its own direction; numbers, dates, plates and amounts stay left-to-right. Dates like «از 01.11.2026 تا 30.11.2027» are correct in Persian order (the first date sits on the right) | yes, 2026-12-11 |
| 2026-12-11 | **Inbox fills an empty «شماره قرارداد» from every kind of letter (owner)** — before, only policies wrote the letter's Versicherungsschein- / Vertragsnummer into an empty contract number; now any letter filed on a contract does (bills, acceptance letters, questions), shown on the card as a ticked change and undone with «برگرداندن». Police downloaded and dates stay policy-only. Back-fill done the same day with the owner's OK: 5 already-filed letters' numbers written into their empty contracts in Dynamics (R+V Nissan Micra, VHV Toyota Aygo, VHV Golf, AXA Ford Focus, AXA Suzuki Alto; read back after writing) and recorded on the letters (numberSet / crmChanges), so «برگرداندن» clears them too; ERGO Tesla Y and Concordia Zahnzusatz skipped (two numbers on the letter, owner to choose) | yes, 2026-12-11 |
| 2026-12-11 | **App: new home (option 2 + coloured services), Services tab + 31 service pages, fa / de / ru, owner's bug list** — keyboard on sign-in, notifications toggle, privacy screen, upload hardening, service → chat with topic, Home tab in the middle (app commit `2a38324`) | no (needs a new app build) |
| 2026-12-11 | Security: CRM data only after a proven e-mail (no phone auto-link); staff two-step sign-in always (app or e-mailed code), 12-hour staff sessions; customers sign up / in by e-mail code, password sign-up retired; app: versionCode 26 test APK, app commits 140ff9f–fe2ed3f (greeting, contract card, back buttons, first-visit home, header fix) | security: yes (see §4); app: build only |
| 2026-12-11 | Staff sign-in log on /ops/security (admins see all staff) and an e-mail alert on a new device | yes, 2026-12-11 |
| 2026-12-11 | App 2.0.0 (26) on Google Play **internal testing, rolled out** (new home, services, three languages, bug fixes); test APK built too | yes (Play internal) |
| 2026-12-11 | **App upload bug found and fixed** (app commit `f5ff25f`): Expo replaces `fetch` with expo/fetch, which throws on React Native `{uri}` file parts, so uploads failed on the phone before reaching the server; uploads now go through XMLHttpRequest. Build 27 for Play internal testing | building |
| 2026-12-11 | **Owner's app list:** first + last name (accounts, website sign-up and profile, app welcome step); fingerprint / Face ID app lock (offered once after sign-up, switch in profile, sign-out turns it off); profile redesigned (purple header, centred photo / name / e-mail, editable photo stored privately as 400px WebP with a new URL per photo); dental banner with a real photo and text on it; hero photo on every service page (lists keep icons); copy: headline in fa/de/ru, services tile, «گفتگو با مشاور», dental banner, «نمی‌پردازی», referral titles. Website commit `be6434b`, app commit `8005e9f`, build 28 | server: deployed (db push: firstName, lastName, avatarPath); app 28: Play internal (completed) |
| 2026-12-11 | App 27 (upload fix) on Play internal; iOS: ITSAppUsesNonExemptEncryption=false (app commit `7be842f`); TestFlight path without API key given to owner (eas build/submit with Apple login) | Play: done; iOS: owner to run |
| 2026-12-11 | App bugs from owner: chat composer under Android nav bar (chat over tabs), white header over purple profile hero, overlapping profile buttons, referral conditions text; iOS build 28 rejected by Apple (ITMS-90101: old app supported iPad) → iPad support back, iOS build 29 | app commits, not yet built |
| 2026-12-11 | Forgot password by e-mail code: /[locale]/login/reset + /api/password-reset (purpose "reset", 10+ chars, notice e-mail after a change; staff still pass the second step); login link; customer code link renamed. Commit `0cdd1a9` | deployed, checked |
| 2026-12-12 | App with owner bug fixes: Android 29 on Play internal; iOS 30 processed by Apple (TestFlight, internal group gets it automatically). iOS 29 also accepted | done |
| 2026-12-12 | Owner: pouryamarketing@gmail.com role ANALYST → ADMIN (direct DB update) | done |

# Youth Exco Platform — Scaffold

Two distinct kinds of people in this system:
- **Excos** (`/excos`) — the committee who run the platform. Permission-gated via their **role**, retired rather than deleted. There are two ways to become one: a youth is **set as an exco** from the Youths page (just pick a role — no email, no login yet), or an **external admin** (the church pastor, the youth pastor, anyone who isn't a youth) is added directly on the Excos page; external admins are always super admins. Either way, an exco has no login until someone clicks **Invite** on the Excos page — that's when their email is collected and their login is created.
- **Youths** (`/youths`) — the full youth department roster. No login. This is who dues, attendance, and contributions are tracked against. Can be active or marked inactive (married, left the church, other).

Permissions are **per-role, not per-exco**: `/rolesConfig/{role}` holds one permission set shared by everyone with that role (president, financial secretary, etc.), edited from `/roles`. The six built-in roles always exist, and anyone with `canManageRoles` can **add more roles** from `/roles` (e.g. "Welfare Officer"); a custom role starts with no permissions until they're ticked. `super_admin` is a special role that always has full access in code, regardless of what's stored in its config — it can't be restricted.

## ⚠️ Required one-time setup: creating the first super_admin
This is the single most important thing to do before anything else works, so it's at the top rather than buried in "not yet built."

Making someone an exco (or adding an external admin, or inviting them) from inside the app requires `canManageRoles` — which only an existing exco can grant. On a brand-new project, **no excos exist yet**, so nobody can use the app to create the first one. This is a standard bootstrap problem for a Cloud-Function-free, invite-only auth system, and it's solved the same way everywhere: **the very first account is created manually, once, outside the app**, via the Firebase Console:

1. **Authentication → Users → Add user.** Create the super admin's account with their real email and a password.
2. Copy the generated **User UID**.
3. **Firestore Database → Start collection → `excos`.** Create a document whose **Document ID is that UID**, with these fields:
   - `name` (string) — their name
   - `email` (string) — same email as step 1
   - `role` (string) — `super_admin`
   - `active` (boolean) — `true`
   - `joinedAt` (string) — today's date, e.g. `2026-10-03`
4. Sign in to the app with that email/password. Because `role == 'super_admin'`, `hasPermission()` returns true for everything immediately — no `/rolesConfig` seeding required (see the comment on `hasPermission` in `firestore.rules` for why the super_admin check has to come first).

From there, the super admin can set any youth as an exco in any role (including another super_admin), add external admins, and invite everyone, entirely from the UI — this manual step is only needed once per project. (This first doc keeps working as-is: excos whose record ID is their auth UID don't need an `/accounts` link, see below.)

## What's here
- `lib/firebase.ts` — Firebase client init (fill in `.env.local` from `.env.local.example`); also exports `firebaseConfig` for the secondary-app trick below
- `types/index.ts` — shared TypeScript types (excos, youths, role configs, dues, contributions, transactions, meetings, events, attendance, activity log)
- `lib/excos.ts` — exco records and invites, all client-side, no Cloud Function. `promoteYouthToExco(youth, role)` sets a youth as an exco: copies name/phone/gender/dob/unit, links the records both ways (`exco.youthId` / `youth.linkedExcoId`), and creates **no login**. `createExternalAdmin(...)` adds a non-youth super admin. `inviteExco(exco, email)` creates the Firebase Auth login, links it via `/accounts/{uid}`, stores `uid` on the exco, and emails a set-password link. `hasLogin(exco)` says whether someone has been invited. `resendInvite(email)` re-sends the link
- `lib/roles.ts` — `/rolesConfig` CRUD, now dynamic: `listRoleConfigs` (built-in roles first, filled in with defaults, then any custom roles), `getRoleConfig`, `updateRoleConfig`, `createCustomRole(label)` (the role ID is a slug of the name, e.g. `youth_pastor`), `deleteCustomRole` (refused for built-ins and for roles someone still holds). Also owns the built-in role list and `defaultPermissionsForRole`
- `lib/youths.ts` — youth roster CRUD: `listYouths`, `createYouth` (plain auto-ID, no auth account), `setYouthInactive(id, reason)` / `reactivateYouth`
- `lib/dues.ts` — dues payment logic against `/youths/{youthId}/dues`: multi-month selection, even/manual split, and the merge rule (a month that's already paid gets topped up, not overwritten); `getDuesGridForYear(year)` pulls everyone's dues for a year in one `collectionGroup` query, for the grid below
- `app/dues/page.tsx` — the Monthly Dues grid: every active youth as a row, Jan–Dec as columns, amount paid per month (or "—"), a yearly total per person and a "Monthly total" footer row — same shape as the original paper spreadsheet. "Add payment" opens `DuesForm` inline and refreshes the grid on save
- `lib/meetings.ts`, `lib/events.ts` — CRUD for meetings (title, date, **audience**, minutes) and events (title, date, optional **theme**, **budget**, agenda, tasks, notes). `budgetTotal()` derives an event's total budget from its items (never stored)
- `lib/attendance.ts` — marks/unmarks a youth present for a meeting or event, and `getYouthAttendance` pulls one youth's attendance across both via a `collectionGroup` query
- `lib/useAuth.tsx` — auth context: Firebase Auth → `/accounts/{uid}` link (falling back to `/excos/{uid}` for excos that predate it) → exco profile + `/rolesConfig/{role}` subscription, `hasPermission()` (super_admin bypasses everything), `changePassword()` (re-checks the current password, then updates it), and `roleLabel`
- `components/RequireAuth.tsx` — gates a page/section by sign-in or a specific permission
- `components/ExcoForm.tsx` — **edit-only** (name, phone, role, etc. for an existing exco). External admins get a Title field and a fixed Super Admin role; the email is editable until the exco has a login
- `components/InviteExcoForm.tsx` — invites an exco from the Excos page: asks for an email, creates the login, then shows the temporary password once (in case the email doesn't arrive)
- `components/ExternalAdminForm.tsx` — adds an external admin (name, title, email, phone) and optionally invites them in the same step
- `components/DuesForm.tsx` — dues entry UI against the youth roster: select youth, amount, month picker (current month pre-selected), split mode, merge-confirmation warning
- `components/AttendanceChecklist.tsx` — present/absent toggle for whatever list of people it's given (`people`), plus **"+ Someone not on this list"** to add a new youth on the spot and mark them present in one step (can be switched off, as it is for exco meetings)
- `components/MeetingAudienceFields.tsx` — the "Who is this meeting for?" picker (Excos / All youths / Selected group, with a searchable youth checklist for a group), used when creating a meeting and when changing it later
- `lib/contributions.ts` — contribution drives (e.g. Pastor's Birthday, Love Feast): `createContribution` (title, who's in charge of collecting, notes), `createPledge` / `setPledgeAmount` per youth, `recordRedemption` (tops up, same merge pattern as dues), `setPledgeItems`, `computeTotals` for pledged-vs-received. A pledge can be **money, items, or both** (see "Pledging items" below)
- `components/PledgeTable.tsx` — per-youth pledged/redeemed table: edit a pledge amount, record a payment, manage a pledge's items, add a youth not yet in the drive (money, items, or both)
- `components/ItemEntry.tsx` — the "item name + how many" entry used wherever items are pledged
- `components/BudgetEditor.tsx` — an event's budget: items with a price each, editable in place, with the total
- `components/AgendaEditor.tsx` — event agenda items, with an optional exco owner
- `components/TaskAssignment.tsx` — event tasks: assignable to an exco **or a youth** (the select groups excos first, then youths), with status
- `components/EditableSection.tsx` — reusable view/edit toggle (text view + "Edit" button → textarea → "Save" returns to text view), used for an event's Planning Notes and After-Event Report
- `components/StartEventContribution.tsx` — starts a contribution drive from an event: just a description and who's in charge of collecting — the title is always the event's own title, not asked for separately
- `app/contributions/page.tsx` + `[id]` — list/create (gated `canEditFinance`) and detail (totals, in-charge exco, notes, pledge table)
- `app/excos/page.tsx` + `[id]` — exco directory (gated by `canManageRoles`: **Add external admin**, **Invite** / **Resend invite**, edit, retire; each row shows whether they have a login yet) and profile (role, permissions inherited from that role)
- `app/youths/page.tsx` + `[id]` — youth directory (add, mark inactive with a reason, **"Make exco"** per youth: pick a role and it's done) and profile (dues history + attendance)
- `app/meetings/page.tsx` + `[id]` — meeting list/create and detail (minutes editor + attendance checklist). Every meeting has an **audience** that decides who's on its attendance list: **Excos** (the active excos; external admins such as the pastors aren't included), **All youths** (every active youth), or a **Selected group** of youths (`attendeeIds`). Meetings created before this existed have no audience and are treated as All youths. The audience can be changed from the meeting's Attendance card; attendance already marked is kept. For exco meetings an exco who is also a youth is marked under their youth ID (so it shows on their youth profile), one with no youth record (e.g. the first super admin created by hand) under their exco ID
- `app/events/page.tsx` + `[id]` — event list (Upcoming/Concluded badges) and detail, which now has: editable title/date/**theme** (optional, can be added or changed any time; the list and header show it when set), Agenda, Tasks, a **Budget** (item + price lines, with the total shown), **Planning Notes** (freeform thoughts while still planning, via `EditableSection`), a linked **Contribution** (start one from the event — title is auto-set to the event's title; gated by needing *both* `canEditFinance` and `canEditEvents`, since starting one is really two writes: creating the contribution and linking it back to the event), and an **After-Event Report** (renamed from "minutes" — an event isn't a live meeting, so that word didn't fit) + **Attendance**, both of which only appear once the event's date has arrived — hidden entirely before then
- `lib/transactions.ts` — manual income/expense entries (e.g. one-off purchases, donations) at `/transactions`
- `lib/reports.ts` — the financial report's engine. **Deliberately excludes contributions** (pledges, redemptions, external support) — those are tracked and reported entirely on their own `/contributions` pages now, never folded into this report.
  - `generateMonthlyReport(yearMonth)` — each line item now has **date, description, amount, and payment type** (not just a label + amount). Dues payments are reconstructed from each youth's individual `Payment` records, regrouped by the `groupId` written when they were recorded (see `lib/dues.ts`) so a single real payment covering several months shows as *one* line — "Monthly dues from Sis Deborah for Jan 2026, Feb 2026 and Mar 2026" — not three disconnected ones. Every line is bucketed into the report month based on **when it was actually paid** (`payment.date`), not which month(s) the dues cover — paying in March for Jan–Mar dues shows entirely in March, matching how the original paper reports worked and fixing a real inaccuracy in the previous version (which bucketed by coverage month instead).
  - `generateYearlyReport(year)` — the new year-level summary: total dues, total incoming, total outgoing, and the closing (ending) balance for the year.
- `lib/reportPdf.ts` — `downloadMonthlyReportPdf(report, orgName)`: renders the same shape as a PDF via `jspdf`, triggered by "Download PDF" on `/finance`. Amounts show the actual ₦ symbol — since jsPDF's built-in fonts don't include that glyph and there's no network access here to fetch a Unicode font, it's drawn as small vector strokes (an "N" with two bars through it) positioned right before each number, rather than as text
- `lib/dashboard.ts` — dashboard aggregations: events handled this year, next upcoming / last concluded event, recent minutes, the most recently created contribution's pledged-vs-received totals. Money in/out now just calls `generateYearlyReport()` from `lib/reports.ts` directly, rather than keeping its own separate (and previously slightly different) calculation — so the dashboard and the financial report can never show two different numbers for the same year.
- `components/AppChrome.tsx` — the nav shown once an exco is signed in; renders nothing extra on `/login`. A fixed left **sidebar** at `md:` breakpoint and up (logo, nav links with the current page highlighted via `usePathname`, name + sign-out pinned to the bottom); below `md`, it's a top bar with a hamburger that opens a slide-out drawer with the same `SidebarContent`, so the two never drift out of sync
- `components/Logo.tsx` — **placeholder mark, not the real RCCG logo** — swap in the actual artwork (see note below)
- `app/dashboard/page.tsx` — the landing page after sign-in: money in/out vs. last year, events handled, next/last event, recent minutes, ongoing contribution
- `app/finance/page.tsx` — now has **two levels**: a year summary card (total dues, total incoming, total outgoing, balance — pick a year) above the existing month-by-month report (pick a month, download as PDF), each Incoming/Outgoing line shown as a proper date/description/type/amount row instead of a flat label. "Add entry" is for income/expense entries not related to dues (purchases, donations, one-off income), gated `canEditFinance` — points to `/dues` for anything dues-related, and contributions are never entered here at all.
- `app/roles/page.tsx` — Roles & Permissions: a role × permission grid, visible to every exco (per the original brief), but the checkboxes only respond for someone with `canManageRoles`. That person can also **add a role** and remove custom roles nobody holds. The `super_admin` row is always shown fully checked and disabled — it's not configurable, it's just true in code
- `app/page.tsx` — root route; redirects to `/dashboard` if signed in, `/login` otherwise
- `app/login/page.tsx` — sign-in, redirects to `/dashboard` on success, with a "Forgot password?" link
- `app/forgot-password/page.tsx` — public. Asks for an email and sends Firebase's reset link. Shows the same "check your email" message whether or not the address has an account, so it can't be used to discover which emails are excos
- `app/reset-password/page.tsx` — public. Where the reset email's link lands: verifies the code, shows which account it's for, takes a new password + confirmation (min 8 chars). Also serves invitees setting their password for the first time, since invites send the same email
- `app/recover-email/page.tsx` — public. Where the "your sign-in email was changed" link lands: asks for one click to restore the previous email (not automatic, so mail scanners can't use up the link), then offers a password-reset email
- `app/auth/action/page.tsx` — the single "action URL" Firebase sends every email link to; forwards by `mode` to the two pages above. **Set the template action URL to `https://YOUR-DOMAIN/auth/action`** — see `docs/email-templates.md` for the updated email wording and steps
- `app/planner/page.tsx` — the **yearly planner**. Pick a year (opens on next year from October), then collect programme ideas and move them through suggested → approved / declined. Two views: **By month** (12 month cards plus a "Month not decided" card; events already on the calendar that didn't come from a programme show as muted links) and **By status**. Any exco can suggest a programme and edit/delete their own while it's still a suggestion; approving, declining, editing others' and **Create event** need `canEditEvents`. Creating an event copies the title/date (you choose them), turns the idea into the event's planning notes and any rough budget into one budget line, then links the two (the programme shows "Event created" / "Open event", the event shows "From yearly planner")
- `lib/programmes.ts` — planner data: `listProgrammes(year)` (single-field query, no index needed), create/update/delete, `setProgrammeStatus`, and `createEventFromProgramme` (one atomic batch, so no duplicate events or half-linked records)
- `components/ProgrammeForm.tsx` / `components/ProgrammeCard.tsx` — the suggest/edit form and the expandable programme card with its actions
- `lib/eventDocuments.ts` + `lib/eventDocumentPdf.ts` — **proposals and sponsorship requests** for an event, stored at `/events/{eventId}/documents/{id}` (readable by any exco; writes need `canEditEvents`). A **proposal** has no budget: header details, editable sections (introduction, objectives, audience, programme, outcomes, team, conclusion — all renameable, reorderable, removable) and the event's agenda printed as the order of programme. A **sponsorship request** is a letter to a named recipient: the same editable sections, plus the event's **budget** (frozen to a snapshot once signed), exactly **what is being requested** (cash and/or items ticked from the event's **Items needed** list), payment details and contact people. Both end with signature blocks; `buildEventDocumentPdf` renders them on the same letterhead as the financial reports (the Naira sign inside free text prints as "N", since jsPDF's built-in fonts have no ₦ glyph)
- **Events now carry** an optional **time** (shown with the date on one line), **venue**, **expected attendance** and an **Items needed** list (item, quantity in plain words, and a note for what has been gotten so far; `components/NeededItemsEditor.tsx`). Proposals and sponsorship requests read these from the event instead of keeping their own copies. A sponsorship request picks its items with checkboxes (`RequestedItemsPicker`) and freezes them, with the budget, when signed
- **Youths and excos share one set of personal details.** A youth made an exco still has two records, but name, phone, gender, birthday and unit now come from the youth record (`lib/sharedDetails.ts`): `listExcos`/`getExco` and the signed-in profile read them from there (`withYouthDetails`), `updateYouth` writes changes through to the exco, and `updateExco` writes them to the youth first. Role, email, login and title stay on the exco record only. `youthsNotInExcos` keeps anyone who is already in the exco list out of the youth list wherever both are offered side by side (the task and action "Assign to" picker), so no one can be picked twice
- **Confirmations are dialogs, not inline buttons or `window.confirm`** (`components/Modal.tsx`: `Modal`, `ConfirmDialog`, `Subject`). Anything that acts on a person or record opens a dialog with the name shown large in a tinted box (plus unit/phone/role/email so two people with the same name can be told apart): on the Youths page Delete (checks up front whether they have money records and blocks with the reason), Make exco (role picked in the dialog), Mark inactive (reason picked in the dialog) and Reactivate; on the Excos page Retire, Reinstate and Resend invite; plus removing a role, deleting a programme, and deleting or reopening an event document. Destructive dialogs focus Cancel first; Esc, ✕ and clicking outside close them unless something is saving
- **Item counts next to the money.** `computeStats` now also returns `itemsPledged`, `itemsReceived` (youths' pledged items received + everything outside supporters gave), `itemsReceivedFromExternal` and `receivedItemLines`. The contribution page and the dashboard show an "Items received" stat; the contributions list, the event's contribution card and the dashboard show an `ItemsLine` ("6 of 8 pledged items received", with a short Rice 2, Maggi 3… breakdown). A contribution with no items looks exactly as before
- **External support can be edited and deleted** (`updateExternalSupport` / `deleteExternalSupport`, same `canEditFinance` rule as adding): Edit opens the same form in a dialog — fix the name, date, amount or method, add more items, or remove ones — and Delete asks first with the supporter's name highlighted
- **Visit-request letter** (third document kind, `visit`): a letter to the place being visited (addressee defaults to the event's venue) asking whether they accept the date and time, with contact people and an optional **reply slip** after the signatures (tick "happy to receive you" or suggest another date, items needed / rules, name, position, signature and stamp, date). **Letterhead:** the first page of proposals, sponsorship requests and visit letters now has both crests and three lines, "Redeemed Christian Church of God" (green), "Living Water Sanctuary" (red) and "Youth Department"; later pages and the financial reports keep the slim "Youth Department, LWS, RCCG" header
- **In-app document preview**: the document editor's **Preview** button builds the PDF from what is on screen (saved or not) and shows its pages in a large dialog (`components/PdfPreview.tsx`, using `pdfjs-dist` 3.11 drawn onto canvases, so it works on phones too, where an embedded PDF often doesn't), with Download PDF alongside. The visit letter leaves out the Event and Venue rows, since it is addressed to the place being visited. `next.config.js` aliases the Node-only `canvas` package to `false` for pdf.js — run `npm install` after pulling this change
- `components/EventDocuments.tsx` — the event page's "Proposal and sponsorship requests" card: list, "Write a proposal", "New sponsorship request"
- `app/events/[id]/documents/[docId]/page.tsx` — the editor: details, addressee, sections, budget, request, signatures, **Download PDF**, **Mark as signed** (needs everyone named to have signed, locks the document and freezes the budget; **Reopen** clears the signatures, because editing a signed letter invalidates them)
- `components/DocumentEditors.tsx` / `components/SignaturePad.tsx` — the list editors (sections, requested items, contacts, signatories) and a draw-your-signature box (a small transparent PNG stored on the document; the PDF leaves a blank line for anyone who hasn't signed on screen)
- **External contributions can now be items, not just money**: `ExternalSupport` has optional `items` (name, quantity, unit — halves allowed, so "half a bag of rice" works) and an `amount` of 0 for an items-only gift. `ExternalSupportList` records them; `computeStats` adds `externalItemTotals` (same item and unit add up), shown on the contribution page and the event's contribution card
- `app/profile/page.tsx` — "My profile" for any signed-in exco (admin or not): shows account details and a Change password form (current password → new → confirm). Linked from the sidebar
- `lib/authErrors.ts` — friendly messages for Firebase auth error codes and the shared password rule (`MIN_PASSWORD_LENGTH`)
- `components/AuthShell.tsx` / `components/PasswordInput.tsx` — the shared signed-out page layout, and a password field with Show/Hide
- `firestore.rules` — financial-secretary-only writes to finance data, minutes/events writable only by the relevant permission, any exco can manage the youth roster and mark attendance, exco records, `/accounts` links and role-config edits gated to `canManageRoles` (or bypassed entirely by `super_admin`)

## How invites avoid needing a Cloud Function
Calling `createUserWithEmailAndPassword` directly would sign the admin out
and sign them in as the new exco instead — the classic problem with
client-side account creation. `inviteExco` works around it by spinning up
a throwaway **secondary Firebase app instance** (same project, separate
auth session), creating the account there, then tearing it down — the
admin's own session on the primary app is never touched. The new login is
created with a random password and Firebase's "reset password" email is
sent straight away, so the invitee sets their own; the temporary password
is also shown once to the admin as a fallback and is never written to
Firestore. (You can reword that email under Authentication → Templates in
the Firebase console so it reads as a welcome rather than a reset.)

## Why there's an `/accounts` collection
An exco record can now exist *before* the person has a login, so an exco's
doc ID can't be their auth UID any more. `/accounts/{authUid}` → `{ excoId }`
is the link that `useAuth` and the security rules follow to find "which exco
is this signed-in person". **Excos created before this change need no
migration**: with no `/accounts` doc, both the app and the rules fall back
to treating the auth UID as the exco record ID, and a missing `uid` field on
an old exco record is read as "already has a login".

**After deploying this update, republish `firestore.rules`** (the planner adds a `/programmes` rule, and the invite flow needs `/accounts`) — the app
writes to `/accounts` and the old rules don't allow it.

## About the logo
I can't fetch or reproduce the actual RCCG logo here — it's the church's trademarked mark, and this environment has no image-fetch access regardless. `components/Logo.tsx` is a generic placeholder monogram so the app ships with *something*. To use the real one: drop the file in `public/` (e.g. `public/logo.png`) and swap the `<svg>` in `Logo.tsx` for an `<img src="/logo.png" ... />` — everywhere else just imports `<Logo />`, so this is a one-file change.

## About the session fix
Two real bugs, now fixed:
1. `app/login/page.tsx` called `signIn()` but never navigated anywhere after success — you'd sign in and just... stay on the login page with no visible sign of it working. It now `router.push("/dashboard")`s on success.
2. `RequireAuth` showed an error message when signed out instead of redirecting — now it `router.replace("/login")`s, so an expired session bounces you to sign-in instead of stranding you on a page.

Session persistence itself (surviving a browser close/reopen) was already Firebase's default — `lib/firebase.ts` now sets `browserLocalPersistence` explicitly rather than relying on that default silently.

## A Firestore index you'll need to create once
`getDuesGridForYear` (powering `/dues`) runs a *range-filtered* `collectionGroup` query — `where("yearMonth", ">=", "2026-01")` and `<= "2026-12"` across every youth's `dues` subcollection at once. Firestore doesn't auto-create collection-group-scope indexes; the first time this query runs against your real project, it will fail with an error that includes a direct link to create the needed index in the Firebase console — click it once, wait a minute or two for the index to build, and it'll work from then on. (The other `collectionGroup` queries elsewhere in the app — `dues`, `pledges`, `externalSupport`, `attendance` — don't need this, since they fetch everything with no `where` filter.)

## Not yet built (next steps)
- A persisted/cached version of the monthly/yearly report (`financeReports` collection exists in the rules but isn't written to yet — currently every report is recomputed live from dues + transactions, which is fine at this data volume but would be worth caching later)
- Activity log + notifications — the current rules assume these are written by a Cloud Function; since exco creation avoids one, you may want these to switch to direct client writes too

## Project structure
Everything app-specific lives under `src/` (`src/app`, `src/lib`, `src/components`, `src/types`) — standard Next.js `src/` layout. Config files (`next.config.js`, `tsconfig.json`, `tailwind.config.js`, `postcss.config.js`, `package.json`) stay at the project root, which is where Next.js and the tooling expect to find them. `@/*` resolves to `./src/*` via `tsconfig.json`.

## Setup
```bash
npm install
cp .env.local.example .env.local   # fill in Firebase project config
npm run dev
```

Deploy rules with:
```bash
firebase deploy --only firestore:rules
```

Then follow **"Required one-time setup"** above before signing in for the first time.


## Event themes, budgets and item pledges
- **Theme** — `ChurchEvent.theme` is optional and can be left blank at creation, then added or changed later (an empty string means none yet).
- **Budget** — `ChurchEvent.budget` is a list of `{ id, item, price }`. The total is always computed from the list (`budgetTotal()` in `lib/events.ts`), never stored, so it can't drift. Events created before this have no budget and simply show an empty one.
- **Pledging items** — a `Pledge` can now carry `items: { id, name, quantity, received }[]` as well as (or instead of) `pledgedAmount`. An items-only pledge has `pledgedAmount: 0`. Money works exactly as before; for items, you record how many were pledged and how many have been brought so far. Pledge status (`getPledgeStatus`) looks at money and items together: *fulfilled* once everything pledged has come in, *part-fulfilled* once some has, otherwise *nothing given yet*. Pledges made before this have no `items` and behave as they always did (including their original "Redeemed / Part-paid / Not yet paid" labels).
- **Units and editing on pledged items** — a pledged item can have an optional free-text `unit` ("bags", "crates"), the same as items from outside supporters, and its pledged and received numbers can be halves (0.5). On the Items panel for a youth you can change an item's name, unit, pledged and received counts, then Save. The "Items pledged" table adds up per item *and unit* (2 bags and 1 crate of rice stay on separate lines), and the received-items summary shows the unit. Older pledged items have no unit and look as they did.
- **Item totals** — `computeStats().itemTotals` adds items up **per item name** (case-insensitive), so 10 chairs and 2 crates of drinks are never summed into one meaningless number. These show on the contribution page and, as a one-line summary, on the event page. The money figures (pledged, received, outstanding, the progress bar) are money-only and unchanged.
- External support is still money-only.
- No Firestore rules change: items live inside the pledge doc and the budget inside the event doc, which are already covered by the existing finance and event permissions.

## UI refresh and contribution dates

- **Theme** — official RCCG colours : blue/purple `#180C62` (sidebar, headings), green `#028A2C` (primary actions, money received), red `#D61812` (outstanding/overdue). Tokens live in `tailwind.config.js` under `rccg`; shared classes (`btn-primary`, `input`, `card`, `tbl`, `badge`) are in `app/globals.css`; shared React pieces in `components/ui.tsx`. Fonts: Figtree (body) and Bricolage Grotesque (headings) via `next/font/google` — needs internet at build time.
- **Contribution start/end dates** — `Contribution` now has `startDate` and an optional `endDate`. These only drive a status badge (Upcoming / Ongoing / Ended). They never block anything: pledges and payments can still be recorded after a contribution has ended. Existing contributions have no `startDate`; they fall back to their `createdAt` date, so no migration is needed. Status logic is in `lib/contributionStatus.ts`.
- **Contribution stats** — `computeStats()` in `lib/contributions.ts` gives total pledged, total received (youth + external), outstanding pledges, fully-paid counts and percent received. Shown on the contributions list, detail page, dashboard and event page.
- `lib/format.ts` has `naira`, `formatDate` and `todayISO` (local-timezone date; the old `toISOString().slice(0,10)` returned the UTC date, which is yesterday for the first hour after midnight in Nigeria).

## PDF financial reports

`lib/reportPdf.ts` builds the exported reports to match the department's manual report: **Incoming Money** (dues grouped by date with one line per person, then other income), **Outgoing Money** (with a Notes column), **Summary**, and a free-text **Notes** section. Both crests (RCCG + Young Adults & Youths) appear in the header; the logo files are shrunk before embedding so PDFs stay small.

- **Monthly PDF** and **Quarterly PDF** (three months + a quarter summary with the end-of-quarter closing balance) are both on the Finance page.
- **Notes for the PDF** (Finance page) is printed at the bottom of whichever PDF you download, e.g. cash handed to the treasurer.
- **Note** on a new income/expense entry fills the Notes column (e.g. "For Youth Sanitation"). It's optional; older entries simply have none.
- The ₦ sign is drawn as vector lines because jsPDF's built-in fonts don't include it.
- Figures come from the app's data, so they always add up. The manual Q1 sample doesn't (see below), so don't expect a one-to-one match with it.

## Game sessions (admin-run)

A **Games** section in the sidebar lets an exco run game nights. Version 1 is
admin-scored: the admin runs the session and taps a side to award points.
Youths answering on their own phones is planned as a later feature.

- **Games** (`/games`): past and live sessions, and the "New session" form.
- **Run screen** (`/games/[id]`): shows the current round, reveals the
  answer, awards or takes away points, controls the timer and hints, moves
  between rounds and finishes the game.
- **Big-screen view** (`/games/[id]/present`): a read-only screen for a
  projector or TV. It follows the admin's screen live (Firestore realtime
  listener), so open it on a second device signed in as any exco.
- **Question bank** (`/games/questions`): add, edit and delete questions, add
  many at once, load the starter set (about 120 scrambled words, 46
  Scripture or Cap quotes, 37 emoji clues, 36 fill-in-the-blank verses, 21 Who Am I? people and a
  30-clue quiz board), or clear questions for everything or for chosen
  games. Loading the starter set twice is harmless.

### Turn by turn or first to answer
When a game is set up, **How are questions answered?** decides how points are won.
- **Who Am I?** and the **quiz board** are always turn by turn. **Scrambled words, Scripture or Cap, Emoji Bible Trivia and Fill in the missing word** can be either (default: first to answer, as before).
- **First to answer**: whoever answers first; the admin taps that side to give points.
- **Turn by turn**: you choose who goes first (or pick at random). The side whose turn it is shows a "Their turn" badge on the big screen and overlay. On the run screen: **Correct** gives them full points; **Missed, pass to the next side** gives that side the question for **half points** (with a fresh countdown); **Missed, no points to anyone** shows the answer and awards nothing. With more than two sides each one gets one go at a passed question. The next round (or, on the board, the next tile pick) moves on to the following side.
- Half points can be fractions (0.5, 1.5). Sessions made before this keep playing as first to answer.
- Data: `GameSession.playMode` (`"turns"` or `"free"`), `turnIndex`, `turnStart` and `passes`.

### Overlay views for tile games (portrait video)
The OBS overlay is mostly recorded in portrait, where a grid of tiles is too small to read, so tile games have their own overlay views (`components/OverlayViews.tsx`). The big screen (`/present`) keeps the full tiles.
- **Bible Couples**: shows whose turn it is and "3 of 8 couples found"; the card number picked ("Card 7") with its name as it is turned over; then a green "It's a match! Boaz & Ruth, +1 for Team A" or a red shaking "No match"; and a list of the couples found so far. The banner stays until the host moves to the next turn, so it is on screen long enough to record.
- **Quiz board** (between tiles): whose pick it is, how many tiles are left, and a short list of each category with its remaining point values (played ones struck through). When a tile is open, the usual clue card shows.
- These cards are narrower than the others (`&size=large` makes them bigger, `&scale=` still applies).

### Bible Relay (in person)
A race between teams to find a called verse. The app is the caller.
- **Setup**: pick the Bible Relay, the teams (or Boys vs Girls) and the number of verses. The verses are drawn evenly from Easy, Medium and Hard, then played easiest to hardest, so every game builds up the same way. Easy verses are worth 1 point, Medium 2, Hard 3.
- **Running it**: the host sees the next reference but the big screen and overlay only say "Get ready…". **Call the verse** shows it to everyone and starts the clock. Tap the team that found it first: that stops the clock, gives them the points and shows who found it. **Nobody found it** moves on without points. The overlay is never sent the verse until it is called.
- **Question bank**: "Bible Relay" tab. Add a reference with the book picker (the same one the teasers use) plus chapter and verse, a difficulty category and points. About 34 starter verses load with "Load starter questions".
- The how-to-play wording follows the rules as written in the brief (a front player who sees the Bible and a back player who opens it). Check it matches how you play, and edit it in `lib/gameRules.ts` if not.

### Name the Spouse (the quiz version of Bible Couples)
A name is shown: "Who was Jacob married to?". Works first to answer or turn by turn. Unlike the memory game, messy cases are fine: list every correct answer separated by commas (Jacob: Rachel, Leah) and any one counts; the reveal shows them as "Rachel or Leah". It has its own question bank tab ("person | spouse | reference") and a starter set of 18, including David, Jacob and Elkanah.

### Bible Couples (memory-card game)
Face-down cards, each hiding a name from a Bible couple (Boaz, Ruth, Aquila, Priscilla…). Sides take turns calling out two cards; the host taps them. A matching couple stays face up and wins that side a point; otherwise both cards are shown, then turned back and the turn passes on. It is always turn by turn, so you pick who goes first. Misses always pass the turn, so every side gets the same number of goes.
- Setup: choose the number of couples (2 to 10, so up to 20 cards). A name can only be on the table once, so a couple that repeats a name already in the game (two Josephs) is left out. There is no timer.
- Question bank: "person | spouse | reference", with the Testament as the category. The starter set has 16 clear couples; couples with unclear answers (Jacob's wives, Solomon) are left out.
- The host can **Undo last flip**. The overlay only receives the names of face-up cards, so a face-down card can't be read from the link.

### Guess the Book (picture clues)
A new game in the normal game setup. Emojis show one scene from a book of the Bible; players name the book, and the reveal shows the book and the scene.
- **Several clues per book**: the question bank can hold many clues for one book (Genesis: the ark, Eden, Jacob's ladder). A game picks one clue per book at random and never uses a book twice.
- **Difficulty**: the category is the difficulty (**Easy**, **Medium**, **Hard**), so a game can draw from one tier or mix them. The round count in the setup form counts books, not clues.
- **One scene, one book**: the starter clues are chosen so each fits only one book (a ship on water would also fit Jesus calming the storm, so it isn't used). The clue form reminds you to check this.
- Starter clues (about 40, across about 30 books) load with "Load starter questions". Works turn by turn or first to answer, like Emoji Bible Trivia. Emoji clues only for now; picture art can come later.

### Guess the Song
The host plays a song or a tune and the room names it. The big screen shows bouncing bars and "Name that song" (the bars stop when the clock stops or the answer is up); the reveal shows the title and "by" the artist.
- **Playing the song**: by default you play it yourself, from your phone or the sound desk. A question can also carry an optional **link to the clip**: a direct audio link (`.mp3`, `.m4a`, a Firebase Storage link…) plays in a player on your run screen, and any other link (YouTube, Spotify…) opens in a new tab. The clip plays on the device you run the game from, so connect that device to the speakers. A **note for the host** (e.g. "play from 0:45, the chorus") is shown next to it. The link and the note are never sent to the big screen or the overlay.
- **The clock waits for you**: unlike other games, the countdown does not start when a round opens. It starts when you press **Start timer**, or when you press play on the clip.
- **Question bank**: "Guess the Song" tab. Fields: title (the answer), artist or writer, optional hint, optional clip link, optional host note. Bulk format: `title | artist | hint | audio link`. The starter set is 42 titles (hymns and worship songs, with writers and short hints). It has no lyrics and no audio, so add the songs your youths actually sing.

### Complete the Lyrics
The start of a gospel song is shown (between a ♪ and a "…") and the room carries on with the lyrics. The reveal shows the lyric that comes next, with the song and artist. There are no blanks: a question is an **opening line**, **what comes next**, and optionally the song and artist.
- A round can have the same optional clip link and host note as Guess the Song (for example "play the intro, then stop the track before the next line"). If it has either, the clock waits for you to press Start timer, like Guess the Song.
- **Question bank**: "Complete the Lyrics" tab. Bulk format: `opening line | the lyric that comes next | song and artist | audio link`. There is no starter set: the lyrics are yours to add.

### Whole audience (a way of choosing who plays)
In the setup form, **Who is playing?** now has **Whole audience**: nobody is picked beforehand, because the whole room plays. It works for every game except the quiz board, Bible Couples and the Bible Relay (they need set sides), and it is always first to answer.
- **Running it**: the Scoreboard card on the run screen has a **Who got it?** box. Search for a name and tap it to give them the points (Enter picks the only match). Someone who isn't on the list can be typed in and added as a guest. People join the scoreboard the first time they are given points; after that they appear as buttons you can tap again. Inside a games event the list is the people marked present (and guests); otherwise it is every active youth. The hosts are never listed. **Take away** still works by tapping someone who is already on the board.
- **Screens**: the big screen shows who just got the round ("🎉 Ada got it! +1") and the top five, with "+N more" for the rest. The overlay's score strip shows the top three, and nothing until someone has scored.
- **Games events**: all whole-audience games in an event are one lineup, "Whole audience", and a person's points are added up across them by their ID (so Ada's points from Guess the Song and Complete the Lyrics are one total). Whole audience is not offered as "same sides as an earlier game", since there are no fixed sides.
- Data: `GameSession.mode` is `"audience"` and `sides` starts empty; a person is added to `sides` (as a one-person side) when first awarded. Questions gained optional `audioUrl` and `cue` fields, copied onto each round.

### Teasers (own tab)
Quick warm-up games, 60 to 90 seconds each, for random people: no teams, points or question bank.
- **Games > Teasers** (`/games/teasers`): the list of teasers, with **Play**, **Edit**, **Delete**, **New teaser** and **Load starter set** (4-letter books, books starting with J, the minor prophets, the 12 disciples, the fruit of the Spirit). A teaser is a title, a prompt, a list of answers (with optional aliases), a timer and how the host picks answers, so new ones need no new code.
- **Playing** (`/games/play/[id]`): the host starts the clock and taps each answer as it is shouted; it fills the next numbered slot on the **big screen** (`/games/play/[id]/present`). An answer already named gives an "Already named" nudge, and one that isn't on the list shakes the slots, filling nothing. One timer covers the whole game. At the end (time up, all named, or "Reveal what's left") the unnamed slots are revealed. The host can type who got each answer.
- **Two pickers**: a **book grid** (all 66 books, Old and New Testament, grouped, with a filter; numbered books like 1 John are separate from John), and a **list picker** (tap an answer, or type it and press Enter; typed answers match aliases such as Didymus for Thomas). Teasers can set "how many must be named" for open-ended ones (name 5 miracles from a long list).
- **Disputed lists** use aliases and wrong options: both Jameses accept "James", Thomas accepts Didymus, the fruit of the Spirit accepts either translation's wording.
- Data: `/gameTeasers/{id}` (the teasers) and `/gameRuns/{id}` (one play; `kind: "teaser"`). The run's `kind` decides which host controls and big-screen view load, so other kinds of game can plug in later (add a case in `games/play/[id]/page.tsx` and `.../present/page.tsx`). Teasers have a public big screen (`/screen/[key]`, no sign-in) but no OBS graphics yet. The public copy leaves the answers out until the game is finished, and the host page finishes the game when the clock runs out.
- **Deploy the updated `firestore.rules`** (new `gameTeasers` and `gameRuns` rules).

### Attendance, hosts and how to play
- **Attendance and hosts** (on the games event page): tick who is present, add guests, and mark one or more **hosts**. Hosts run the games, so they are never picked to play. Once anyone is marked present, games in the event pick only from the people present; before that they pick from every active youth. Hosts are shown on the cover screen. Stored on `/gameEvents/{id}` as `presentIds`, `guests` and `hosts`.
- **Picking players** (when adding a game): in **Team vs Team**, "Add everyone present and shuffle into teams" deals everyone into the teams at random, or pick players by hand. **Random draw** draws from the same people. **Leave some people out of the picking** excludes anyone for that game, whether by hand, drawn or shuffled.
- **How to play**: every game has its rules (`lib/gameRules.ts`), worded for how the game is set up (turn by turn or first to answer, timer, number of rounds). They show on the **big-screen view** with the game's name while the game is waiting to start, and on the run screen's "Ready to start?" card for the host. They are **never** on the OBS overlay, which shows only the game's name.

### Games events (a games day with several games)
`/games` now starts either a **games event** or a **single game**.

- **Games event** (`/games/events/[id]`): one occasion, e.g. "Games Day", with a title, date/time, venue and the games planned for it. It owns **one big-screen page** (`/games/events/[id]/present`) and **one OBS overlay link** for the whole day.
- **Cover screen**: before the first game, the big screen shows the poster-style cover (title, when, the games to be played, faded scattered icons). The overlay shows just the event's title as a tag.
- **Adding games**: "Add a game" on the event page. Every game picks its **own sides**, so Boys vs Girls can play game 1 and Team A vs Team B game 2. "Same sides as" buttons reuse an earlier game's sides so players aren't picked again.
- **On the big screen**: the event page switches the screen between the cover, any game (each opens on its game-name tag until "Start game"), the standings and the final result. The overlay follows.
- **Overall result**: games played by the same sides are added up (Boys vs Girls always match; teams match by name; players by ID). Games with different sides are listed on their own. "Final result" shows the overall winner and the full table, a column per game.
- A **single-game event** is just an event with one game. Stand-alone games (`Single game` button) still work as before, with their own screen and overlay.
- Data: `/gameEvents/{id}` (the event and what is on screen); each game in it is a `/gameSessions` document with `eventId`. The event's overlay is `/gameOverlays/{key}`.
- **Deploy the updated `firestore.rules`** (new `gameEvents` rule).

### Games linked to an event, and external games
- **Linking** — a games event can belong to a church event (Fitness Day, Love Feast…). On the event's page, the **Games** card either starts a games event (title, date, time and venue copied from the event) or links one already made on `/games`; **Unlink** cuts it, keeping everything. Stored both ways: `GameEvent.churchEventId` and `ChurchEvent.gamesEventId`. If a games event is deleted, the event's stale link is ignored.
- **Attendance for linked games is the event's attendance** (taken on `/events/[id]`, which opens once the date arrives). The games event page then shows a count and a "Take attendance" button instead of its own checklist, and games and external games pick players from that list. Before anyone is marked, they pick from every active youth, same as before. Event-level **hosts** are still set on the games event page. Unlinked games events work exactly as before.
- **External games** (`lib/externalGames.ts`, `components/ExternalGames.tsx`) — real games only recorded in the app, on any games event: `/gameEvents/{id}/externalGames/{gameId}`. Each has its **own hosts** (never picked to play; becoming a host removes someone from teams/rounds).
  - **Teams with a score** (football, tug of war): make teams as **Boys vs Girls**, a **random draw** (2–6 teams, optionally mixing boys and girls evenly) or **by hand**. Afterwards rename teams, move anyone between teams, add a team, shuffle again, and keep the score with +/−.
  - **Rounds with places** (egg race): add a round and choose who runs — **draw N at random** (by default only people who haven't run yet) and/or tick by hand — then tap **Give 1st / 2nd / 3rd…** for each person. A **Final** can be started from the round winners. The latest round with places is shown as the podium.
- **Deploy the updated `firestore.rules`** again (new `externalGames` rule under `gameEvents`).

Games:

- **Scrambled words** (any category), with an optional hint per word.
- **Emoji Bible Trivia**: a few emojis are shown and the room guesses the Bible
  story, character or miracle. Optional hint and reference. In the bulk-add
  box use `emojis | answer | hint | reference`.
- **Fill in the missing word**: a verse is shown with blank boxes and the room
  fills them in. Type `___` where a word is missing and list the missing words
  in order, separated by commas. The reveal shows the completed verse and its
  reference. In the bulk-add box use `verse with ___ | missing words | reference`.
  Starter verses follow common English translations, which differ slightly.
- **Who Am I?**: clues about a Bible person are revealed one at a time, hardest
  first. Round 1 of each person starts with one clue showing, and the admin
  reveals the next clue when the room is stuck. Points are automatic: a guess
  after the first clue is worth the most (as many points as there are clues)
  and the value falls by one with every clue revealed, down to a minimum of 1.
  In the bulk-add box use `answer | clue 1 | clue 2 | clue 3 ...` (hardest first).
- **Quiz board** (a Jeopardy-style grid): categories across the top and point
  levels down the side. When starting a session pick 2 to 6 categories and the
  board gets one random clue for each point level in each one. The admin opens
  a tile, the clue and countdown appear, and tapping a side awards the tile's
  points (one winner per tile). "Wrong answer (lose points)" takes the tile's
  points away from a side instead, and scores can go below zero. "Back to the
  board" marks the tile as used and passes the pick to the next side (tap a
  side on the board to change whose turn it is). The big-screen view shows the
  board between clues. In the bulk-add box use `clue | answer | points | reference`.
- **Scripture or Cap**: a quote is shown and players decide whether it is real
  Scripture or Cap (a saying that is not in the Bible). The reveal shows the
  book, chapter and verse for Scripture, or where the saying really comes from
  for Cap. In the bulk-add box use `quote | scripture or cap | note`.

Timer and hints:

- When starting a session you set **seconds per round** (0 means no timer).
  The countdown shows in the corner of the round on the run screen and the
  big screen. The admin starts, pauses, resumes and resets it. It resets on
  every new round and starts straight away when you move to the next round
  (the first round waits for you to press Start). Awarding points or revealing
  the answer pauses it.
  Screens stay in step without relying on each device's clock.
- For games that have hints (scrambled words, emoji trivia and fill in the missing
  word), **Show hints**
  is chosen at set-up and can be toggled during the game ("Hide hints"). The admin still sees the hint privately.

Ways to group players: **Boys vs Girls**, **Team vs Team** (2 to 4 teams, dealt
randomly or assigned by hand), **1 vs 1**, **Selected youths** and **Random
draw**. Guests (people not on the youths list) can be added in every mode
that lists players.

How it is stored:

- `/gameQuestions/{id}`: the question bank.
- `/gameSessions/{id}`: one document per session, with who started it (their
  login ID and name; shown as "Started by" on the games list and run screen, and
  for information only, since anyone with permission can still run any session), its sides, a frozen
  copy of each round's question, the points awarded per round, and the timer
  and hint settings. Editing or clearing the question bank never changes a
  game that was already played.

Permissions: any exco can read the bank and watch a session. Creating and
running sessions and editing the bank use the existing `canEditEvents`
permission. To give games their own permission later, add it to `Permissions`
and swap the two `canEditEvents` checks in `firestore.rules` and the
`hasPermission("canEditEvents")` calls under `src/app/games`.

**Deploy the new rules**: copy the updated `firestore.rules` into the Firebase
console (or `firebase deploy --only firestore:rules`). No new index is needed.

## Recording and streaming with OBS

Every game session has a private **overlay** link for OBS. On the run screen
(`/games/[id]`), the "Record or stream with OBS" card lists the links.

How it works: OBS's Browser Source can't sign in to the platform, so each
session gets its own overlay document in `/gameOverlays/{key}`. The key is a
long random ID that works as the private link, and it can be read without
signing in (but never listed). The run screen refreshes that document after
every tap, and the overlay page listens to it live, so the video graphics stay
in step with the admin's screen. The document only ever holds what is on screen
at that moment: upcoming questions and answers are blanked, and the current
answer, hint and any unrevealed Who Am I? clues stay hidden until the admin
reveals them. Deleting a session deletes its overlay.

Links (add each as a Browser Source, 1920 x 1080):

- `/overlay/KEY`: round card, timer and scores together.
- `/overlay/KEY?show=round`: the question or board only (the timer sits in its corner).
- `/overlay/KEY?show=scores`: a slim row of score pills.
- `/overlay/KEY?show=timer`: only the countdown.

The overlay is compact by default (a card about 40% of the frame's width, or a
little wider for the quiz board). Options: `&position=top|center|bottom`
(default bottom), `&align=left|center|right` (default center, so
`&align=left` tucks it into a corner), `&size=large` for a bigger card, and
`&scale=0.8` (anything from 0.5 to 2). The timer has its own row above the
question, so it never covers the text.

Suggested OBS setup:

- **Game scene**: your camera (or a phone used as a webcam through an app such as
  DroidCam or Iriun) with the overlay Browser Source above it. Untick "Shutdown
  source when not visible" and "Refresh browser when scene becomes active" so it
  stays live.
- **Worship scene**: capture EasyWorship's output with Display Capture (when it
  outputs to a second screen) or Window Capture, and switch between scenes in OBS.
- **If the camera lags** behind the graphics, add a **Render Delay** filter to the
  overlay source and match the delay.
- A phone that records on its own can't receive the live graphics. Use the OBS
  recording as the main video and the phone as an extra angle, and clap at the
  start so the two line up when editing.
- Run the game from the run screen on a phone or tablet. OBS doesn't need to be
  signed in to anything.

**Deploy the updated `firestore.rules`.** Without the `gameOverlays` rule the
overlay stays blank (the game itself keeps working, and the run screen warns
you). For a session made before overlays existed, use "Create overlay link" on
its run screen.

## Result screens and confetti

Finished games and events now show one result card (winner, ranked bars, scores) on the present screen and the OBS overlay, with confetti when there is a winner. The overlay no longer repeats the score strip under a finished game. Add `&confetti=off` to an overlay URL to turn the confetti off. Confetti is hidden for visitors who prefer reduced motion.

## Public big screen and fullscreen

The big screen now lives at `/screen/[key]`, using the same private key as the OBS overlay (`/overlay/[key]`). It needs no sign-in, so it can be opened on any device or an extended display. It reads the same redacted overlay document, so upcoming questions and face-down cards are never exposed. One link covers a whole games event: cover, each game, standings and final. The "Open big screen" buttons now point there. The old signed-in `/present` pages remain only as a fallback for sessions that have no overlay key. Press **F** or use the button in the header (or on the cover) for fullscreen. Games already on screen pick up the event name and hosts after the next change, or after "Resync overlay" on the event page.

Teaser runs now carry an `overlayKey` and mirror (redacted) to `/gameOverlays/{key}` on every change, so `/screen/[key]` works for teasers too. Older runs get their key the first time the host opens them. No new Firestore rules are needed.

## Final standings message

The games event page has a **Final standings message** card: a ready-to-post text with the overall winner, each game's points per team, every team's points with the names of its players, and the host. **Copy message** or **Open in WhatsApp**. Anyone marked present who isn't on a team in any game (someone who came partway through) is listed in the card with a team picker; the choice is saved on the event as `lateTeams` (person ID → team name) and they're added to that team's player list. No new Firestore rules.

The final standings card also has **View as picture**: a phone-sized standings picture (winner, teams with players, game-by-game points, host) shown full window for a screenshot or snip, with a fullscreen button. Under "Show different team names" you can type display names for the teams; they change only the picture and message (nothing is saved), so the real standings stay as they are.


### Event big screen (cover and agenda)
- On `/events/[id]`, the **Big screen** card (top of the side column) has a live preview, **Cover / Agenda** buttons and an **Open screen** link to `/events/[id]/present`. That page covers the sidebar, listens to the event live and follows whatever is picked, so open it on the projector/TV (signed in) and run it from another window.
- **Cover**: logo, title, theme in quotes, date and time, venue, and an optional line at the bottom (e.g. "Come hungry!"). **Agenda**: the event's agenda as the order of programme (time, item, owner). Mark an item as **on now** (Back / Next item / tap an item); earlier items fade and the next one is tagged "Up next".
- **Look**: seven colour palettes (White, Navy, Blue, Green, Red, Cream, Dark) and faded icon sets that can be mixed: Love, Food, Community, Football, Outdoor games, Worship, Celebration, Learning (or none). E.g. Love Feast: Love + Food + Community; Fitness day: Football + Outdoor games.
- Stored on the event as `screen` (`view`, `palette`, `icons`, `tagline`, `nowIndex`). Needs no new Firestore rule (same `canEditEvents` write as the event). Code: `lib/eventScreen.ts` (palettes, icon sets), `components/EventScreenView.tsx` (the screens, sized in `cqmin` so one component serves the TV and the preview), `components/EventScreenCard.tsx` (controls), `app/events/[id]/present/page.tsx`.
- Event titles on the big screen use **Playfair Display** (`--font-title`, loaded in `app/layout.tsx`, Tailwind `font-title`). Agenda **times** are `HH:mm` from a time input (still optional); older free-text times like "2pm" are shown as written and are read into the time input when edited.


## Year in review (yearly planner)

On the **Yearly planner** page, the **Year in review** card plays an end-of-year slideshow (full screen with **F**, arrow keys / space / swipe to move, **Esc** to close). It is drawn on a fixed 1280 x 720 stage scaled to the screen, so it looks the same on a laptop or a projector. Pick the year on the card (this year or last) and press **Play**.

What it pulls in (any part with nothing in it is simply skipped):
- **Events**: this year's events that have already happened, with the start of their after-event report. Anything the app doesn't know about goes in through **Add highlights & tagline** on the card (an event that was never added, a milestone, a win): a title, a date, a **summary**, the **order of events** (up to 8 steps, e.g. meet up at church, jogging to the venue, warm up, games, group pictures) and, if there were games, **which games** (e.g. race, egg race, football) and whether they were **outdoors**. Those are saved in `/yearReviews/{year}` and mixed into the events in date order. They show a 🎮 Games or 🌳 Outdoor games tag on their card, and are added to the games slide as game days (even if no games were recorded in the app): they count as a game day, and as one outdoor game if they were outdoors. The games themselves are listed only on the games slide, not repeated on the event card. The order of events shows on the event's card as a line of steps ("The day: Meet up at church › Jogging to venue › …"). Four cards fit on a slide; when one of the next four wouldn't fit (a long order of events, say), that slide takes two roomier cards instead, with the steps as a numbered path.
- **Memories** (the last two slides before the thank-you): two scrapbook collage screens shown one after the other, with room for 16 pictures: 6 portraits (some taller than others), 8 landscapes and 2 squares, as tilted photo frames. Until there are photos every frame shows a placeholder icon. **To add pictures on the day:** on the Year in review card, press **Add memories pictures** and choose them. Each is shrunk and its shape (portrait, landscape or square) worked out; the shape can be changed under its thumbnail. The card shows how many of each shape fit (6 portraits, 8 landscapes, 2 squares) and warns if some won't. **Nothing is uploaded or saved**: the pictures live in the browser tab only, so a refresh clears them (moving to another page and back keeps them). They are used by Play and by the PDF / PowerPoint downloads. **Or, to keep them permanently**, put the files in `public/memories/<year>/` and list them in `src/lib/yearReviewPhotos.ts` with their shape; pictures added on the card take over while they are there.
- **Today's events**: an event dated today (the love feast, say, when the slideshow is shown on the day) is included even though it isn't over, with a gold "✨ Today" tag and its time, so the slideshow can be played on the day itself.
- **Games**: game days finished that year, games played, outdoor games, the most-played game, game days won per team and recent game days. Individual (one-youth-per-side) games are counted but their players aren't named.
- **Contributions**: drives that started or ended that year, with total pledged and redeemed, items, and progress per drive. Totals only, never who gave what.
- **Financial totals**: opening balance, money in (with the dues part), money out and the balance (the same figures as the yearly financial report).
- **Next year's plans**: the approved programmes from next year's planner (or, if none are approved yet, the suggestions, labelled as ideas), with months and rough budgets.

**Saving it.** The **Download** button on the card (and the ⤓ button in the slideshow) saves the slideshow as a **PDF** (easy to share on WhatsApp or email) or a **PowerPoint** (.pptx, to present from any laptop or open in Google Slides). Each slide is drawn off-screen at the slideshow's size, with the animations switched off and every number and bar already at its final value, photographed at 1920 x 1080, and put one per page or slide. So the files look exactly like the slideshow, but the slides are pictures: the text inside them can't be edited. It works best in Chrome or Edge (Safari is less reliable at this). The libraries (`html-to-image`, `jspdf`, `pptxgenjs`) are only loaded when someone clicks Download. `next.config.js` has a small addition so `pptxgenjs` builds for the browser; run `npm install` for the new packages.

How it is built and how it looks (palette, type, shapes, motion, how to add a slide, reusing it for other slideshows): see `docs/year-in-review-slideshow.md`.

Code: `lib/yearReview.ts` (gathering the data and the saved extras), `components/YearReviewSlides.tsx` (the slideshow), `components/YearReviewCard.tsx` (the card and editor), `components/yearReviewExport.tsx` and `components/YearReviewExportMenu.tsx` (the PDF / PowerPoint download). Editing highlights needs `canEditEvents`; anyone signed in can play it. **Deploy the updated `firestore.rules`** (new `yearReviews` rule) before saving highlights.


## Fitness warm-ups (Games tab)

A 12 to 15 minute warm-up for outdoor games days (football, races, the egg race), under **Games → Fitness warm-ups** (`/games/warm-ups`). It has 13 moves in four parts (get warm, loosen up, get the legs ready, race build-ups), each with how much to do and a line on how to do it, plus tips for the leader. **Leader mode** (`/games/warm-ups/lead`) shows one move at a time in big letters, for reading from a phone or showing on a screen (arrow keys, space or the buttons to move on; the last card is the water break). **Exercise library.** Below the routine on the page is a library of 30 more exercises in six categories (upper body, lower body, abdomen and core, full body, back and shoulders, neck and joints), each with its description, how many to do, about how long it takes and a difficulty. It has a search box and a difficulty filter, and the categories open and close. The exercises are plain data in `src/lib/warmupLibraryData.ts` (`name`, `category`, `description`, `duration` in seconds, `count`, `unit`, `difficulty`), so **more can be added by pasting them at the end of that list** with no other change. Each one becomes a move automatically: reps get a **counter** with sets read from the unit (`reps per leg` is a right-leg set then a left-leg set; `per side`, `per direction` and `per direction per ankle` likewise), and holds (`holds`, `holds per side`) get a **countdown** for each hold, with a "Next hold" button between them (the exercise's time is shared out across its holds). A few library exercises overlap the routine (arm circles, hip circles, squats and so on) with their own numbers; both are kept. In a games event's fitness session you can pick from the routine and the library together (a new session starts with just the routine ticked, and a search narrows the list); leader mode steps through the picked moves in the order of the routine, then the library.

**Timer, countdown and counter.** In leader mode each move can show a tool under its instructions, set per move in `src/lib/warmups.ts` (`tracker`): a **timer** that counts up from 0:00 (jogging, with a 2:00 goal that gives a signal when reached but keeps counting), a **countdown** that counts down and signals at 0:00 (a pose such as the 20-second plank hold), or a **counter** you tap to count reps, in one or more sets (for example 10 on the left, then 10 on the right, with a "Next" button between). Start, pause, resume and reset are on screen (Enter starts or pauses, or counts one more); there is a short beep (and a buzz on phones) that can be switched off, and the screen is kept awake while leading where the browser allows. Moves measured in distance (runs and shuffles) show only their instructions. **Nothing is recorded or saved**: each timer or count starts fresh when its move comes up.

**In a games event:** the games event page has a **Fitness warm-ups** card where you add one or more **fitness sessions** (for example "Warm-up", then "Before the football") and pick the moves each one uses. Moves are ticked part by part or one by one; a new session starts with the whole routine ticked. Sessions can be renamed, edited, reordered and removed, and each has a **Lead** button that opens leader mode with just its moves (`/games/events/[id]/fitness/[sessionId]`). They are saved on the games event as `fitnessSessions` (a title and the ids of the moves), so there is nothing new to deploy.

The routine itself lives in `src/lib/warmups.ts`, so changing a move, its numbers or the tips means editing that file; `app/games/warm-ups/page.tsx` and `app/games/warm-ups/lead/page.tsx` just display it.


## Guests on attendance

Not everyone at an event or meeting is a youth. In an attendance checklist, **Add someone not on this list** now asks whether the person is a **Guest** or a **Youth**:
- **Guest** (the starting choice): a visitor, kept with that one event or meeting (`/events/{id}/guests/{guestId}`, `/meetings/{id}/guests/{guestId}`). They are never added to the youth list, so they don't appear on it, in dues, in contribution drives or in any youth's attendance history. The checklist shows them in their own **Guests** list with a Guest tag and counts them separately ("12 of 40 present · 3 guests"); the percentage still counts youths only.
- **Youth**: as before, they join the youth list and are marked present.

Each guest has **Make a youth** (adds them to the youth list, marks them present here and removes the guest entry) and **Remove**. For people who were already added as youths but were really guests, the youth list has a **Move to guests** action (for people who can manage roles): it takes them off the youth list and keeps them as a guest at every event and meeting they were marked present at. Like Delete, it is refused for anyone with dues payments or a pledge, or who is an exco. **Guests in the games.** When a games event is linked to a church event, the guests marked on that event's attendance carry over to the games page: the "Attendance and hosts" card counts and names them ("38 marked present and 3 guests"), they can be added to games and external games like anyone present (shown as "Name (guest)"), and they are offered as hosts under "Guests present". Their player id comes from the guest's own id, so a guest keeps the same identity in every game they are put into. Games that were not linked still use their own attendance list, as before.

Code: `lib/guests.ts`, `components/AttendanceChecklist.tsx`, `app/youths/page.tsx`. **Deploy the updated `firestore.rules`** (new `guests` rules under events and meetings) before adding guests.


## Outdoor games in the overall result

The **Overall result** of a games event (on the event page, the big screen, the OBS overlay and the shared standings picture and message) now counts outdoor games as well as quiz games, so an event where every game was outdoors still has a result.
- **Games with teams (football, tug of war…)**: each team's score is its points. Teams join the games played by the same sides, exactly like quiz games: the same team names add up in one table with a column per game, and "Boys vs Girls" teams made by gender join the Boys vs Girls games. So Team A scoring 3 in football and 2 in penalties has 5 points.
- **Races (rounds with places, such as the egg race)** have no team points, so they are listed in "Game by game" with who won (first place of the last round) and the podium, and in the shared message under "Races and other games".
- A game counts once it has teams with a score (or is marked finished), or a race has places. Games with no teams yet, or still 0 to 0, are left out. Results appear in the order the games were played.
- The team lists on the shared picture and message include the members of outdoor teams, and the **Standings** and **Final result** buttons are no longer greyed out when only outdoor games have been played.
- The year in review's team wins count outdoor games too.

Code: `summarizeEvent(sessions, externalGames)` in `lib/gameEvents.ts` (the screens pass the outdoor games in; the overlay loads them when it is written), `externalHasStarted` in `lib/externalGames.ts`, `lib/standingsText.ts`, `components/EventScreens.tsx`.


## Who scored (optional, for team games like football)

In an outdoor game with teams, tick **Track who scored** (below the team buttons) to record scorers. It is off for every game unless someone turns it on, since not every group game works that way.
- With it on, each team gets a **⚽ Who scored?** button that lists that team's players (guests included). Choosing one credits the goal to them and adds one to the team's score.
- A player's goals show as a chip under the team's score (**Ada ×2**), each with a **−** to take back their latest goal (which also lowers the team's score). The **+** and **−** buttons on the score still work for goals you don't need to name; the team shows "1 goal without a scorer" when some goals have no name.
- Turning the switch off hides the scorer controls and keeps what was recorded.
- In the Overall result, a game that tracked scorers lists them under its name ("⚽ Ada 2 · Bayo 1"), and a **Top scorers** list adds up each player's goals across the event's games. It also goes into the shared WhatsApp message. Points work the same either way: the team's score is its points.

The scorers are saved on the outdoor game (`trackScorers`, `scorers`), so there is nothing new to deploy. Code: `scorerTally`, `addScorerPatch`, `removeScorerPatch` and `topScorersOf` in `lib/externalGames.ts`, `components/ExternalTeamsGame.tsx`, `components/EventScreens.tsx`.


## Races with rounds: who is shown as the winner

For a game played in rounds (the egg race, relays), the result no longer shows only the last round:
- **No final**: every round that has places is shown with its own winners. The one-line result, the Overall result and the shared message read "Round 1: Ada · Round 2: Chi · Round 3: Fola", and the game's summary box lists each round's podium.
- **With a final**: only the final's places count. A round named **Final** (also "Grand final" or "The final", but not a semi-final or quarter-final) decides the race, and its winner and podium are the result. The earlier rounds stay on the game's page but are no longer listed as winners.
- A Final with no places yet doesn't hide the other rounds: they stay shown until the final has places.
- Someone who wins two rounds is named once in the list of winners. A race with a single round shows that round's podium, as before.

The rule is `raceOutcome` in `lib/externalGames.ts`, used by the game's summary box, the one-line result, the Overall result and the shared message.

## Games on the event's big screen

On a church event's **Big screen** card, a **Games** button appears next to Cover / Agenda / Item whenever a games event is linked to that event. Pick it and the event's screen (`/events/[id]/present`) shows the games event live: its cover, the game being played, the standings, and the final result. What is on screen is still controlled from the games pages (`/games/events/[id]` and `/games/[id]`); the event page only chooses to show it. Unlink the games event and the screen falls back to the cover. The display is one shared component, `GamesEventScreen`, also used by the games event's own screen.

## The event's big screen is public

`/events/[id]/present` needs no sign-in, so it opens on any computer, TV or projector. It shows the cover, agenda and items in the event's colours, and when **Games** is picked it follows the linked games event. The page reads a small copy of the event kept in `gameOverlays/{eventId}` (title, date, venue, theme, agenda and look only; never budget, tasks or notes). The event page keeps that copy up to date whenever someone who can edit the event has it open and changes something the screen shows. If the screen says "isn't ready", open the event once from the app. No Firestore rule changes are needed.

## Charades

A new game, **Charades**, in the question bank, the game setup and the games event planner. Each round is one thing to act out: `answer` (e.g. King Nebuchadnezzar), a category (Bible characters, Bible stories, Animals and creatures…), an optional **acting tip** and a scripture. On the big screen and overlay it only says "Act it out!" with the category and the timer, and the answer appears when the host reveals it. The host's run screen shows the answer and tip in a "show this to the person acting" panel, with a button that starts the clock once they have seen it. Play is turn by turn: the side that is up acts and guesses, and a miss can be passed to the next side for half points (or to no one). It also works with Whole audience. Use **Load starter questions** on the questions page to add 42 fun starters; bulk add format is `who or what | acting tip | scripture`.

## A separate timer for the side a question is passed to

In turn-by-turn games, when a side misses and the question is passed on for half points, the next side now gets its own countdown. Set it when starting the game: **Seconds when passed on** appears next to the round timer (it shows only for turn-by-turn games with a timer). 0 means the same time as the round. The passed-on clock starts as soon as you press "Missed · pass to…" (also in Charades and the song games, where the first clock waits for you), and the big screen and overlay follow it. Games already running keep the round time for passes.

## Yearly planner: fuller ideas

Based on how the exco meeting minutes were laid out, each programme on the planner now has:

- **Suggested by**: its own field, pre-filled with whoever is typing but editable, so one person can enter everyone's ideas. The card also shows "added by" when it differs.
- **Kind**: Major programme, Side activity or Fellowship idea, with a new **By kind** view.
- **Theme**, **who it is for**, **who is taking it forward**, and **times a year** (a prayer conference three times a year costs its budget three times; the budget is now "each time").
- **Outline**: numbered parts, such as each speaker and what they cover.
- **Things to settle**: concerns, who to invite, what it needs.
- The summary row now shows the **whole plan** budget (everything not declined) next to the approved budget.
- Creating an event from a programme carries the theme, audience, lead, outline, notes and suggester into the event's planning notes.

Older ideas keep working: they show their original adder as the suggester and count as once a year. No Firestore rule changes.

## Planner: names list, "To be handled by", bulk add and download

- **Names from the excos:** "Suggested by" and the new **To be handled by** suggest active excos as you type (Sis/Bro names, with their title or unit). Several names go in separated by commas, and anyone not on the list can still be typed.
- **To be handled by:** who will run a programme if it goes ahead, separate from who suggested it (e.g. suggested by Bro Favour, handled by Sis Bunmi). It shows on the card and is carried into the event's planning notes.
- **Bulk add:** paste one programme per line: `title | kind | month | times a year | suggested by | to be handled by | budget each time | idea | outline | things to settle`. Only the title is needed. A preview shows what will be added and which lines need fixing. `planner-2027-from-minutes.txt` has the plans from the last exco minutes in this format.
- **Share the plan** (replaces the old plain download), in two kinds:
  - **Proposal for the Pastors**: a PDF addressed to the Senior Pastor and the Youth Pastor, with the year at a glance (when, who will handle it, budget for the year and a rough total), then each programme in detail with an approved / not approved box and a comment line, and signature lines for both pastors at the end. A spreadsheet (CSV) is still offered as an extra.
  - **Update for the exco group**: a short message in the bold/italic WhatsApp understands, showing where the plan stands (how many approved or waiting), each programme with its month, who handles it and the budget. It can be edited, copied, or opened straight in WhatsApp.
  - Both have a tick for "Show who suggested each programme" (off for the proposal, on for the group message by default), a tick for the idea/outline/things to settle, and a tick for declined programmes.

## Planner: programmes that go together, and a redesigned page

- **Attached to a bigger programme**: e.g. Professional Sunday attached to the career programme. In the form, pick it under "Attached to a bigger programme". It then shows tucked under that programme ("Comes with it") in the month and other views, takes that programme's month if it has none, and is printed straight after it in the proposal PDF and the group message. Its approval stays separate. (A programme that others are attached to can't itself be attached.)
- **Held together with**: separate programmes meant to run side by side, e.g. the picnics with the heart-to-heart sessions. Pick them in the form; each shows a "Together with…" tag, whichever one you set it from. They stay separate programmes, so Bible study and heart-to-heart can be two things.
- **Bulk add** has two new last columns, `attached to | held together with`, using the titles of other lines (or programmes already in the planner). The preview warns about titles it can't find. The minutes file is updated: Bible study and heart-to-heart are now separate, with the links filled in.
- **Spreadsheet** gains "Attached to" and "Held together with" columns.
- **Page**: a progress bar of approved / waiting / declined with the budgets; search and kind/status filters across every view; tabs for By month, By kind, **By person** (who is handling what, with "nobody yet" last) and By status; a month strip at the top showing how many programmes each month has (tap to jump); cards with a coloured edge by kind.

## Karaoke

Games → **Karaoke** tab. Keep a library of YouTube songs (paste a link; the title and musician fill in from YouTube and can be edited), then **Start a karaoke session**, optionally for a church event.

- A session has a lineup (order, optional singer name per song) and host controls: Cover / Song / Lineup on the screen, Previous / Play / Pause / Restart / Next.
- The sound plays on the **big screen** (`/screen/<key>`, no sign-in), not on the host's page. The screen asks for one tap first because browsers block sound until someone touches the page.
- On an event page, the **Karaoke** card starts or adds a session. Once added, the event's Big screen card gets a **Karaoke** button, and `/events/<id>/present` follows the session.
- Some YouTube videos refuse to play on other sites; the screen says so. Use another upload of the song.
- New Firestore collections `karaokeSongs` and `karaokeSessions` (rules in `firestore.rules`: exco read, `canEditEvents` write). **Deploy the rules** or the pages will show a load error.

### Games event: list the games
On a games event page, the Games card has **List the games** / **Edit the list** to tick the games planned for the day (works for events started from a church event too). The cover screen updates. Karaoke's big screen no longer shows "Up next".

# JOBORA — Premium Job Recruitment Platform

A modern, responsive, zero-build-dependency job recruitment platform built with a **premium blue and white theme** connecting **Job Seekers**, **Employers / Recruiters**, and **Platform Administrators** across 24 integrated modules — complete with **live company HQ maps**, **office photography**, **achievements & certifications**, **real-time cross-tab messaging**, **IndexedDB persistence**, **SHA-256 + JWT-style session authentication**, and a **unified REST-style API layer**.

---

## 1. Application Name

- **Name:** JOBORA (JOBORA — Premium Job Recruitment Platform)
- **Tagline:** *Where Ambition Meets Opportunity*
- **Web App Manifest Short Name:** `JOBORA`
- **Repository:** `https://github.com/hemansi26bscit-debug/APP-MOCK-2.git`

## 2. Application ID

- **Package / Application ID:** `com.jobora.app` *(configured in [`android-app/AndroidManifest.xml`](android-app/AndroidManifest.xml))*
- **Android Version:** `1.0.0` (`versionCode: 1`, `minSdkVersion: 24`, `targetSdkVersion: 36`)
- **API Layer Version:** `2.0.0` (`window.JOBORA_API`)
- **Internal Storage & Channel IDs:**
  - IndexedDB Database ID: `jobora_db`
  - Fallback State Key (`localStorage`): `jobora_state_v1`
  - Real-Time Messaging Channel (`BroadcastChannel`): `jobora_chat_v1`

---

## 3. Application Features

### Onboarding, Branding & Authentication
1. **Premium Blue & White Theme** — Royal navy, cobalt, sky azure, crisp white cards, and responsive CSS Grid/Flexbox layouts.
2. **Redesigned Brand Identity** — Custom career-ascent chevron and diamond-star logo ([`assets/logo.svg`](assets/logo.svg)), synced favicon, web manifest, and Android launcher drawables.
3. **Animated Splash Screen** — Concentric halo rings, orbiting glow, sheen sweep, cycling status text, Skip, and Replay controls.
4. **Welcome Screen** — Two-column hero with **Get Started**, **Log In**, and **Sign Up** actions.
5. **Secure Login Page** — Email/password validation, Caps Lock warning, 5-attempt lockout countdown, and Forgot Password reset flow.
6. **Separate Registration Forms** — Dedicated **Job Seeker** and **Employer** registration forms with live password strength meters.
7. **OTP Verification** — 6-digit Email or Mobile Number OTP with auto-advance, paste support, demo auto-fill, expiry timer, and resend cooldown.

### Job Seeker Experience
8. **Modern Job Seeker Dashboard** — Personalized greeting, KPI cards, command search bar, profile strength tracker, upcoming interviews widget, and **Recommended Jobs**.
9. **Dedicated Job Search Page** — Keyword, company, and location autocomplete search with keyboard navigation (`/`, `Ctrl+K`, `↑`/`↓`, `Enter`, `S`).
10. **Industry Categories** — Curated roles across **IT, Banking, Marketing, Engineering, Healthcare**, Design, Product, and Data.
11. **5 Multi-Facet Filters** — Salary range + presets, Location, Experience, Job Type, and Work Mode with removable filter chips.
12. **Detailed Job Information Page** — Full role overview, skill-match breakdown, perks, similar roles, live company HQ status/directions card, share link, and sticky **Apply Now**.
13. **Job Seeker Profile & Achievements** — Photo upload (synced to topbar), editable bio, work experience timeline, education timeline, dynamic skills, and **Achievements & Certifications** with modal creation and resume sync.
14. **Resume Center** — Drag-and-drop upload, live inline PDF/sheet preview, download (original or generated printable resume), and replacement.
15. **Saved Jobs Hub** — Bookmarking, KPI stats, search/filter/sort toolbar, personal prep notes, and Clear All confirmation.
16. **Application Status Tracker** — Visual progress stepper across **`Applied`**, **`Shortlisted`**, **`Selected`**, and **`Rejected`**.

### Employer, Companies & Live Locations
17. **Employer Dashboard** — Hiring KPIs, visual funnel distribution bar, searchable applicant pipeline, and job pause/reopen/edit management.
18. **Enhanced Job Posting & Editing** — Live salary preview, skill chips, location autocomplete, requirements, responsibilities, and benefits.
19. **3-Tab Candidate Viewer** — Employer review modal covering **Application Details**, **Full Profile**, and **Resume Preview/Download**.
20. **Interview Scheduling** — Date, time, timezone, duration, format (`Video Call`, `Phone Call`, `In-Person`), meeting link/address, and **`.ics` calendar invite export**.
21. **Real-Time Messaging System** — 2-pane chat with cross-tab **`BroadcastChannel`** sync, read receipts (`✓✓`), typing indicator, quick replies, and resume attachments.
22. **Categorized Notifications** — Unread count badge, popover, full Notification Center (**New Jobs, Applications, Interviews, Status Updates**), and preference toggles.
23. **Company Profiles, Photos & Live Locations** — All 8 companies include bundled office photography ([`assets/companies/`](assets/companies/)), full HQ addresses, GPS coordinates, IANA timezones, live local office time & **Open/Closed** indicator dots, Haversine distance (`Use My Location`), **Nearest First** sorting, **Grid / Live Map** OpenStreetMap explorer, quick-jump **Map** buttons, zoom controls (`+`/`-`), **Copy Address**, Google Maps **Directions**, and follow toggles.

### Governance, UX & Core Infrastructure
24. **Admin Dashboard** — 4-tab console for **Users** (suspend/activate/delete), **Employers** (verify/unverify/remove), **Jobs** (pause/reopen/delete), and **Reports** (resolve/dismiss), plus `.json` report export.
25. **Database, Auth & Unified API** — IndexedDB (`jobora_db`) with `localStorage` fallback, salted SHA-256 + JWT-style session tokens, async `window.JOBORA_API` service layer, and live **System Status** modal.
26. **Installability, Accessibility & UX Polish** — `manifest.json`, Open Graph/Twitter meta tags, Keyboard Shortcuts modal (`?` key & footer link), floating scroll-to-top button, `prefers-reduced-motion` support, `:focus-visible` keyboard rings, and `@media print` styles.

---

## 4. End Users

| User Role | Who They Are | What They Can Do in JOBORA |
| --- | --- | --- |
| **Job Seekers** (`candidate`) | Students, graduates, and working professionals looking for new roles. | Search & filter jobs, inspect match scores, bookmark favorites with notes, maintain profile/achievements/resume, apply in one click, track application statuses (`Applied` → `Shortlisted` → `Selected` / `Rejected`), explore company photos & live HQ locations/distances, attend scheduled interviews (`.ics`), and chat with employers in real time. |
| **Employers / Recruiters** (`recruiter`) | Hiring managers, HR teams, and founders sourcing talent. | Register company accounts, post/edit/pause jobs with skills & salary ranges, inspect applicants via the 3-tab Candidate Viewer (details, profile, resume), advance candidates through hiring stages, schedule video/phone/in-person interviews, and message candidates directly. |
| **Platform Administrators** (`admin`) | Trust, safety, and operations managers overseeing the marketplace. | Monitor platform KPIs, verify or remove employers, suspend/activate/delete users, moderate job listings, resolve or dismiss user reports, export `.json` report snapshots, and inspect database/auth health via **System Status**. |

---

## 5. Technical Flow

### Architecture & Request Flow

```mermaid
flowchart TD
    A["index.html (App Shell & Screens)"] --> B["Onboarding: Splash → Welcome → Login / Register / OTP"]
    B --> C["js/auth.js (Salted SHA-256 & JWT-style Session Token)"]
    C --> D["js/app.js (SPA Router, Role Switcher & View Renderers)"]
    D --> E["Candidate Workspace (Dashboard, Search, Job Detail, Saved, Apps, Profile, Companies)"]
    D --> F["Recruiter Workspace (Dashboard, Post/Edit Job, Candidate Viewer, Interviews)"]
    D --> G["Admin Workspace (Users, Employers, Jobs, Reports)"]
    D --> H["js/api.js (window.JOBORA_API Async Service Layer)"]
    H --> I["js/db.js (IndexedDB: jobora_db)"]
    I --> J["localStorage Fallback (jobora_state_v1) + Non-Destructive Migrations"]
    D --> K["Browser APIs: Geolocation, BroadcastChannel, Clipboard, File/Print"]
    K --> L["External Map Embeds & Directions: OpenStreetMap / Google Maps"]
```

### Step-by-Step Lifecycle

1. **Bootstrap & Migration:** Loading `index.html` mounts the ES module entry point `js/app.js`, opens IndexedDB (`js/db.js`), hydrates `localStorage` (`jobora_state_v1`) with non-destructive migrations (ensuring new seeded jobs, statuses, company photos, achievements, and live HQ coordinates exist for returning users), and triggers the animated splash screen.
2. **Authentication & OTP:** Users sign in, register as a Job Seeker or Employer, or complete 6-digit Email/SMS OTP verification. `js/auth.js` hashes credentials with salted SHA-256 and issues a 3-part JWT-style session token stored client-side.
3. **Role-Based SPA Rendering:** Once inside the app, users navigate smoothly across Candidate, Recruiter, and Admin workspaces. State updates mutate the in-memory store, re-render the active view via `renderMain()`, and attach view-specific event listeners.
4. **Data Persistence & API Layer:** Changes persist immediately to `localStorage` and sync asynchronously through `window.JOBORA_API` (`js/api.js`) into IndexedDB (`jobora_db`). Passing a `remoteBaseUrl` switches `JOBORA_API` from `local-indexeddb` mode to a live REST backend with Bearer token auth.
5. **Live Location & Distance Flow:** When a user opens **Companies** or **Job Details**, `getLiveOfficeStatus()` computes real-time local office hours and Open/Closed state from each company's IANA timezone, embeds an OpenStreetMap HQ map (`buildOsmEmbedUrl()`), and links Google Maps directions (`buildDirectionsUrl()`). Clicking **Use My Location** triggers `navigator.geolocation`, computes Haversine distances (`haversineKm()`), and enables **Nearest First** sorting.
6. **Real-Time Messaging & Notifications:** Sending a message writes to state and broadcasts over `BroadcastChannel('jobora_chat_v1')` (plus `storage` events) so open tabs update instantly with unread counts and read receipts. Categorized notifications respect user preference toggles.
7. **Verification & Quality Gates:** Running `node tests/verify_jobora.mjs` validates JS syntax, unique HTML IDs, CSS brace balance, SVG icon completeness, data relationships, company photo assets, live location metadata, auth/session tokens, API CRUD lifecycle, HTTP 200 serving, route coverage, manifest, accessibility/print CSS, and docs.

---

## Project Structure

```text
.
├── index.html             # App shell, Splash, Welcome, Login, Register, OTP & modals
├── manifest.json          # Web app manifest for installability
├── css/
│   └── styles.css         # Blue & white design system, responsive, a11y & print styles
├── assets/
│   ├── logo.svg           # Standalone redesigned JOBORA career-ascent logo
│   └── companies/         # Bundled local office photos for all 8 seeded companies
├── js/
│   ├── db.js              # IndexedDB structured database layer with fallback
│   ├── auth.js            # Salted SHA-256 hashing & JWT-style session tokens
│   ├── api.js             # Unified REST-style async API service layer
│   ├── data.js            # Seeded jobs, companies (coords/timezones), chats & reports
│   ├── icons.js           # Inline SVG icon library and brand mark
│   └── app.js             # Complete SPA router, state manager, and all modules
├── android-app/           # Native Android WebView wrapper source (com.jobora.app)
├── docs/
│   └── API.md             # JOBORA_API endpoint & envelope reference
├── tests/
│   └── verify_jobora.mjs  # Automated end-to-end verification suite
├── CHANGELOG.md
├── CONTRIBUTING.md
├── .gitignore
└── README.md
```

---

## Running Locally & Verifying

Start a local static server from the repository root (required for ES modules):

```bash
npx serve .
```

Run the automated end-to-end verification suite:

```bash
node tests/verify_jobora.mjs
```

### Helpful Tips
- Press **`?`** anywhere inside the app to view all keyboard shortcuts.
- Click **System status** in the footer (or run `await window.JOBORA_API.health()` in DevTools) to inspect live database, session, and API metrics.
- See [`docs/API.md`](docs/API.md), [`CONTRIBUTING.md`](CONTRIBUTING.md), and [`CHANGELOG.md`](CHANGELOG.md) for further details.

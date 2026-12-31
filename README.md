# JOBORA — Complete Job Recruitment Platform

A modern, responsive job recruitment platform built with a **premium blue and white theme** — connecting **Job Seekers**, **Employers / Recruiters**, and **Platform Admins** across 24 integrated modules backed by **IndexedDB**, **salted SHA-256 + JWT-style session authentication**, and a **unified REST-style API layer**.

## All 24 Integrated Modules

### Onboarding & Authentication
1. **Premium Blue & White Theme** — Royal navy, cobalt, sky azure, crisp white cards, and responsive CSS Grid/Flexbox.
2. **Animated Splash Screen** — Concentric halo rings, orbiting glow, sheen sweep, progress status cycling, Skip & Replay.
3. **Welcome Screen** — Two-column hero with **Get Started**, **Log In**, and **Sign Up** actions.
4. **Secure Login Page** — Email & password verification, Caps Lock warning, 5-attempt lockout countdown, and Forgot Password reset flow.
5. **Separate Registration Forms** — Dedicated **Job Seeker** and **Employer** onboarding forms with live password strength meters.
6. **OTP Verification** — 6-digit Email or Mobile Number OTP with auto-advance, paste support, expiry timer, and resend cooldown.

### Job Seeker Experience
7. **Modern Job Seeker Dashboard** — Greeting, KPI cards, command search bar, profile strength, and **Recommended Jobs**.
8. **Dedicated Job Search Page** — Keyword, company, and location autocomplete search with keyboard navigation (`/`, `Ctrl+K`, `↑↓`, `Enter`, `S`).
9. **Industry Categories** — Curated roles across **IT, Banking, Marketing, Engineering, Healthcare**, Design, Product, and Data.
10. **5 Multi-Facet Filters** — Salary range + presets, Location, Experience, Job Type, and Work Mode with removable chips.
11. **Detailed Job Information Page** — Full editorial role overview, skills match breakdown, perks, similar roles, share, and sticky **Apply Now**.
12. **Job Seeker Profile** — Profile photo upload (synced to topbar), editable bio, work experience timeline, education timeline, achievements & certifications, and dynamic skills.
13. **Resume Center** — Drag-and-drop Upload, live inline PDF/Sheet Preview, Download (original or generated printable resume), and Replace.
14. **Saved Jobs Hub** — Bookmarking, summary KPIs, search/filter/sort toolbar, personal prep notes, and Clear All confirmation.
15. **Application Status Tracker** — Visual progress pipeline across **`Applied`**, **`Shortlisted`**, **`Selected`**, and **`Rejected`**.

### Employer & Communication Suite
16. **Employer Dashboard** — KPIs, visual hiring funnel distribution bar, searchable applicant pipeline, and job posting management.
17. **Enhanced Job Posting & Editing** — Salary live preview, live skill chips, location autocomplete, multi-line requirements, responsibilities, and perks.
18. **Candidate Viewer Modal** — 3-tab employer review for **Application Details**, **Full Profile**, and **Resume Preview/Download**.
19. **Interview Scheduling** — Date, time, timezone, duration, format (`Video Call`, `Phone Call`, `In-Person`), meeting link/address, and **`.ics` calendar invite export**.
20. **Real-Time Messaging System** — 2-pane chat with cross-tab **`BroadcastChannel`** real-time sync, read receipts (`✓✓`), typing indicator, quick replies, and resume attachments.
21. **Categorized Notifications** — Bell unread count badge, popover, full Notification Center (**New Jobs, Applications, Interviews, Status Updates**), and preference toggles.
22. **Company Profiles & Live Locations** — Searchable directory with bundled office photos, Grid / **Live Map** explorer (OpenStreetMap), live local office time & Open/Closed status, Haversine distance (`Use My Location`), nearest-first sorting, zoom controls, Google Maps directions, follow toggle, and open jobs.

### Governance & Core Infrastructure
23. **Admin Dashboard** — 4-tab console to manage **Users** (suspend/activate/delete), **Employers** (verify/unverify/remove), **Jobs** (pause/reopen/delete), and **Reports** (resolve/dismiss), plus `.json` report export.
24. **Database, Auth & API Layer** — Browser **IndexedDB (`jobora_db`)** with `localStorage` fallback, salted **SHA-256 + JWT-style session tokens**, unified async **`JOBORA_API`** layer (`window.JOBORA_API`, ready to attach a remote REST `baseUrl`), live **System Status** modal, and responsive design across desktop, tablet, and mobile.

## Project Structure

```
.
├── index.html          # App shell, Splash, Welcome, Login, Register, OTP & modals
├── manifest.json       # Web app manifest for installability
├── css/
│   └── styles.css      # Blue & white design system, responsive, a11y & print styles
├── assets/
│   ├── logo.svg        # Standalone redesigned JOBORA career-ascent logo
│   └── companies/      # Local office photography for all 8 seeded companies
├── js/
│   ├── db.js           # IndexedDB structured database layer with fallback
│   ├── auth.js         # Salted SHA-256 hashing & JWT-style session tokens
│   ├── api.js          # Unified REST-style async API service layer
│   ├── data.js         # Seeded jobs, companies (coords/timezones), chats & reports
│   ├── icons.js        # Clean inline SVG icon library and brand mark
│   └── app.js          # Complete SPA router, state manager, and all 24 modules
├── docs/
│   └── API.md          # JOBORA_API endpoint & envelope reference
├── tests/
│   └── verify_jobora.mjs # Automated end-to-end verification suite
├── CHANGELOG.md
├── CONTRIBUTING.md
├── .gitignore
└── README.md
```

## Running Locally & Verifying

Run a local static server from the project root:

```bash
npx serve .
```

Run the automated verification suite:

```bash
node tests/verify_jobora.mjs
```

Press `?` anywhere in the app to view keyboard shortcuts, inspect `await window.JOBORA_API.health()` in the browser console, or click **System status** in the app footer. See [docs/API.md](docs/API.md) and [CONTRIBUTING.md](CONTRIBUTING.md) for details.

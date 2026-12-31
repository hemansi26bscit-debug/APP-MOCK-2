# Changelog

All notable milestones shipped in **JOBORA**.

## [2.3.0] — Live Locations, PWA Metadata & UX Polish
- **Companies Live Location**: Full HQ addresses, GPS coordinates, IANA timezones, live local office time & Open/Closed indicator dots, Haversine distance calculations (`Use My Location`), **Nearest First** distance sorting, split-pane **Live Map** explorer with OpenStreetMap embeds, empty-state handling, zoom controls, Google Maps directions, and dedicated `Copy Address` action.
- **Job Detail Company Card**: Added live office time, distance badge, address, Directions link, and Copy button inside the right rail.
- **Quick-Jump Map Pill**: Added direct map shortcut button on company card cover photos and live open-office count in the directory header.
- **Accessibility & UX**: Added `manifest.json` + standalone `assets/logo.svg`, Open Graph/Twitter meta tags, Keyboard Shortcuts modal (`?` key & footer link), floating scroll-to-top button, `prefers-reduced-motion` support, `:focus-visible` keyboard rings, and `@media print` stylesheet.
- **Documentation & Tests**: Added `docs/API.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, and expanded `tests/verify_jobora.mjs`.

## [2.2.0] — Brand Redesign, Office Photos & Achievements
- Redesigned **JOBORA** logo with career-ascent chevrons and diamond star across SVG icons, favicon, and Android launcher drawables.
- Added 8 bundled local company office photos under `assets/companies/` wired across Company Directory, Company Profiles, and Job Detail pages.
- Added **Job Seeker Achievements & Certifications** section with modal creation, Awards counter, and resume export sync.

## [2.1.0] — Database, Auth, Unified API & Verification
- Added **IndexedDB** persistence (`js/db.js`), salted **SHA-256 + JWT-style session tokens** (`js/auth.js`), and unified **`window.JOBORA_API`** layer (`js/api.js`) with live **System Status** modal.
- Added automated verification suite (`tests/verify_jobora.mjs`).

## [2.0.0] — Core 24-Module Recruitment Platform
- Onboarding: Blue-and-white theme, animated splash screen, welcome screen, secure login with lockout & forgot password, separate Job Seeker / Employer registration, and 6-digit Email/SMS OTP verification.
- Job Seeker: Dashboard, keyword/company/location search with autocomplete & keyboard navigation, IT/Banking/Marketing/Engineering/Healthcare categories, 5 multi-facet filters, Job Information page, Profile & Resume Center, Saved Jobs hub, and Application Status tracker (`Applied`, `Shortlisted`, `Selected`, `Rejected`).
- Employer & Governance: Employer Dashboard, Post/Edit Job modals, 3-tab Candidate Viewer, Interview Scheduling with `.ics` export, real-time cross-tab `BroadcastChannel` Messaging, categorized Notification Center, Company Profiles, and 4-tab Admin Dashboard.

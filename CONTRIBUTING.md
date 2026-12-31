# Contributing to JOBORA

Thank you for contributing to **JOBORA**! The project is intentionally built with **zero build dependencies** so anyone can run, inspect, and test it in seconds.

## Local Development

1. Run any static HTTP server from the repository root (for ES module support):
   ```bash
   npx serve .
   ```
2. Open the local URL in your browser. Changes to HTML, CSS, or JS take effect on refresh.

## Architecture Overview

- `index.html` — App shell, onboarding screens (Splash, Welcome, Login, Register, OTP), modals, and footer.
- `css/styles.css` — Blue-and-white design tokens, responsive layouts, print styles, and accessibility rules.
- `js/data.js` — Seeded jobs, companies (with photos, addresses, coordinates, and timezones), applicants, interviews, chats, and admin reports.
- `js/icons.js` — Inline SVG icons and the redesigned JOBORA career-ascent logo.
- `js/db.js`, `js/auth.js`, `js/api.js` — IndexedDB persistence, SHA-256 + JWT-style sessions, and unified async API layer.
- `js/app.js` — SPA router, state migrations, and UI renderers.
- `assets/` — Standalone app logo SVG and company office photos (`assets/companies/`).
- `tests/verify_jobora.mjs` — Automated end-to-end verification suite.

## Running Verification

Always run the full verification suite before committing:

```bash
node tests/verify_jobora.mjs
```

All checks must pass (`0 failed`) including JS syntax checks, duplicate DOM ID checks, CSS brace balance, SVG icon completeness, data relationships, company assets, auth/API tests, and route integrity.

## Guidelines

- Keep the **blue-and-white theme** and clean card hierarchy consistent across views.
- Add non-destructive migrations inside `loadState()` whenever adding new fields to seeded records.
- Prefer appending new CSS blocks cleanly and verifying brace balance.
- Never commit build artifacts (`android-app/build/`) or unrelated nested repositories (`greatest/`).

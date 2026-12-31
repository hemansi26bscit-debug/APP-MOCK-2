# JOBORA — Smart Job Recruitment Platform

A modern, responsive job recruitment web application built with a **premium blue and white theme**. Designed for both **candidates** discovering opportunities and **recruiters** managing postings and applicants.

## Features

### Candidate Experience
- **Hero Search & Live Filtering**: Search by role, company, or skill; filter by location, work mode (Remote / Hybrid / On-site), experience level, category, and minimum salary; sort by relevance, salary, or date.
- **Rich Job Detail Drawer**: View role summary, key responsibilities, qualifications, benefits, company profile, and personalized skill match breakdown.
- **One-Click Application Flow**: Submit applications with contact details, resume upload selection, and cover note.
- **Saved Jobs**: Bookmark roles and manage your shortlist effortlessly.
- **Applications Tracker**: Track application progress with visual pipeline stages (`Applied` → `In Review` → `Interview` → `Offer`) and withdraw options.
- **Companies Directory**: Browse featured hiring companies and jump directly to their open roles.
- **Editable Candidate Profile**: Manage headline, bio, skills tags, expected salary, resume details, and open-to-work status (persisted in `localStorage`).

### Recruiter Studio
- **Live Analytics Overview**: Active postings, total applicants, interviews scheduled, and offers extended.
- **Post a New Job**: Publish roles that immediately appear on the candidate job board.
- **Applicant Pipeline Management**: Review candidates and update their hiring status in real time.

## Tech Stack
- **HTML5** (semantic markup & accessible dialogs/drawers)
- **CSS3** (custom properties design system, glassmorphism, responsive CSS Grid & Flexbox)
- **Vanilla JavaScript (ES Modules)** with `localStorage` state persistence
- Zero build dependencies — ready to open directly or deploy on **GitHub Pages**.

## Project Structure

```
.
├── index.html        # App shell, header, views, modals, and drawers
├── css/
│   └── styles.css    # Premium blue & white design system and responsive styles
├── js/
│   ├── data.js       # Curated jobs, companies, applicants, and default profile
│   ├── icons.js      # Clean inline SVG icon library and brand mark
│   └── app.js        # State management, filtering, rendering, and interactions
├── .gitignore
└── README.md
```

## Running Locally

Open `index.html` in any modern browser, or serve it with a local static server:

```bash
npx serve .
```

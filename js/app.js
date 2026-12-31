import {
  INITIAL_COMPANIES,
  INITIAL_JOBS,
  INITIAL_APPLICATIONS,
  INITIAL_RECRUITER_APPLICANTS,
  INITIAL_INTERVIEWS,
  INITIAL_CONVERSATIONS,
  INITIAL_NOTIFICATIONS,
  INITIAL_ADMIN_USERS,
  INITIAL_REPORTS,
  DEFAULT_PROFILE,
  CATEGORIES,
  WORK_MODES,
  EXPERIENCE_LEVELS,
  JOB_TYPES,
  SALARY_BANDS,
  APPLICATION_STAGES,
  RECRUITER_STAGES,
} from './data.js';
import { brandLogoSvg, icon } from './icons.js';
import { createJoboraApi } from './api.js';
import { dbSyncSnapshot, openDatabase } from './db.js';
import { createSessionToken, getActiveSession, clearSession } from './auth.js';

const STORAGE_KEY = 'jobora_state_v1';

// Safe HTML escaping for user-provided strings
function esc(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'JB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatDaysAgo(days) {
  if (days <= 0) return 'Just now';
  if (days === 1) return '1d ago';
  return `${days}d ago`;
}

function loadState() {
  const defaults = {
    mode: 'candidate', // 'candidate' | 'recruiter'
    view: 'discover', // 'discover' | 'search' | 'saved' | 'applications' | 'companies' | 'profile' | 'recruiter'
    hasEntered: false,
    authUser: null,
    recentSearches: [
      { keyword: 'React', company: '', location: 'Remote' },
      { keyword: 'Designer', company: 'Lumina Studio', location: '' },
    ],
    jobs: structuredClone(INITIAL_JOBS),
    companies: structuredClone(INITIAL_COMPANIES),
    savedIds: ['job-103', 'job-107'],
    followedCompanyIds: ['cloudwave', 'aether-ai'],
    savedNotes: {
      'job-103': 'Strong AI product role — highlight SQL & analytics project.',
    },
    applications: structuredClone(INITIAL_APPLICATIONS),
    recruiterApplicants: structuredClone(INITIAL_RECRUITER_APPLICANTS),
    interviews: structuredClone(INITIAL_INTERVIEWS),
    conversations: structuredClone(INITIAL_CONVERSATIONS),
    notifications: structuredClone(INITIAL_NOTIFICATIONS),
    adminUsers: structuredClone(INITIAL_ADMIN_USERS),
    reports: structuredClone(INITIAL_REPORTS),
    notifPrefs: {
      job: true,
      application: true,
      interview: true,
      status: true,
    },
    profile: structuredClone(DEFAULT_PROFILE),
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw);
    const mergedJobs = Array.isArray(saved.jobs) ? saved.jobs.map((j) => (j.category === 'Finance' ? { ...j, category: 'Banking' } : j)) : defaults.jobs;
    if (Array.isArray(saved.jobs)) {
      const existingIds = new Set(mergedJobs.map((j) => j.id));
      INITIAL_JOBS.forEach((seed) => {
        if (!existingIds.has(seed.id)) mergedJobs.push(structuredClone(seed));
        else if (seed.id === 'job-110') {
          const match = mergedJobs.find((j) => j.id === 'job-110');
          if (match && match.category === 'Engineering') match.category = 'IT';
        }
      });
    }
    const mapLegacyStatus = (st) => {
      if (st === 'New') return 'Applied';
      if (st === 'In Review' || st === 'Interview') return 'Shortlisted';
      if (st === 'Offer') return 'Selected';
      if (st === 'Declined') return 'Rejected';
      return st;
    };

    const migratedApps = Array.isArray(saved.applications)
      ? saved.applications.map((a) => ({ ...a, status: mapLegacyStatus(a.status) }))
      : defaults.applications;
    if (Array.isArray(saved.applications)) {
      const hasAllFour = ['Applied', 'Shortlisted', 'Selected', 'Rejected'].every((st) =>
        migratedApps.some((a) => a.status === st)
      );
      if (!hasAllFour) {
        const existingAppIds = new Set(migratedApps.map((a) => a.jobId));
        INITIAL_APPLICATIONS.forEach((seed) => {
          if (!existingAppIds.has(seed.jobId)) migratedApps.push(structuredClone(seed));
        });
      }
    }

    const migratedRecApplicants = Array.isArray(saved.recruiterApplicants)
      ? saved.recruiterApplicants.map((c) => {
          const seed = INITIAL_RECRUITER_APPLICANTS.find((s) => s.id === c.id);
          return {
            ...(seed || {}),
            ...c,
            status: mapLegacyStatus(c.status),
            workHistory: Array.isArray(c.workHistory) ? c.workHistory : seed?.workHistory || [],
            education: Array.isArray(c.education) ? c.education : seed?.education || [],
          };
        })
      : defaults.recruiterApplicants;

    const normalizeNotif = (n) => {
      const cat = n.category || (n.type === 'posted' || n.type === 'match' ? 'job' : n.type === 'applied' ? 'application' : n.type === 'interview' ? 'interview' : n.type === 'status' ? 'status' : 'job');
      return {
        ...n,
        category: cat,
        body: n.body || '',
        targetView: n.targetView || (cat === 'job' ? 'discover' : 'applications'),
      };
    };

    const mergedNotifs = Array.isArray(saved.notifications)
      ? saved.notifications.map(normalizeNotif)
      : defaults.notifications;
    if (Array.isArray(saved.notifications)) {
      const cats = new Set(mergedNotifs.map((n) => n.category));
      if (!cats.has('job') || !cats.has('application') || !cats.has('interview') || !cats.has('status')) {
        const ids = new Set(mergedNotifs.map((n) => n.id));
        INITIAL_NOTIFICATIONS.forEach((seed) => {
          if (!ids.has(seed.id)) mergedNotifs.push(structuredClone(seed));
        });
      }
    }

    const mergedCompanies = Array.isArray(saved.companies)
      ? saved.companies.map((c) => {
          const seed = INITIAL_COMPANIES.find((s) => s.id === c.id);
          if (!seed) return c;
          return {
            ...c,
            photo: c.photo || seed.photo,
            address: c.address || seed.address,
            lat: typeof c.lat === 'number' ? c.lat : seed.lat,
            lng: typeof c.lng === 'number' ? c.lng : seed.lng,
            timezone: c.timezone || seed.timezone,
          };
        })
      : defaults.companies;

    return {
      ...defaults,
      ...saved,
      jobs: mergedJobs,
      companies: mergedCompanies,
      applications: migratedApps,
      recruiterApplicants: migratedRecApplicants,
      interviews: Array.isArray(saved.interviews) ? saved.interviews : defaults.interviews,
      conversations: Array.isArray(saved.conversations) ? saved.conversations : defaults.conversations,
      adminUsers: Array.isArray(saved.adminUsers) ? saved.adminUsers : defaults.adminUsers,
      reports: Array.isArray(saved.reports) ? saved.reports : defaults.reports,
      notifications: mergedNotifs,
      notifPrefs: { ...defaults.notifPrefs, ...(saved.notifPrefs || {}) },
      profile: {
        ...defaults.profile,
        ...(saved.profile || {}),
        workHistory: Array.isArray(saved.profile?.workHistory)
          ? saved.profile.workHistory
          : defaults.profile.workHistory,
        education: Array.isArray(saved.profile?.education)
          ? saved.profile.education
          : defaults.profile.education,
        achievements: Array.isArray(saved.profile?.achievements)
          ? saved.profile.achievements
          : defaults.profile.achievements,
      },
    };
  } catch {
    return defaults;
  }
}

let state = loadState();

// Ephemeral UI state
const ui = {
  search: '',
  location: '',
  category: 'All',
  workMode: 'All',
  experience: 'All',
  jobType: 'All',
  minSalary: 0,
  sort: 'relevant',
  companyFilter: null,
  appStageFilter: 'All',
  recruiterStageFilter: 'All',
  mobileFiltersOpen: false,
  drawerJobId: null,
  activeJobId: null,
  prevView: 'discover',
  // Dedicated Job Search page state
  advKeyword: '',
  advCompany: '',
  advLocation: '',
  advCategory: 'All',
  advWorkMode: 'All',
  advExperience: 'All',
  advJobType: 'All',
  advMinSalary: 0,
  advSort: 'relevant',
  kbdIndex: -1,
  // Saved jobs view state
  savedSearch: '',
  savedCategory: 'All',
  savedSort: 'match',
  // Employer dashboard state
  empCandSearch: '',
  empJobFilter: 'All',
  empJobSearch: '',
  // Real-time messaging state
  activeConvId: 'conv-1',
  msgSearch: '',
  msgFilter: 'all',
  typingConvId: null,
  // Notification center state
  notifFilter: 'all',
  // Companies directory & profile state
  activeCompanyId: null,
  compSearch: '',
  compIndustry: 'All',
  compViewMode: 'grid', // 'grid' | 'map'
  compSortByDistance: false,
  mapSelectedCoId: 'cloudwave',
  cpMapDelta: 0.012,
  userLocation: null, // { lat, lng }
  // Admin dashboard state
  adminTab: 'users',
  adminSearch: '',
};

let dbSyncTimer = null;

function persist() {
  const snapshot = {
    mode: state.mode,
    view: state.view,
    hasEntered: state.hasEntered,
    authUser: state.authUser,
    recentSearches: state.recentSearches,
    jobs: state.jobs,
    companies: state.companies,
    savedIds: state.savedIds,
    followedCompanyIds: state.followedCompanyIds,
    savedNotes: state.savedNotes,
    applications: state.applications,
    recruiterApplicants: state.recruiterApplicants,
    interviews: state.interviews,
    conversations: state.conversations,
    notifications: state.notifications,
    adminUsers: state.adminUsers,
    reports: state.reports,
    notifPrefs: state.notifPrefs,
    profile: state.profile,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Storage quota or unavailable; ignore gracefully
  }
  // Mirror asynchronously into IndexedDB database (debounced for smooth typing)
  clearTimeout(dbSyncTimer);
  dbSyncTimer = setTimeout(() => {
    dbSyncSnapshot({
      jobs: snapshot.jobs,
      companies: snapshot.companies,
      applications: snapshot.applications,
      applicants: snapshot.recruiterApplicants,
      interviews: snapshot.interviews,
      conversations: snapshot.conversations,
      notifications: snapshot.notifications,
      adminUsers: snapshot.adminUsers,
      reports: snapshot.reports,
      profile: snapshot.profile,
    }).catch(() => {});
  }, 250);
}

// Unified REST-style API Layer exposed globally for inspection & future remote swap
const api = createJoboraApi({
  getState: () => state,
  persist,
});
if (typeof window !== 'undefined') {
  window.JOBORA_API = api;
}

function registerUserInAdminList({ name, email, role, location, verified = false }) {
  if (!Array.isArray(state.adminUsers)) state.adminUsers = [];
  const exists = state.adminUsers.some((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (!exists) {
    state.adminUsers.unshift({
      id: `usr-${Date.now()}`,
      name,
      initials: getInitials(name),
      email,
      role: role === 'recruiter' ? 'Employer' : 'Job Seeker',
      location: location || 'Remote',
      joined: new Date().toISOString().slice(0, 10),
      verified,
      status: 'Active',
    });
  }
}

async function openSystemStatusModal() {
  const healthRes = await api.health();
  const h = healthRes.data;
  const session = getActiveSession();
  const modules = [
    'Blue & White Theme', 'Animated Splash Screen', 'Welcome Screen', 'Secure Login Page',
    'Seeker & Employer Sign Up', 'Email & Mobile OTP', 'Job Seeker Dashboard', 'Keyword/Company/Loc Search',
    'IT/Banking/Mkt/Eng/Health', '5 Multi-Facet Filters', 'Detailed Job Info Page', 'Candidate Profile & Photo',
    'Resume Upload/Preview', 'Saved Jobs & Notes', 'Application Status Tracker', 'Employer Dashboard',
    'Full Job Posting Form', 'Candidate Profile Viewer', 'Interview Scheduler (.ics)', 'Real-Time Chat (Cross-Tab)',
    'Categorized Notifications', 'Company Profiles', 'Admin Governance Console', 'IndexedDB + Auth + API Layer',
  ];

  openModal(`
    <div class="modal-header">
      <div>
        <h2 id="modalTitle">System Status &amp; Architecture</h2>
        <p>Live connectivity for JOBORA’s database, authentication, API layer, and all 24 modules.</p>
      </div>
      <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
    </div>
    <div class="modal-body">
      <div class="sys-health-grid">
        <div class="sys-card">
          <span class="pill emerald">${icon('checkCircle', 12)} ${h.database.connected ? 'Connected' : 'Fallback'}</span>
          <strong>Database Layer</strong>
          <p>${esc(h.database.engine)} &bull; ${esc(h.database.name)} v${h.database.version}</p>
        </div>
        <div class="sys-card">
          <span class="pill ${session ? 'emerald' : 'amber'}">${icon('lock', 12)} ${session ? 'Token Active' : 'Guest Mode'}</span>
          <strong>Auth Session</strong>
          <p>${session ? `Signed in (${esc(session.role)})` : 'Sign in for JWT session token'}</p>
        </div>
        <div class="sys-card">
          <span class="pill blue">${icon('layers', 12)} ${api.meta.endpoints.length} Endpoints</span>
          <strong>API Service</strong>
          <p>Mode: ${esc(h.apiMode)} &bull; v${esc(api.meta.version)}</p>
        </div>
      </div>

      <div class="drawer-section" style="margin-top:18px;margin-bottom:16px;">
        <h3>Connected Record Counts</h3>
        <div class="sys-counts-grid">
          <div><strong>${h.counts.users}</strong><span>Users</span></div>
          <div><strong>${h.counts.employers}</strong><span>Employers</span></div>
          <div><strong>${h.counts.jobs}</strong><span>Jobs</span></div>
          <div><strong>${h.counts.applications}</strong><span>Apps</span></div>
          <div><strong>${h.counts.interviews}</strong><span>Interviews</span></div>
          <div><strong>${h.counts.conversations}</strong><span>Chats</span></div>
          <div><strong>${h.counts.notifications}</strong><span>Alerts</span></div>
          <div><strong>${h.counts.reports}</strong><span>Reports</span></div>
        </div>
      </div>

      <div class="drawer-section" style="margin-bottom:0;">
        <h3>All 24 Connected Modules</h3>
        <div class="sys-modules-grid">
          ${modules.map((m, i) => `<span class="sys-mod-pill">${icon('check', 12)} <em>${i + 1}.</em> ${esc(m)}</span>`).join('')}
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-danger-ghost" id="resetAllDemoDataBtn" style="margin-right:auto;">Reset Demo Data</button>
      <button type="button" class="btn btn-secondary" id="syncDbNowBtn">${icon('refresh', 14)} Sync DB Now</button>
      <button type="button" class="btn btn-primary" id="cancelModalBtn">Close</button>
    </div>
  `);

  document.getElementById('appModal')?.classList.add('modal-wide');
  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('syncDbNowBtn')?.addEventListener('click', async () => {
    const res = await api.syncDatabase();
    showToast(`Synced ${res.data.collections} collections to ${res.data.engine}!`);
  });
  document.getElementById('resetAllDemoDataBtn')?.addEventListener('click', async () => {
    await api.resetDatabase();
    clearSession();
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    window.location.reload();
  });
}

function getCompany(companyId) {
  return state.companies.find((c) => c.id === companyId) || state.companies[0];
}

function computeMatch(job) {
  const userSkills = (state.profile.skills || []).map((s) => s.toLowerCase());
  const jobSkills = (job.skills || []).map((s) => s.toLowerCase());
  if (jobSkills.length === 0) return 75;
  let matched = 0;
  jobSkills.forEach((skill) => {
    if (userSkills.some((u) => u === skill || u.includes(skill) || skill.includes(u))) {
      matched += 1;
    }
  });
  const base = 62 + Math.round((matched / jobSkills.length) * 36);
  return Math.min(98, base);
}

function isJobSaved(jobId) {
  return state.savedIds.includes(jobId);
}

function getApplication(jobId) {
  return state.applications.find((a) => a.jobId === jobId);
}

function getFilteredJobs() {
  const q = ui.search.trim().toLowerCase();
  const loc = ui.location.trim().toLowerCase();

  let list = state.jobs.filter((job) => {
    const company = getCompany(job.companyId);
    if (ui.companyFilter && job.companyId !== ui.companyFilter) return false;
    if (ui.category !== 'All' && job.category !== ui.category) return false;
    if (ui.workMode !== 'All' && job.workMode !== ui.workMode) return false;
    if (ui.experience !== 'All' && job.experience !== ui.experience) return false;
    if (ui.jobType !== 'All' && job.type !== ui.jobType) return false;
    if (ui.minSalary > 0 && job.salaryMax < ui.minSalary) return false;

    if (q) {
      const hay = [
        job.title,
        job.category,
        company.name,
        company.industry,
        job.summary,
        ...(job.skills || []),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    if (loc) {
      const locHay = `${job.location} ${job.workMode}`.toLowerCase();
      if (!locHay.includes(loc)) return false;
    }

    return true;
  });

  if (ui.sort === 'salary') {
    list = list.sort((a, b) => b.salaryMax - a.salaryMax);
  } else if (ui.sort === 'newest') {
    list = list.sort((a, b) => a.postedDaysAgo - b.postedDaysAgo);
  } else {
    list = list.sort((a, b) => {
      const scoreA = computeMatch(a) + (a.featured ? 4 : 0);
      const scoreB = computeMatch(b) + (b.featured ? 4 : 0);
      return scoreB - scoreA;
    });
  }

  return list;
}

// ============================================================================
// Toast Notifications
// ============================================================================

function showToast(message, type = 'success') {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-icon">${icon(type === 'error' ? 'x' : 'checkCircle', 17)}</span><span>${esc(message)}</span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3000);
}

function normalizeNotifCategory(type = 'job') {
  if (type === 'job' || type === 'posted' || type === 'match') return 'job';
  if (type === 'application' || type === 'applied') return 'application';
  if (type === 'interview') return 'interview';
  if (type === 'status' || type === 'info') return 'status';
  return 'job';
}

function getNotifMeta(category) {
  switch (category) {
    case 'application':
      return { label: 'Application', icon: 'send', cls: 'sky' };
    case 'interview':
      return { label: 'Interview', icon: 'calendar', cls: 'indigo' };
    case 'status':
      return { label: 'Status Update', icon: 'checkCircle', cls: 'emerald' };
    case 'job':
    default:
      return { label: 'New Job', icon: 'briefcase', cls: 'blue' };
  }
}

function addNotification(title, type = 'job', meta = {}) {
  const category = normalizeNotifCategory(type);
  const prefs = state.notifPrefs || { job: true, application: true, interview: true, status: true };
  if (prefs[category] === false) return;

  state.notifications.unshift({
    id: `n-${Date.now()}-${Math.floor(Math.random() * 100)}`,
    category,
    type: category,
    title,
    body: meta.body || '',
    time: 'Just now',
    unread: true,
    targetView: meta.targetView || (category === 'job' ? 'discover' : 'applications'),
    jobId: meta.jobId || null,
  });
  state.notifications = state.notifications.slice(0, 30);
  renderNotifications();
  persist();
}

// ============================================================================
// Shell Rendering (Header, Mobile Nav, Notifications)
// ============================================================================

function renderShell() {
  const brandLogo = document.getElementById('brandLogo');
  const footerLogo = document.getElementById('footerLogo');
  const notifIcon = document.getElementById('notifIcon');
  const topbarAvatar = document.getElementById('topbarAvatar');

  if (brandLogo) brandLogo.innerHTML = brandLogoSvg(34);
  if (footerLogo) footerLogo.innerHTML = brandLogoSvg(28);
  if (notifIcon) notifIcon.innerHTML = icon('bell', 18);
  if (topbarAvatar) {
    if (state.profile.photoUrl) {
      topbarAvatar.classList.add('has-photo');
      topbarAvatar.innerHTML = `<img src="${esc(state.profile.photoUrl)}" alt="${esc(state.profile.name)}" class="profile-photo-img" />`;
    } else {
      topbarAvatar.classList.remove('has-photo');
      topbarAvatar.textContent = getInitials(state.profile.name);
    }
  }

  document.getElementById('modeCandidateBtn')?.classList.toggle('active', state.mode === 'candidate');
  document.getElementById('modeRecruiterBtn')?.classList.toggle('active', state.mode === 'recruiter');
  document.getElementById('modeAdminBtn')?.classList.toggle('active', state.mode === 'admin');

  const totalUnreadMessages = (state.conversations || []).reduce(
    (sum, c) => sum + (state.mode === 'recruiter' ? c.unreadRecruiter || 0 : c.unreadCandidate || 0),
    0
  );
  const openReportsCount = (state.reports || []).filter((r) => r.status === 'Open').length;

  const candidateNav = [
    { id: 'discover', label: 'Dashboard', icon: 'compass' },
    { id: 'search', label: 'Search Jobs', icon: 'search' },
    { id: 'saved', label: 'Saved', icon: 'bookmark', count: state.savedIds.length },
    { id: 'applications', label: 'Applications', icon: 'briefcase', count: state.applications.length },
    { id: 'messages', label: 'Messages', icon: 'messageCircle', count: totalUnreadMessages },
    { id: 'companies', label: 'Companies', icon: 'building' },
  ];

  const recruiterNav = [
    { id: 'recruiter', label: 'Employer Hub', icon: 'layers', count: state.recruiterApplicants.length },
    { id: 'messages', label: 'Messages', icon: 'messageCircle', count: totalUnreadMessages },
    { id: 'search', label: 'Search Jobs', icon: 'search' },
    { id: 'companies', label: 'Companies', icon: 'building' },
  ];

  const adminNav = [
    { id: 'admin', label: 'Admin Console', icon: 'shield', count: openReportsCount },
    { id: 'companies', label: 'Employers', icon: 'building' },
    { id: 'search', label: 'All Jobs', icon: 'briefcase' },
    { id: 'notifications', label: 'Alerts', icon: 'bell' },
  ];

  const items = state.mode === 'admin' ? adminNav : state.mode === 'recruiter' ? recruiterNav : candidateNav;

  const desktopNav = document.getElementById('desktopNav');
  if (desktopNav) {
    desktopNav.innerHTML = items
      .map(
        (item) => `
          <button type="button" class="nav-item ${state.view === item.id ? 'active' : ''}" data-nav="${item.id}">
            ${icon(item.icon, 16)}
            <span>${esc(item.label)}</span>
            ${item.count ? `<span class="nav-badge">${item.count}</span>` : ''}
          </button>
        `
      )
      .join('');
  }

  const mobileNav = document.getElementById('mobileNav');
  if (mobileNav) {
    const mItems = state.mode === 'admin'
      ? adminNav
      : state.mode === 'recruiter'
        ? recruiterNav
        : [
          { id: 'discover', label: 'Home', icon: 'compass' },
          { id: 'search', label: 'Search', icon: 'search' },
          { id: 'saved', label: 'Saved', icon: 'bookmark' },
          { id: 'applications', label: 'Apps', icon: 'briefcase' },
          { id: 'profile', label: 'Profile', icon: 'user' },
        ];
    mobileNav.innerHTML = mItems
      .map(
        (item) => `
          <button type="button" class="mobile-nav-btn ${state.view === item.id ? 'active' : ''}" data-nav="${item.id}">
            ${icon(item.icon, 19)}
            <span>${esc(item.label)}</span>
          </button>
        `
      )
      .join('');
  }

  renderNotifications();
}

function renderNotifications() {
  const unreadCount = state.notifications.filter((n) => n.unread).length;
  const dot = document.getElementById('notifDot');
  if (dot) {
    dot.classList.toggle('hidden', unreadCount === 0);
    dot.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
    dot.classList.toggle('notif-count-pill', unreadCount > 0);
  }

  const list = document.getElementById('notifList');
  if (!list) return;
  if (state.notifications.length === 0) {
    list.innerHTML = '<div style="padding:24px;text-align:center;color:#64748B;font-size:13.5px;">You’re all caught up!</div>';
    return;
  }
  list.innerHTML = state.notifications
    .slice(0, 6)
    .map((n) => {
      const cat = normalizeNotifCategory(n.category || n.type);
      const m = getNotifMeta(cat);
      return `
        <button type="button" class="notif-item notif-row-btn ${n.unread ? 'unread' : ''}" data-open-notif="${esc(n.id)}">
          <span class="notif-cat-icon ${m.cls}">${icon(m.icon, 15)}</span>
          <span class="notif-copy">
            <span class="notif-title-line">${esc(n.title)}</span>
            ${n.body ? `<span class="notif-body-line">${esc(n.body)}</span>` : ''}
            <span class="notif-time">${esc(m.label)} &bull; ${esc(n.time)}</span>
          </span>
          ${n.unread ? `<span class="notif-unread-dot" aria-label="Unread"></span>` : ''}
        </button>
      `;
    })
    .join('');
}

function renderNotificationsView() {
  const all = state.notifications || [];
  const prefs = state.notifPrefs || { job: true, application: true, interview: true, status: true };
  const unreadCount = all.filter((n) => n.unread).length;
  const countCat = (c) => all.filter((n) => normalizeNotifCategory(n.category || n.type) === c).length;

  const tabs = [
    { id: 'all', label: 'All', count: all.length },
    { id: 'unread', label: 'Unread', count: unreadCount },
    { id: 'job', label: 'New Jobs', count: countCat('job') },
    { id: 'application', label: 'Applications', count: countCat('application') },
    { id: 'interview', label: 'Interviews', count: countCat('interview') },
    { id: 'status', label: 'Status Updates', count: countCat('status') },
  ];

  const filtered = all.filter((n) => {
    const cat = normalizeNotifCategory(n.category || n.type);
    if (ui.notifFilter === 'unread') return n.unread;
    if (ui.notifFilter !== 'all') return cat === ui.notifFilter;
    return true;
  });

  const prefItems = [
    { key: 'job', label: 'New Job Alerts', desc: 'Get notified when matching jobs are posted.' },
    { key: 'application', label: 'Applications', desc: 'Confirmations when you apply or receive applicants.' },
    { key: 'interview', label: 'Interview Reminders', desc: 'Alerts when interviews are scheduled or updated.' },
    { key: 'status', label: 'Status Updates', desc: 'Instant updates for Shortlisted, Selected, or Rejected.' },
  ];

  return `
    <div class="page-header">
      <div class="container page-header-inner">
        <div>
          <div class="page-eyebrow">${icon('bell', 12)} Activity Center</div>
          <h1>Notifications</h1>
          <p>Stay on top of new jobs, applications, upcoming interviews, and hiring status updates.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${all.some((n) => !n.unread) ? `<button type="button" class="btn btn-sm btn-outline" id="clearReadNotifsBtn">Clear Read</button>` : ''}
          ${unreadCount > 0 ? `<button type="button" class="btn btn-sm btn-primary" id="pageMarkAllReadBtn">${icon('checkDouble', 14)} Mark All Read</button>` : ''}
        </div>
      </div>
    </div>

    <section class="container notif-page-layout">
      <div>
        <div class="tabs-bar">
          ${tabs
            .map(
              (t) => `
                <button type="button" class="tab-btn ${ui.notifFilter === t.id ? 'active' : ''}" data-notif-filter="${esc(t.id)}">
                  <span>${esc(t.label)}</span>
                  <span class="tab-count">${t.count}</span>
                </button>
              `
            )
            .join('')}
        </div>

        <div class="notif-feed-card">
          ${
            filtered.length > 0
              ? filtered
                  .map((n) => {
                    const cat = normalizeNotifCategory(n.category || n.type);
                    const m = getNotifMeta(cat);
                    return `
                      <article class="notif-feed-item ${n.unread ? 'unread' : ''}">
                        <button type="button" class="notif-feed-main" data-open-notif="${esc(n.id)}">
                          <span class="notif-cat-icon lg ${m.cls}">${icon(m.icon, 18)}</span>
                          <div class="notif-copy">
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                              <strong class="notif-feed-title">${esc(n.title)}</strong>
                              <span class="pill ${m.cls}" style="font-size:10.5px;padding:2px 8px;">${esc(m.label)}</span>
                            </div>
                            ${n.body ? `<p class="notif-feed-body">${esc(n.body)}</p>` : ''}
                            <span class="notif-time">${esc(n.time)}</span>
                          </div>
                        </button>
                        <div class="notif-feed-actions">
                          <button type="button" class="btn btn-sm btn-outline" data-toggle-notif-read="${esc(n.id)}" title="${n.unread ? 'Mark read' : 'Mark unread'}">
                            ${n.unread ? 'Mark read' : 'Unread'}
                          </button>
                          <button type="button" class="btn btn-sm btn-danger-ghost" data-delete-notif="${esc(n.id)}" aria-label="Delete notification">
                            ${icon('trash', 14)}
                          </button>
                        </div>
                      </article>
                    `;
                  })
                  .join('')
              : `
                <div class="empty-state" style="border:none;">
                  <div class="empty-icon">${icon('bell', 26)}</div>
                  <h3>No notifications here</h3>
                  <p>You’re all caught up on ${esc(ui.notifFilter === 'all' ? 'everything' : ui.notifFilter)} alerts.</p>
                </div>
              `
          }
        </div>
      </div>

      <aside class="notif-prefs-card">
        <h3>Alert Preferences</h3>
        <p class="cand-sub" style="margin-bottom:16px;">Choose which updates trigger live notifications.</p>
        <div class="notif-prefs-list">
          ${prefItems
            .map(
              (item) => `
                <div class="notif-pref-row">
                  <div>
                    <strong>${esc(item.label)}</strong>
                    <span>${esc(item.desc)}</span>
                  </div>
                  <label class="switch" aria-label="Toggle ${esc(item.label)}">
                    <input type="checkbox" data-notif-pref="${esc(item.key)}" ${prefs[item.key] !== false ? 'checked' : ''} />
                    <span class="switch-slider"></span>
                  </label>
                </div>
              `
            )
            .join('')}
        </div>
      </aside>
    </section>
  `;
}

// ============================================================================
// Job Card Template
// ============================================================================

function renderJobCard(job) {
  const company = getCompany(job.companyId);
  const saved = isJobSaved(job.id);
  const application = getApplication(job.id);
  const match = computeMatch(job);
  const userSkills = (state.profile.skills || []).map((s) => s.toLowerCase());

  return `
    <article class="job-card ${job.featured ? 'featured' : ''}" data-open-job="${esc(job.id)}" role="button" tabindex="0" aria-label="View ${esc(job.title)} at ${esc(company.name)}">
      <div class="job-card-top">
        <div class="job-identity">
          <div class="company-logo" style="background:${company.gradient}">${esc(company.initials)}</div>
          <div class="job-heading">
            <div class="job-title-row">
              <h3 class="job-title">${esc(job.title)}</h3>
              ${job.featured ? `<span class="pill blue">${icon('sparkles', 12)} Featured</span>` : ''}
              ${job.urgent ? `<span class="pill rose">Urgent</span>` : ''}
            </div>
            <div class="job-company-line">
              <span>${esc(company.name)}</span>
              ${company.verified ? `<span class="verified-dot" title="Verified Employer">${icon('shield', 14)}</span>` : ''}
              <span>&bull;</span>
              <span>${esc(job.location)}</span>
            </div>
          </div>
        </div>
        <div class="job-top-actions">
          <span class="match-badge ${match >= 85 ? 'high' : ''}" title="Match based on your profile skills">
            ${icon('sparkles', 12)} ${match}% match
          </span>
          <button type="button" class="save-btn ${saved ? 'saved' : ''}" data-toggle-save="${esc(job.id)}" aria-label="${saved ? 'Remove from saved' : 'Save job'}" title="${saved ? 'Saved' : 'Save job'}">
            ${icon(saved ? 'bookmarkFilled' : 'bookmark', 17)}
          </button>
        </div>
      </div>

      <p class="job-summary">${esc(job.summary)}</p>

      <div class="job-meta-tags">
        <span class="pill salary">${icon('dollar', 12)} ${esc(job.salaryLabel)}</span>
        <span class="pill">${icon('globe', 12)} ${esc(job.workMode)}</span>
        <span class="pill">${icon('briefcase', 12)} ${esc(job.type)}</span>
        <span class="pill">${icon('award', 12)} ${esc(job.experience)}</span>
      </div>

      <div class="job-card-footer">
        <div class="job-skills">
          ${(job.skills || [])
            .slice(0, 4)
            .map((s) => {
              const isMatched = userSkills.some((u) => u === s.toLowerCase() || s.toLowerCase().includes(u) || u.includes(s.toLowerCase()));
              return `<span class="skill-chip ${isMatched ? 'matched' : ''}">${esc(s)}</span>`;
            })
            .join('')}
        </div>
        <div class="job-card-cta">
          <span class="posted-time">${esc(formatDaysAgo(job.postedDaysAgo))}</span>
          ${
            application
              ? `<span class="btn btn-sm btn-applied">${icon('check', 14)} ${esc(application.status)}</span>`
              : `<button type="button" class="btn btn-sm btn-primary" data-quick-apply="${esc(job.id)}">Apply Now</button>`
          }
        </div>
      </div>
    </article>
  `;
}

// ============================================================================
// Views
// ============================================================================

function getGreeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

function getProfileCompleteness() {
  const p = state.profile;
  const checks = [
    Boolean(p.name?.trim()),
    Boolean(p.headline?.trim()),
    Boolean(p.location?.trim()),
    Boolean(p.bio?.trim() && p.bio.trim().length >= 20),
    (p.skills || []).length >= 3,
    (p.workHistory || []).length >= 1,
    (p.education || []).length >= 1,
    (p.achievements || []).length >= 1,
    Boolean(p.resumeName?.trim()),
    Boolean(p.photoUrl),
    Boolean(state.authUser?.verified),
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

function renderRecommendedCard(job) {
  const company = getCompany(job.companyId);
  const saved = isJobSaved(job.id);
  const application = getApplication(job.id);
  const match = computeMatch(job);
  const userSkills = (state.profile.skills || []).map((s) => s.toLowerCase());
  const matchedSkills = (job.skills || []).filter((s) =>
    userSkills.some((u) => u === s.toLowerCase() || s.toLowerCase().includes(u) || u.includes(s.toLowerCase()))
  );

  return `
    <article class="rec-job-card" data-open-job="${esc(job.id)}" role="button" tabindex="0" aria-label="Recommended: ${esc(job.title)} at ${esc(company.name)}">
      <div class="rec-card-accent" aria-hidden="true"></div>
      <div class="rec-card-head">
        <div class="company-logo" style="background:${company.gradient}">${esc(company.initials)}</div>
        <div class="rec-card-badges">
          <span class="match-badge ${match >= 85 ? 'high' : ''}">${icon('sparkles', 11)} ${match}% fit</span>
          <button type="button" class="save-btn rec-save ${saved ? 'saved' : ''}" data-toggle-save="${esc(job.id)}" aria-label="${saved ? 'Remove from saved' : 'Save job'}">
            ${icon(saved ? 'bookmarkFilled' : 'bookmark', 15)}
          </button>
        </div>
      </div>

      <h3 class="rec-job-title">${esc(job.title)}</h3>
      <div class="rec-job-company">
        <span>${esc(company.name)}</span>
        ${company.verified ? `<span class="verified-dot">${icon('shield', 13)}</span>` : ''}
        <span>&bull;</span>
        <span>${esc(job.workMode)}</span>
      </div>

      <div class="rec-job-meta">
        <span class="pill salary">${icon('dollar', 11)} ${esc(job.salaryLabel)}</span>
        <span class="pill">${esc(job.experience)}</span>
      </div>

      <div class="rec-why">
        ${icon('checkCircle', 13)}
        <span>${matchedSkills.length > 0 ? `Matches ${esc(matchedSkills.slice(0, 2).join(', '))}` : `Top ${esc(job.category)} pick for you`}</span>
      </div>

      <div class="rec-card-foot">
        <span class="posted-time">${esc(formatDaysAgo(job.postedDaysAgo))}</span>
        ${
          application
            ? `<span class="btn btn-sm btn-applied">${icon('check', 13)} ${esc(application.status)}</span>`
            : `<button type="button" class="btn btn-sm btn-primary" data-quick-apply="${esc(job.id)}">Apply Now</button>`
        }
      </div>
    </article>
  `;
}

function renderDiscoverView() {
  const jobs = getFilteredJobs();
  const activeCompany = ui.companyFilter ? getCompany(ui.companyFilter) : null;
  const firstName = (state.profile.name || 'Candidate').trim().split(/\s+/)[0];
  const completeness = getProfileCompleteness();
  const strongMatchesCount = state.jobs.filter((j) => computeMatch(j) >= 80).length;
  const interviewApps = state.applications.filter((a) => a.status === 'Shortlisted');
  const nextInterview = interviewApps.find((a) => a.interviewSlot) || null;
  const nextInterviewJob = nextInterview ? state.jobs.find((j) => j.id === nextInterview.jobId) : null;
  const nextInterviewCo = nextInterviewJob ? getCompany(nextInterviewJob.companyId) : null;

  const isFiltered =
    Boolean(ui.search.trim()) ||
    Boolean(ui.location.trim()) ||
    ui.category !== 'All' ||
    ui.workMode !== 'All' ||
    ui.experience !== 'All' ||
    ui.jobType !== 'All' ||
    ui.minSalary > 0 ||
    Boolean(ui.companyFilter);

  const recommendedJobs = [...state.jobs]
    .sort((a, b) => (computeMatch(b) + (b.featured ? 4 : 0)) - (computeMatch(a) + (a.featured ? 4 : 0)))
    .slice(0, 3);

  const uniqueLocations = Array.from(new Set(['Remote', ...state.jobs.map((j) => j.location)])).sort();
  const countByWorkMode = (mode) =>
    state.jobs.filter((j) => mode === 'All' || j.workMode === mode).length;
  const countByExp = (exp) =>
    state.jobs.filter((j) => exp === 'All' || j.experience === exp).length;
  const countByType = (t) =>
    state.jobs.filter((j) => t === 'All' || j.type === t).length;

  const dashActiveChips = [];
  if (ui.location.trim()) dashActiveChips.push({ key: 'location', label: `Location: ${ui.location.trim()}` });
  if (ui.category !== 'All') dashActiveChips.push({ key: 'category', label: `Category: ${ui.category}` });
  if (ui.workMode !== 'All') dashActiveChips.push({ key: 'workMode', label: ui.workMode });
  if (ui.experience !== 'All') dashActiveChips.push({ key: 'experience', label: ui.experience });
  if (ui.jobType !== 'All') dashActiveChips.push({ key: 'jobType', label: ui.jobType });
  if (ui.minSalary > 0) dashActiveChips.push({ key: 'minSalary', label: `Salary: $${ui.minSalary}k+` });

  return `
    <section class="dash-hero">
      <div class="hero-bg-grid" aria-hidden="true"></div>
      <div class="container dash-hero-inner">
        <div class="dash-greeting-row">
          <div>
            <div class="dash-status-line">
              <span class="hero-pill dash-pill">
                <span class="hero-pill-dot"></span>
                <span>Job Seeker Dashboard</span>
              </span>
              ${state.authUser?.verified ? `<span class="pill emerald">${icon('shield', 12)} Verified Account</span>` : ''}
            </div>
            <h1 class="dash-title">${getGreeting()}, <span class="accent">${esc(firstName)}</span></h1>
            <p class="dash-subtitle">Here are your personalized job matches, live application stats, and fresh roles tailored to your skills.</p>
          </div>
          <div class="dash-hero-actions">
            <button type="button" class="btn btn-outline btn-sm" data-nav="profile">
              ${icon('user', 15)} Edit Profile
            </button>
            <button type="button" class="btn btn-primary btn-sm" data-nav="applications">
              ${icon('briefcase', 15)} Track Applications
            </button>
          </div>
        </div>

        <form class="search-shell dash-search-shell" id="heroSearchForm" role="search">
          <div class="search-field">
            ${icon('search', 19)}
            <input type="text" id="searchInput" placeholder="Search role, skill, or company (press /)" value="${esc(ui.search)}" autocomplete="off" />
          </div>
          <div class="search-field location">
            ${icon('mapPin', 18)}
            <input type="text" id="locationInput" placeholder="City or Remote" value="${esc(ui.location)}" autocomplete="off" />
          </div>
          <button type="submit" class="btn btn-primary search-submit">Search Jobs</button>
        </form>

        <div class="hero-chips dash-chips">
          <span class="hero-chips-label">Trending searches:</span>
          ${['React', 'Remote', 'Product Designer', 'AI', 'Internship']
            .map((term) => `<button type="button" class="quick-chip" data-quick-term="${esc(term)}">${esc(term)}</button>`)
            .join('')}
        </div>
      </div>
    </section>

    <section class="container dash-body">
      <!-- Live Dashboard KPI Row -->
      <div class="dash-kpi-grid" aria-label="Your job search summary">
        <button type="button" class="dash-kpi-card" id="kpiMatchesBtn">
          <span class="dash-kpi-icon blue">${icon('sparkles', 19)}</span>
          <div class="dash-kpi-copy">
            <strong>${strongMatchesCount}</strong>
            <span>Strong Matches</span>
          </div>
        </button>

        <button type="button" class="dash-kpi-card" data-nav="applications">
          <span class="dash-kpi-icon sky">${icon('send', 18)}</span>
          <div class="dash-kpi-copy">
            <strong>${state.applications.length}</strong>
            <span>Applications Sent</span>
          </div>
        </button>

        <button type="button" class="dash-kpi-card" id="kpiInterviewsBtn">
          <span class="dash-kpi-icon indigo">${icon('calendar', 18)}</span>
          <div class="dash-kpi-copy">
            <strong>${interviewApps.length}</strong>
            <span>Interviews Active</span>
          </div>
        </button>

        <button type="button" class="dash-kpi-card" data-nav="saved">
          <span class="dash-kpi-icon emerald">${icon('bookmark', 18)}</span>
          <div class="dash-kpi-copy">
            <strong>${state.savedIds.length}</strong>
            <span>Saved Roles</span>
          </div>
        </button>
      </div>

      <!-- Recommended For You Section -->
      ${
        !isFiltered
          ? `
            <div class="recommended-section" id="recommendedSection">
              <div class="section-head-row">
                <div>
                  <div class="page-eyebrow">${icon('sparkles', 12)} Curated For You</div>
                  <h2>Recommended Jobs</h2>
                  <p>Top picks ranked by your skills (${esc((state.profile.skills || []).slice(0, 3).join(', ') || 'Add skills to personalize')})</p>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" id="seeAllMatchesBtn">
                  See all matches ${icon('chevronRight', 14)}
                </button>
              </div>
              <div class="recommended-grid">
                ${recommendedJobs.map(renderRecommendedCard).join('')}
              </div>
            </div>
          `
          : ''
      }

      <!-- Explore by Category Visual Cards -->
      <div class="cat-cards-section">
        <div class="section-head-row" style="margin-bottom:14px;">
          <div>
            <div class="page-eyebrow">${icon('layers', 12)} Browse Industries</div>
            <h2>Explore by Category</h2>
          </div>
          ${ui.category !== 'All' ? `<button type="button" class="link-btn" data-category="All">Show all categories</button>` : ''}
        </div>
        <div class="cat-cards-grid">
          ${[
            { id: 'IT', icon: 'cpu', desc: 'Cloud, Security & Systems' },
            { id: 'Banking', icon: 'landmark', desc: 'Corporate, FinTech & Ops' },
            { id: 'Marketing', icon: 'megaphone', desc: 'Growth, SEO & Brand' },
            { id: 'Engineering', icon: 'code', desc: 'Frontend, Backend & Full-Stack' },
            { id: 'Healthcare', icon: 'heartPulse', desc: 'Clinical, Informatics & Care' },
          ]
            .map((c) => {
              const count = state.jobs.filter((j) => j.category === c.id).length;
              return `
                <button type="button" class="cat-feature-card ${ui.category === c.id ? 'active' : ''}" data-category="${esc(c.id)}">
                  <span class="cat-feature-icon">${icon(c.icon, 20)}</span>
                  <strong>${esc(c.id)}</strong>
                  <span class="cat-feature-desc">${esc(c.desc)}</span>
                  <span class="cat-feature-count">${count} ${count === 1 ? 'role' : 'roles'}</span>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>

      <!-- Category Strip -->
      <div class="category-strip" role="tablist" aria-label="Job categories">
        ${CATEGORIES.map(
          (cat) => `
            <button type="button" class="cat-pill ${ui.category === cat ? 'active' : ''}" data-category="${esc(cat)}">
              ${esc(cat === 'All' ? 'All Roles' : cat)}
            </button>
          `
        ).join('')}
      </div>

      <div class="discover-grid">
        <div class="sidebar-stack">
          <!-- Profile Strength Widget -->
          <div class="widget-card profile-strength-card">
            <div class="widget-head">
              <strong>Profile Strength</strong>
              <span class="strength-pct">${completeness}%</span>
            </div>
            <div class="strength-bar">
              <div class="strength-fill" style="width:${completeness}%"></div>
            </div>
            <p class="widget-desc">${completeness >= 85 ? 'Your profile stands out to top hiring teams.' : 'Add skills, resume & verify OTP to boost match quality.'}</p>
            <button type="button" class="btn btn-sm btn-secondary" style="width:100%;" data-nav="profile">
              ${completeness >= 100 ? 'View Profile' : 'Complete Profile'}
            </button>
          </div>

          <!-- Upcoming Interview Widget -->
          ${
            nextInterview && nextInterviewJob && nextInterviewCo
              ? `
                <div class="widget-card interview-widget-card">
                  <div class="interview-widget-tag">${icon('calendar', 13)} Next Interview</div>
                  <strong>${esc(nextInterviewJob.title)}</strong>
                  <span class="widget-sub">${esc(nextInterviewCo.name)}</span>
                  <div class="interview-widget-slot">${esc(nextInterview.interviewSlot)}</div>
                  <button type="button" class="btn btn-sm btn-outline" style="width:100%;" data-nav="applications">View Details</button>
                </div>
              `
              : ''
          }

          <!-- Bookmarked Favourites Quick Widget -->
          ${
            state.savedIds.length > 0
              ? `
                <div class="widget-card saved-widget-card">
                  <div class="widget-head">
                    <strong>${icon('bookmarkFilled', 14)} Saved Favourites</strong>
                    <span class="filter-active-badge">${state.savedIds.length}</span>
                  </div>
                  <div class="saved-mini-list">
                    ${state.jobs
                      .filter((j) => state.savedIds.includes(j.id))
                      .slice(0, 2)
                      .map((j) => {
                        const co = getCompany(j.companyId);
                        return `
                          <button type="button" class="saved-mini-item" data-open-job="${esc(j.id)}">
                            <span class="saved-mini-logo" style="background:${co.gradient}">${esc(co.initials)}</span>
                            <span class="saved-mini-copy">
                              <strong>${esc(j.title)}</strong>
                              <span>${esc(co.name)} &bull; ${esc(j.salaryLabel)}</span>
                            </span>
                          </button>
                        `;
                      })
                      .join('')}
                  </div>
                  <button type="button" class="btn btn-sm btn-secondary" style="width:100%;margin-top:10px;" data-nav="saved">
                    View All Saved (${state.savedIds.length})
                  </button>
                </div>
              `
              : ''
          }

          <!-- Filters Card (Salary, Location, Experience, Job Type, Work Mode) -->
          <aside class="filters-card ${ui.mobileFiltersOpen ? 'open' : ''}" id="filtersSidebar" aria-label="Filter jobs">
            <div class="filters-header">
              <h2>${icon('sliders', 16)} Filters ${dashActiveChips.length > 0 ? `<span class="filter-active-badge">${dashActiveChips.length}</span>` : ''}</h2>
              <button type="button" class="link-btn" id="resetFiltersBtn">Reset all</button>
            </div>

            <div class="filter-group">
              <div class="filter-label">Location</div>
              <select id="sidebarLocationSel" class="select-input" style="width:100%;" aria-label="Filter by location">
                <option value="">All locations</option>
                ${uniqueLocations.map((loc) => `<option value="${esc(loc)}" ${ui.location.toLowerCase() === loc.toLowerCase() ? 'selected' : ''}>${esc(loc)}</option>`).join('')}
              </select>
            </div>

            <div class="filter-group">
              <div class="filter-label">Work Mode</div>
              <div class="filter-options">
                ${WORK_MODES.map(
                  (m) => `
                    <button type="button" class="filter-option-btn ${ui.workMode === m ? 'active' : ''}" data-work-mode="${esc(m)}">
                      <span>${esc(m === 'All' ? 'Any mode' : m)}</span>
                      <span class="filter-count">${countByWorkMode(m)}</span>
                    </button>
                  `
                ).join('')}
              </div>
            </div>

            <div class="filter-group">
              <div class="filter-label">Job Type</div>
              <div class="filter-options">
                ${JOB_TYPES.map(
                  (t) => `
                    <button type="button" class="filter-option-btn ${ui.jobType === t ? 'active' : ''}" data-job-type="${esc(t)}">
                      <span>${esc(t === 'All' ? 'Any type' : t)}</span>
                      <span class="filter-count">${countByType(t)}</span>
                    </button>
                  `
                ).join('')}
              </div>
            </div>

            <div class="filter-group">
              <div class="filter-label">Experience Level</div>
              <div class="filter-options">
                ${EXPERIENCE_LEVELS.map(
                  (e) => `
                    <button type="button" class="filter-option-btn ${ui.experience === e ? 'active' : ''}" data-experience="${esc(e)}">
                      <span>${esc(e === 'All' ? 'All levels' : e)}</span>
                      <span class="filter-count">${countByExp(e)}</span>
                    </button>
                  `
                ).join('')}
              </div>
            </div>

            <div class="filter-group">
              <div class="filter-label">
                <span>Salary Range</span>
                <span class="filter-value-pill" id="salaryValueLabel">${ui.minSalary > 0 ? `$${ui.minSalary}k+` : 'Any'}</span>
              </div>
              <div class="salary-presets">
                ${SALARY_BANDS.map(
                  (b) => `
                    <button type="button" class="salary-preset-btn ${ui.minSalary === b.value ? 'active' : ''}" data-salary-preset="${b.value}">
                      ${esc(b.label)}
                    </button>
                  `
                ).join('')}
              </div>
              <input type="range" class="range-input" id="salaryRange" min="0" max="180" step="10" value="${ui.minSalary}" aria-label="Minimum salary range" />
              <div class="range-scale"><span>Any</span><span>$90k</span><span>$180k</span></div>
            </div>
          </aside>
        </div>

        <div id="allOpportunitiesAnchor">
          ${
            dashActiveChips.length > 0
              ? `
                <div class="active-chips-row">
                  ${dashActiveChips
                    .map(
                      (chip) => `
                        <button type="button" class="active-chip" data-clear-dash="${esc(chip.key)}" aria-label="Remove filter ${esc(chip.label)}">
                          <span>${esc(chip.label)}</span>
                          ${icon('x', 13)}
                        </button>
                      `
                    )
                    .join('')}
                  <button type="button" class="link-btn" id="dashInlineResetBtn">Clear all</button>
                </div>
              `
              : ''
          }
          ${
            activeCompany
              ? `
                <div class="active-filter-banner">
                  <span>Showing open roles at <strong>${esc(activeCompany.name)}</strong></span>
                  <button type="button" class="link-btn" id="clearCompanyFilterBtn">Show all companies</button>
                </div>
              `
              : ''
          }

          <div class="results-toolbar">
            <div class="results-meta">
              <h2>${isFiltered ? `${jobs.length} ${jobs.length === 1 ? 'opportunity' : 'opportunities'} found` : `Explore All Roles (${jobs.length})`}</h2>
              <p>Ranked by ${ui.sort === 'salary' ? 'highest compensation' : ui.sort === 'newest' ? 'most recently posted' : 'relevance & profile skill match'}</p>
            </div>

            <div class="sort-control">
              <button type="button" class="btn btn-outline btn-sm mobile-filter-toggle" id="mobileFilterToggle">
                ${icon('sliders', 15)} Filters
              </button>
              <label for="sortSelect">Sort:</label>
              <select id="sortSelect" class="select-input">
                <option value="relevant" ${ui.sort === 'relevant' ? 'selected' : ''}>Most Relevant</option>
                <option value="salary" ${ui.sort === 'salary' ? 'selected' : ''}>Highest Salary</option>
                <option value="newest" ${ui.sort === 'newest' ? 'selected' : ''}>Newest First</option>
              </select>
            </div>
          </div>

          <div class="jobs-list">
            ${
              jobs.length > 0
                ? jobs.map(renderJobCard).join('')
                : `
                  <div class="empty-state">
                    <div class="empty-icon">${icon('search', 26)}</div>
                    <h3>No matching roles yet</h3>
                    <p>Try broadening your keyword search, switching work mode, or clearing your active filters.</p>
                    <button type="button" class="btn btn-primary" id="emptyResetBtn">Reset All Filters</button>
                  </div>
                `
            }
          </div>
        </div>
      </div>
    </section>
  `;
}

function openSavedNoteModal(jobId) {
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job) return;
  const company = getCompany(job.companyId);
  const existing = (state.savedNotes || {})[jobId] || '';

  openModal(`
    <form id="savedNoteForm">
      <div class="modal-header">
        <div>
          <h2 id="modalTitle">Bookmark Note</h2>
          <p>${esc(job.title)} at ${esc(company.name)}</p>
        </div>
        <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
      </div>
      <div class="modal-body">
        <div class="form-field">
          <label for="savedNoteText">Personal Reminder / Prep Note</label>
          <textarea id="savedNoteText" class="textarea-input" placeholder="e.g. Tailor resume for React performance, referral contact, application deadline...">${esc(existing)}</textarea>
        </div>
      </div>
      <div class="modal-footer">
        ${existing ? `<button type="button" class="btn btn-danger-ghost" id="deleteNoteBtn" style="margin-right:auto;">Delete Note</button>` : ''}
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Note</button>
      </div>
    </form>
  `);

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('deleteNoteBtn')?.addEventListener('click', () => {
    if (state.savedNotes) delete state.savedNotes[jobId];
    persist();
    closeModal();
    renderMain();
    showToast('Bookmark note removed');
  });
  document.getElementById('savedNoteForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = document.getElementById('savedNoteText').value.trim();
    if (!state.savedNotes) state.savedNotes = {};
    if (val) {
      state.savedNotes[jobId] = val;
      showToast('Bookmark note saved!');
    } else {
      delete state.savedNotes[jobId];
      showToast('Bookmark note cleared');
    }
    persist();
    closeModal();
    renderMain();
  });
}

function openClearSavedModal() {
  openModal(`
    <div class="modal-header">
      <div>
        <h2 id="modalTitle">Clear all saved jobs?</h2>
        <p>This will remove all ${state.savedIds.length} bookmarked roles from your shortlist.</p>
      </div>
      <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
    </div>
    <div class="modal-body">
      <p style="font-size:14px;color:#475569;margin:0;">You can always re-bookmark any opportunity later from the Dashboard or Search Jobs page. Submitted applications will not be affected.</p>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-outline" id="cancelModalBtn">Keep Saved Jobs</button>
      <button type="button" class="btn btn-primary" id="confirmClearSavedBtn" style="background:linear-gradient(135deg,#E11D48,#F43F5E);box-shadow:none;">Clear All</button>
    </div>
  `);
  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('confirmClearSavedBtn')?.addEventListener('click', () => {
    state.savedIds = [];
    state.savedNotes = {};
    persist();
    closeModal();
    renderMain();
    showToast('Cleared all saved jobs');
  });
}

function renderSavedView() {
  const allSaved = state.jobs.filter((j) => state.savedIds.includes(j.id));
  const avgMatch = allSaved.length
    ? Math.round(allSaved.reduce((acc, j) => acc + computeMatch(j), 0) / allSaved.length)
    : 0;
  const maxSalary = allSaved.length
    ? Math.max(...allSaved.map((j) => j.salaryMax))
    : 0;
  const remoteCount = allSaved.filter((j) => j.workMode === 'Remote').length;
  const savedCategories = ['All', ...Array.from(new Set(allSaved.map((j) => j.category)))];

  const q = ui.savedSearch.trim().toLowerCase();
  let filtered = allSaved.filter((j) => {
    if (ui.savedCategory !== 'All' && j.category !== ui.savedCategory) return false;
    if (q) {
      const co = getCompany(j.companyId);
      const note = (state.savedNotes || {})[j.id] || '';
      const hay = `${j.title} ${co.name} ${j.location} ${j.category} ${note} ${(j.skills || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (ui.savedSort === 'salary') {
    filtered = filtered.sort((a, b) => b.salaryMax - a.salaryMax);
  } else if (ui.savedSort === 'newest') {
    filtered = filtered.sort((a, b) => a.postedDaysAgo - b.postedDaysAgo);
  } else {
    filtered = filtered.sort((a, b) => computeMatch(b) - computeMatch(a));
  }

  return `
    <div class="page-header">
      <div class="container page-header-inner">
        <div>
          <div class="page-eyebrow">${icon('bookmarkFilled', 12)} Your Favourites</div>
          <h1>Saved Jobs</h1>
          <p>Compare your bookmarked opportunities, jot down prep notes, and apply when you’re ready.</p>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          ${allSaved.length > 0 ? `<button type="button" class="btn btn-outline btn-sm" id="clearAllSavedBtn">${icon('trash', 14)} Clear All</button>` : ''}
          <button type="button" class="btn btn-primary btn-sm" data-nav="search">
            ${icon('search', 15)} Find More Roles
          </button>
        </div>
      </div>
    </div>

    <section class="container">
      ${
        allSaved.length > 0
          ? `
            <!-- Saved Jobs Summary KPIs -->
            <div class="dash-kpi-grid" style="margin-bottom:22px;">
              <div class="dash-kpi-card" style="cursor:default;">
                <span class="dash-kpi-icon blue">${icon('bookmarkFilled', 18)}</span>
                <div class="dash-kpi-copy">
                  <strong>${allSaved.length}</strong>
                  <span>Bookmarked Roles</span>
                </div>
              </div>
              <div class="dash-kpi-card" style="cursor:default;">
                <span class="dash-kpi-icon emerald">${icon('sparkles', 18)}</span>
                <div class="dash-kpi-copy">
                  <strong>${avgMatch}%</strong>
                  <span>Avg. Skill Match</span>
                </div>
              </div>
              <div class="dash-kpi-card" style="cursor:default;">
                <span class="dash-kpi-icon sky">${icon('dollar', 18)}</span>
                <div class="dash-kpi-copy">
                  <strong>$${maxSalary}k</strong>
                  <span>Top Salary Cap</span>
                </div>
              </div>
              <div class="dash-kpi-card" style="cursor:default;">
                <span class="dash-kpi-icon indigo">${icon('globe', 18)}</span>
                <div class="dash-kpi-copy">
                  <strong>${remoteCount}</strong>
                  <span>Remote Friendly</span>
                </div>
              </div>
            </div>

            <!-- Saved Search, Filter & Sort Toolbar -->
            <div class="saved-toolbar">
              <div class="saved-search-wrap">
                ${icon('search', 16)}
                <input type="text" id="savedSearchInput" placeholder="Filter saved jobs or notes…" value="${esc(ui.savedSearch)}" autocomplete="off" />
              </div>

              <div class="saved-cats">
                ${savedCategories
                  .map(
                    (cat) => `
                      <button type="button" class="tab-btn ${ui.savedCategory === cat ? 'active' : ''}" data-saved-cat="${esc(cat)}" style="padding:6px 13px;font-size:12.5px;">
                        ${esc(cat)}
                      </button>
                    `
                  )
                  .join('')}
              </div>

              <select id="savedSortSel" class="select-input" aria-label="Sort saved jobs">
                <option value="match" ${ui.savedSort === 'match' ? 'selected' : ''}>Highest Match</option>
                <option value="salary" ${ui.savedSort === 'salary' ? 'selected' : ''}>Highest Salary</option>
                <option value="newest" ${ui.savedSort === 'newest' ? 'selected' : ''}>Newest First</option>
              </select>
            </div>
          `
          : ''
      }

      <div class="jobs-list">
        ${
          filtered.length > 0
            ? filtered
                .map((job) => {
                  const note = (state.savedNotes || {})[job.id] || '';
                  return `
                    <div class="saved-item-wrap">
                      ${renderJobCard(job)}
                      <div class="saved-note-bar ${note ? 'has-note' : ''}">
                        <div class="saved-note-copy">
                          ${icon('fileText', 14)}
                          <span>${note ? `<strong>Note:</strong> ${esc(note)}` : 'Add a personal prep note or application reminder for this favourite role.'}</span>
                        </div>
                        <button type="button" class="link-btn" data-edit-saved-note="${esc(job.id)}">
                          ${note ? 'Edit note' : '+ Add note'}
                        </button>
                      </div>
                    </div>
                  `;
                })
                .join('')
            : allSaved.length > 0
              ? `
                <div class="empty-state">
                  <div class="empty-icon">${icon('search', 26)}</div>
                  <h3>No saved jobs match this filter</h3>
                  <p>Try clearing your saved search or switching back to All categories.</p>
                  <button type="button" class="btn btn-primary" id="resetSavedFilterBtn">Reset Saved Filters</button>
                </div>
              `
              : `
                <div class="empty-state">
                  <div class="empty-icon">${icon('bookmark', 26)}</div>
                  <h3>Your favourites shortlist is empty</h3>
                  <p>Tap the bookmark icon on any role across the Dashboard, Search Jobs, or Job Details page to save it here.</p>
                  <button type="button" class="btn btn-primary" data-nav="discover">Browse Curated Jobs</button>
                </div>
              `
        }
      </div>
    </section>
  `;
}

function formatInterviewDisplay(iv) {
  if (!iv?.date) return '';
  const d = new Date(`${iv.date}T${iv.time || '10:00'}:00`);
  const dateLabel = Number.isNaN(d.getTime())
    ? iv.date
    : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const timeLabel = Number.isNaN(d.getTime())
    ? iv.time
    : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${dateLabel} • ${timeLabel} ${iv.timezone || 'IST'} (${iv.duration || '45 min'})`;
}

function getDateBadgeParts(dateStr = '') {
  const d = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) return { mon: 'TBD', day: '--' };
  return {
    mon: d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    day: String(d.getDate()).padStart(2, '0'),
  };
}

function getMeetingIcon(mode) {
  if (mode === 'In-Person') return 'mapPin';
  if (mode === 'Phone Call') return 'phone';
  return 'video';
}

function downloadInterviewIcs(iv) {
  const startDt = new Date(`${iv.date}T${iv.time || '10:00'}:00`);
  const durationMin = parseInt(iv.duration, 10) || 45;
  const endDt = new Date(startDt.getTime() + durationMin * 60000);
  const toIcs = (dt) => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//JOBORA//Interview Scheduler//EN',
    'BEGIN:VEVENT',
    `UID:${iv.id}@jobora.app`,
    `DTSTAMP:${toIcs(new Date())}`,
    `DTSTART:${toIcs(startDt)}`,
    `DTEND:${toIcs(endDt)}`,
    `SUMMARY:JOBORA Interview: ${iv.role} (${iv.companyName})`,
    `LOCATION:${iv.locationOrLink || iv.mode}`,
    `DESCRIPTION:Candidate: ${iv.candidateName}\\nInterviewer: ${iv.interviewer || 'Hiring Team'}\\nFormat: ${iv.mode}\\nNotes: ${(iv.notes || '').replace(/\r?\n/g, ' ')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `JOBORA_Interview_${(iv.role || 'Role').replace(/[^a-z0-9]+/gi, '_')}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Calendar invite (.ics) downloaded!');
}

function openScheduleInterviewModal(candId = null, existingId = null) {
  const existing = existingId ? (state.interviews || []).find((i) => i.id === existingId) : null;
  const cand = candId
    ? state.recruiterApplicants.find((c) => c.id === candId)
    : existing
      ? state.recruiterApplicants.find((c) => c.id === existing.candId)
      : state.recruiterApplicants[0];

  const defaultDate = existing?.date || new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const defaultTime = existing?.time || '11:00';
  const defaultMode = existing?.mode || 'Video Call';
  const defaultTz = existing?.timezone || 'IST';
  const defaultDur = existing?.duration || '45 min';
  const job = cand ? state.jobs.find((j) => j.id === cand.jobId) : state.jobs[0];
  const company = job ? getCompany(job.companyId) : state.companies[0];

  openModal(`
    <form id="scheduleInterviewForm">
      <div class="modal-header">
        <div>
          <h2 id="modalTitle">${existing ? 'Reschedule Interview' : 'Schedule Interview'}</h2>
          <p>Set date, time, format, and meeting details — synced live with the candidate.</p>
        </div>
        <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="form-field full">
            <label for="ivCandidateSel">Candidate *</label>
            <select id="ivCandidateSel" class="select-input" style="width:100%;" ${existing ? 'disabled' : ''}>
              ${state.recruiterApplicants
                .map((c) => `<option value="${esc(c.id)}" ${cand?.id === c.id ? 'selected' : ''}>${esc(c.name)} — ${esc(c.role)}</option>`)
                .join('')}
            </select>
          </div>

          <div class="form-field">
            <label for="ivDate">Interview Date *</label>
            <input type="date" id="ivDate" class="text-input" value="${esc(defaultDate)}" required />
          </div>
          <div class="form-field">
            <label for="ivTime">Start Time *</label>
            <input type="time" id="ivTime" class="text-input" value="${esc(defaultTime)}" required />
          </div>

          <div class="form-field">
            <label for="ivTimezone">Timezone</label>
            <select id="ivTimezone" class="select-input" style="width:100%;">
              ${['IST', 'UTC', 'EST', 'PST', 'GMT', 'SGT'].map((tz) => `<option value="${tz}" ${defaultTz === tz ? 'selected' : ''}>${tz}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="ivDuration">Duration</label>
            <select id="ivDuration" class="select-input" style="width:100%;">
              ${['30 min', '45 min', '60 min', '90 min'].map((d) => `<option value="${d}" ${defaultDur === d ? 'selected' : ''}>${d}</option>`).join('')}
            </select>
          </div>

          <div class="form-field full">
            <label for="ivMode">Interview Format *</label>
            <select id="ivMode" class="select-input" style="width:100%;">
              <option value="Video Call" ${defaultMode === 'Video Call' ? 'selected' : ''}>Video Call (Google Meet / Zoom)</option>
              <option value="Phone Call" ${defaultMode === 'Phone Call' ? 'selected' : ''}>Phone Call</option>
              <option value="In-Person" ${defaultMode === 'In-Person' ? 'selected' : ''}>In-Person Office Visit</option>
            </select>
          </div>

          <div class="form-field full">
            <label for="ivLocationLink" id="ivLocationLinkLabel">${defaultMode === 'In-Person' ? 'Office Address / Room *' : defaultMode === 'Phone Call' ? 'Dial-in / Phone Number *' : 'Meeting Link (Google Meet / Zoom) *'}</label>
            <input type="text" id="ivLocationLink" class="text-input" value="${esc(existing?.locationOrLink || 'https://meet.google.com/jobora-sync-2027')}" placeholder="https://meet.google.com/..." required />
          </div>

          <div class="form-field full">
            <label for="ivInterviewer">Interviewer / Panel Name *</label>
            <input type="text" id="ivInterviewer" class="text-input" value="${esc(existing?.interviewer || `${state.profile.name} — Hiring Lead`)}" placeholder="e.g. Vikram Nair — Engineering Manager" required />
          </div>

          <div class="form-field full">
            <label for="ivNotes">Agenda &amp; Prep Details</label>
            <textarea id="ivNotes" class="textarea-input" style="min-height:76px;" placeholder="Share interview topics, portfolio instructions, or lobby check-in details...">${esc(existing?.notes || '')}</textarea>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
        <button type="submit" class="btn btn-primary">${icon('calendar', 15)} ${existing ? 'Save Schedule' : 'Send Interview Invite'}</button>
      </div>
    </form>
  `);

  document.getElementById('appModal')?.classList.add('modal-wide');
  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);

  document.getElementById('ivMode')?.addEventListener('change', (e) => {
    const mode = e.target.value;
    const lbl = document.getElementById('ivLocationLinkLabel');
    const inp = document.getElementById('ivLocationLink');
    if (!lbl || !inp) return;
    if (mode === 'In-Person') {
      lbl.textContent = 'Office Address / Room *';
      inp.placeholder = 'e.g. Floor 4, Innovation Tower, Bengaluru';
    } else if (mode === 'Phone Call') {
      lbl.textContent = 'Dial-in / Phone Number *';
      inp.placeholder = 'e.g. +91 98765 43210';
    } else {
      lbl.textContent = 'Meeting Link (Google Meet / Zoom) *';
      inp.placeholder = 'https://meet.google.com/...';
    }
  });

  document.getElementById('scheduleInterviewForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const selCandId = existing ? existing.candId : document.getElementById('ivCandidateSel').value;
    const targetCand = state.recruiterApplicants.find((c) => c.id === selCandId) || cand;
    const targetJob = targetCand ? state.jobs.find((j) => j.id === targetCand.jobId) : job;
    const targetCo = targetJob ? getCompany(targetJob.companyId) : company;

    const record = {
      id: existing ? existing.id : `int-${Date.now()}`,
      jobId: targetCand?.jobId || targetJob?.id || '',
      candId: targetCand?.id || '',
      candidateName: targetCand?.name || 'Candidate',
      role: targetCand?.role || targetJob?.title || 'Open Role',
      companyName: targetCo?.name || 'JOBORA Employer',
      date: document.getElementById('ivDate').value,
      time: document.getElementById('ivTime').value,
      timezone: document.getElementById('ivTimezone').value,
      duration: document.getElementById('ivDuration').value,
      mode: document.getElementById('ivMode').value,
      locationOrLink: document.getElementById('ivLocationLink').value.trim(),
      interviewer: document.getElementById('ivInterviewer').value.trim(),
      notes: document.getElementById('ivNotes').value.trim(),
    };

    if (!Array.isArray(state.interviews)) state.interviews = [];
    if (existing) {
      const idx = state.interviews.findIndex((i) => i.id === existing.id);
      if (idx >= 0) state.interviews[idx] = record;
    } else {
      state.interviews.unshift(record);
    }

    const slotLabel = formatInterviewDisplay(record);
    if (targetCand) {
      targetCand.status = 'Shortlisted';
      targetCand.interviewSlot = slotLabel;
      syncApplicantToCandidate(targetCand, {
        interviewSlot: slotLabel,
        note: `Interview ${existing ? 'rescheduled' : 'scheduled'} (${record.mode}) with ${record.interviewer}.`,
      });
    }

    // Also attach directly to matching candidate application card (for demo visibility)
    const appMatch = state.applications.find((a) => a.jobId === record.jobId);
    if (appMatch) {
      appMatch.status = 'Shortlisted';
      appMatch.interviewSlot = slotLabel;
      appMatch.updatedDate = new Date().toISOString().slice(0, 10);
    }

    addNotification(`Interview ${existing ? 'rescheduled' : 'scheduled'} with ${record.candidateName} — ${slotLabel}`, 'interview');
    persist();
    closeModal();
    renderMain();
    showToast(`Interview ${existing ? 'updated' : 'scheduled'} for ${record.candidateName}!`);
  });
}

function renderJobInterviewCard(app) {
  const iv = (state.interviews || []).find((i) => i.jobId === app.jobId);
  if (!iv && !app.interviewSlot) return '';

  if (!iv) {
    return `
      <div class="interview-banner">
        <strong>${icon('calendar', 15)} Shortlisted • Upcoming Interview</strong>
        <span>${esc(app.interviewSlot)}</span>
      </div>
    `;
  }

  const badge = getDateBadgeParts(iv.date);
  const isUrl = /^https?:\/\//i.test(iv.locationOrLink || '');

  return `
    <div class="iv-detail-card">
      <div class="iv-date-badge">
        <span>${esc(badge.mon)}</span>
        <strong>${esc(badge.day)}</strong>
      </div>
      <div class="iv-detail-body">
        <div class="iv-detail-top">
          <strong>${icon(getMeetingIcon(iv.mode), 14)} ${esc(iv.mode)} Interview</strong>
          <span class="pill blue" style="font-size:11px;padding:2px 9px;">${esc(iv.duration)}</span>
        </div>
        <div class="iv-detail-time">${icon('clock', 13)} ${esc(formatInterviewDisplay(iv))}</div>
        <div class="iv-detail-meta">
          <span><strong>Host:</strong> ${esc(iv.interviewer)}</span>
          <span>&bull;</span>
          <span><strong>${isUrl ? 'Meeting:' : 'Location:'}</strong> ${esc(iv.locationOrLink)}</span>
        </div>
        ${iv.notes ? `<p class="iv-detail-notes">${esc(iv.notes)}</p>` : ''}
      </div>
      <div class="iv-detail-actions">
        ${isUrl ? `<a href="${esc(iv.locationOrLink)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-primary">${icon('video', 14)} Join</a>` : ''}
        <button type="button" class="btn btn-sm btn-outline" data-copy-iv-link="${esc(iv.locationOrLink)}">Copy</button>
        <button type="button" class="btn btn-sm btn-secondary" data-download-ics="${esc(iv.id)}" title="Add to calendar">${icon('calendar', 14)} .ics</button>
      </div>
    </div>
  `;
}

function getStageBadgeClass(status) {
  switch (status) {
    case 'Selected': return 'emerald';
    case 'Shortlisted': return 'amber';
    case 'Rejected': return 'rose';
    case 'Applied':
    default: return 'blue';
  }
}

function getStageBadgeIcon(status) {
  switch (status) {
    case 'Selected': return 'checkCircle';
    case 'Shortlisted': return 'sparkles';
    case 'Rejected': return 'x';
    case 'Applied':
    default: return 'send';
  }
}

function renderApplicationsView() {
  const stageTabs = ['All', ...APPLICATION_STAGES];
  const countStage = (st) => state.applications.filter((a) => a.status === st).length;
  const filtered = state.applications.filter(
    (app) => ui.appStageFilter === 'All' || app.status === ui.appStageFilter
  );

  return `
    <div class="page-header">
      <div class="container page-header-inner">
        <div>
          <div class="page-eyebrow">Career Pipeline</div>
          <h1>My Applications</h1>
          <p>Track live hiring decisions across Applied, Shortlisted, Selected, and Rejected statuses.</p>
        </div>
        <button type="button" class="btn btn-primary" data-nav="discover">
          ${icon('plus', 16)} Apply to New Role
        </button>
      </div>
    </div>

    <section class="container">
      <!-- 4 Live Status Summary KPIs -->
      <div class="dash-kpi-grid" style="margin-bottom:22px;">
        <button type="button" class="dash-kpi-card status-kpi-card ${ui.appStageFilter === 'Applied' ? 'active-blue' : ''}" data-app-stage="Applied">
          <span class="dash-kpi-icon blue">${icon('send', 18)}</span>
          <div class="dash-kpi-copy">
            <strong>${countStage('Applied')}</strong>
            <span>Applied</span>
          </div>
        </button>

        <button type="button" class="dash-kpi-card status-kpi-card ${ui.appStageFilter === 'Shortlisted' ? 'active-amber' : ''}" data-app-stage="Shortlisted">
          <span class="dash-kpi-icon amber-kpi">${icon('sparkles', 18)}</span>
          <div class="dash-kpi-copy">
            <strong>${countStage('Shortlisted')}</strong>
            <span>Shortlisted</span>
          </div>
        </button>

        <button type="button" class="dash-kpi-card status-kpi-card ${ui.appStageFilter === 'Selected' ? 'active-emerald' : ''}" data-app-stage="Selected">
          <span class="dash-kpi-icon emerald">${icon('checkCircle', 18)}</span>
          <div class="dash-kpi-copy">
            <strong>${countStage('Selected')}</strong>
            <span>Selected</span>
          </div>
        </button>

        <button type="button" class="dash-kpi-card status-kpi-card ${ui.appStageFilter === 'Rejected' ? 'active-rose' : ''}" data-app-stage="Rejected">
          <span class="dash-kpi-icon rose-kpi">${icon('x', 18)}</span>
          <div class="dash-kpi-copy">
            <strong>${countStage('Rejected')}</strong>
            <span>Rejected</span>
          </div>
        </button>
      </div>

      <div class="tabs-bar">
        ${stageTabs
          .map((stage) => {
            const count = stage === 'All' ? state.applications.length : countStage(stage);
            return `
              <button type="button" class="tab-btn ${ui.appStageFilter === stage ? 'active' : ''}" data-app-stage="${esc(stage)}">
                <span>${esc(stage)}</span>
                <span class="tab-count">${count}</span>
              </button>
            `;
          })
          .join('')}
      </div>

      <div class="apps-grid">
        ${
          filtered.length > 0
            ? filtered
                .map((app) => {
                  const job = state.jobs.find((j) => j.id === app.jobId);
                  if (!job) return '';
                  const company = getCompany(job.companyId);
                  const isRejected = app.status === 'Rejected';
                  const isSelected = app.status === 'Selected';
                  const steps = isRejected
                    ? ['Applied', 'Shortlisted', 'Rejected']
                    : ['Applied', 'Shortlisted', 'Selected'];
                  const currentIdx = steps.indexOf(app.status);

                  return `
                    <article class="app-card app-status-${esc(app.status.toLowerCase())}">
                      <div class="app-card-top">
                        <div class="job-identity" style="cursor:pointer" data-open-job="${esc(job.id)}">
                          <div class="company-logo" style="background:${company.gradient}">${esc(company.initials)}</div>
                          <div>
                            <h3 class="job-title">${esc(job.title)}</h3>
                            <div class="job-company-line">
                              <span>${esc(company.name)}</span>
                              <span>&bull;</span>
                              <span>${esc(job.location)}</span>
                              <span>&bull;</span>
                              <span>${esc(job.salaryLabel)}</span>
                            </div>
                          </div>
                        </div>
                        <span class="pill status-pill-lg ${getStageBadgeClass(app.status)}">
                          ${icon(getStageBadgeIcon(app.status), 13)} ${esc(app.status)}
                        </span>
                      </div>

                      <div class="stepper stepper-3" aria-label="Application progress">
                        ${steps
                          .map((stage, idx) => {
                            let cls = '';
                            let glyph = idx + 1;
                            if (stage === 'Rejected') {
                              cls = 'rejected';
                              glyph = icon('x', 13);
                            } else if (isSelected || idx < currentIdx) {
                              cls = 'done';
                              glyph = icon('check', 13);
                            } else if (idx === currentIdx) {
                              cls = 'current';
                            }
                            return `
                              <div class="step ${cls}">
                                <div class="step-circle">${glyph}</div>
                                <span class="step-label">${esc(stage)}</span>
                              </div>
                            `;
                          })
                          .join('')}
                      </div>

                      ${
                        isSelected
                          ? `
                            <div class="status-callout selected">
                              <strong>${icon('award', 16)} Selected — Congratulations!</strong>
                              <span>${esc(app.note || 'You have been selected for this role. Check your email for offer details.')}</span>
                            </div>
                          `
                          : isRejected
                            ? `
                              <div class="status-callout rejected">
                                <strong>${icon('x', 15)} Application Closed — Rejected</strong>
                                <span>${esc(app.note || 'Thank you for applying. Keep exploring matching roles on JOBORA.')}</span>
                              </div>
                            `
                            : app.interviewSlot || (state.interviews || []).some((i) => i.jobId === app.jobId)
                              ? renderJobInterviewCard(app)
                              : app.note
                                ? `
                                  <div class="status-callout info">
                                    <strong>${icon('fileText', 14)} Latest Update</strong>
                                    <span>${esc(app.note)}</span>
                                  </div>
                                `
                                : ''
                      }

                      <div class="app-card-actions">
                        <div>
                          <span>Applied ${esc(app.appliedDate)}</span>
                          <span class="dot-sep"> &bull; </span>
                          <span>Updated ${esc(app.updatedDate || app.appliedDate)}</span>
                          <span class="dot-sep"> &bull; </span>
                          <span>Resume: <strong>${esc(app.resumeName || state.profile.resumeName)}</strong></span>
                        </div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;">
                          <button type="button" class="btn btn-sm btn-secondary" data-message-job="${esc(job.id)}">${icon('messageCircle', 14)} Message</button>
                          <button type="button" class="btn btn-sm btn-outline" data-open-job="${esc(job.id)}">View Role</button>
                          ${!isRejected && !isSelected ? `<button type="button" class="btn btn-sm btn-danger-ghost" data-withdraw-app="${esc(app.id)}">Withdraw</button>` : ''}
                        </div>
                      </div>
                    </article>
                  `;
                })
                .join('')
            : `
              <div class="empty-state">
                <div class="empty-icon">${icon('briefcase', 26)}</div>
                <h3>No ${esc(ui.appStageFilter === 'All' ? '' : ui.appStageFilter.toLowerCase() + ' ')}applications yet</h3>
                <p>Explore curated opportunities and apply in seconds with your JOBORA profile.</p>
                <button type="button" class="btn btn-primary" data-nav="discover">Find Jobs</button>
              </div>
            `
        }
      </div>
    </section>
  `;
}

function openCompanyProfile(companyId) {
  const co = state.companies.find((c) => c.id === companyId);
  if (!co) return;
  ui.activeCompanyId = companyId;
  state.view = 'company-detail';
  persist();
  renderMain();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function toggleFollowCompany(companyId) {
  if (!Array.isArray(state.followedCompanyIds)) state.followedCompanyIds = [];
  const co = state.companies.find((c) => c.id === companyId);
  const idx = state.followedCompanyIds.indexOf(companyId);
  if (idx >= 0) {
    state.followedCompanyIds.splice(idx, 1);
    if (co) showToast(`Unfollowed ${co.name}`);
  } else {
    state.followedCompanyIds.push(companyId);
    if (co) {
      addNotification(`You are now following ${co.name}`, 'job', {
        body: `We’ll alert you whenever ${co.name} posts a new opportunity.`,
        targetView: 'companies',
      });
      showToast(`Following ${co.name}!`);
    }
  }
  persist();
  renderMain();
}

function getLiveOfficeStatus(tz = 'Asia/Kolkata') {
  try {
    const now = new Date();
    const localTime = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(now);
    const hour24 = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hour12: false }).format(now)
    );
    const dayStr = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(now);
    const isWeekday = !['Sat', 'Sun'].includes(dayStr);
    const isOpen = isWeekday && hour24 >= 9 && hour24 < 18;
    return { localTime, isOpen, label: isOpen ? 'Open now' : 'Closed now', dayStr };
  } catch {
    return { localTime: '—', isOpen: true, label: 'Online', dayStr: '' };
  }
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getDistanceLabel(co) {
  if (
    !ui.userLocation ||
    !Number.isFinite(ui.userLocation.lat) ||
    !Number.isFinite(ui.userLocation.lng) ||
    !Number.isFinite(co.lat) ||
    !Number.isFinite(co.lng)
  ) {
    return '';
  }
  const km = haversineKm(ui.userLocation.lat, ui.userLocation.lng, co.lat, co.lng);
  if (km < 1) return '< 1 km away';
  if (km < 100) return `${km.toFixed(1)} km away`;
  return `${Math.round(km).toLocaleString()} km away`;
}

function formatCoords(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '—';
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lng).toFixed(4)}° ${lngDir}`;
}

function buildOsmEmbedUrl(lat = 12.9352, lng = 77.6945, delta = 0.015) {
  const minLng = (lng - delta).toFixed(5);
  const minLat = (lat - delta).toFixed(5);
  const maxLng = (lng + delta).toFixed(5);
  const maxLat = (lat + delta).toFixed(5);
  return `https://www.openstreetmap.org/export/embed.html?bbox=${minLng}%2C${minLat}%2C${maxLng}%2C${maxLat}&layer=mapnik&marker=${lat}%2C${lng}`;
}

function buildDirectionsUrl(co) {
  const dest = typeof co.lat === 'number' && typeof co.lng === 'number'
    ? `${co.lat},${co.lng}`
    : encodeURIComponent(co.address || co.location);
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
}

function requestUserLiveLocation() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    showToast('Geolocation is not supported in this browser.', 'error');
    return;
  }
  showToast('Detecting your live location…');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      ui.userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      ui.compSortByDistance = true;
      renderMain();
      showToast('Live location enabled — sorted by nearest offices!');
    },
    () => {
      showToast('Location access denied — showing HQ maps without distance.', 'error');
    },
    { enableHighAccuracy: false, timeout: 8000 }
  );
}

function renderCompaniesView() {
  const industries = ['All', ...Array.from(new Set(state.companies.map((c) => c.industry)))];
  const q = ui.compSearch.trim().toLowerCase();
  const filtered = state.companies.filter((c) => {
    if (ui.compIndustry !== 'All' && c.industry !== ui.compIndustry) return false;
    if (q) {
      const hay = `${c.name} ${c.industry} ${c.location} ${c.address || ''} ${c.about}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (ui.userLocation && ui.compSortByDistance) {
    filtered.sort((a, b) => {
      const da = typeof a.lat === 'number' && typeof a.lng === 'number'
        ? haversineKm(ui.userLocation.lat, ui.userLocation.lng, a.lat, a.lng)
        : Infinity;
      const db = typeof b.lat === 'number' && typeof b.lng === 'number'
        ? haversineKm(ui.userLocation.lat, ui.userLocation.lng, b.lat, b.lng)
        : Infinity;
      return da - db;
    });
  }

  const selectedMapCo =
    filtered.find((c) => c.id === ui.mapSelectedCoId) ||
    filtered[0] ||
    null;
  if (selectedMapCo) ui.mapSelectedCoId = selectedMapCo.id;

  const openHqCount = filtered.filter((c) => getLiveOfficeStatus(c.timezone).isOpen).length;

  return `
    <div class="page-header">
      <div class="container page-header-inner">
        <div>
          <div class="page-eyebrow">${icon('building', 12)} Verified Employers &bull; ${openHqCount} of ${filtered.length} Open Now</div>
          <h1>Company Profiles &amp; Live Locations</h1>
          <p>Explore office photos, live HQ maps, local office hours, and open roles across top employers.</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${ui.userLocation ? 'btn-applied' : 'btn-outline'}" id="locateMeBtn">
            ${icon('navigation', 14)} ${ui.userLocation ? 'Live Distance On' : 'Use My Location'}
          </button>
          ${ui.userLocation ? `<button type="button" class="btn btn-sm ${ui.compSortByDistance ? 'btn-secondary' : 'btn-outline'}" id="sortDistanceBtn">${ui.compSortByDistance ? 'Nearest First' : 'Default Order'}</button>` : ''}
          <div class="role-switch" role="group" aria-label="Switch companies view">
            <button type="button" class="role-switch-btn ${ui.compViewMode === 'grid' ? 'active' : ''}" data-comp-view="grid">Grid</button>
            <button type="button" class="role-switch-btn ${ui.compViewMode === 'map' ? 'active' : ''}" data-comp-view="map">Live Map</button>
          </div>
        </div>
      </div>
    </div>

    <section class="container">
      <div class="saved-toolbar" style="margin-bottom:20px;">
        <div class="saved-search-wrap">
          ${icon('search', 16)}
          <input type="text" id="compSearchInput" placeholder="Search company, industry, or city…" value="${esc(ui.compSearch)}" autocomplete="off" />
          ${ui.compSearch ? `<button type="button" class="link-btn" id="clearCompSearchBtn" aria-label="Clear company search" style="padding:2px 6px;font-size:15px;line-height:1;">&times;</button>` : ''}
        </div>
        <div class="saved-cats">
          ${industries
            .slice(0, 6)
            .map(
              (ind) => `
                <button type="button" class="tab-btn ${ui.compIndustry === ind ? 'active' : ''}" data-comp-industry="${esc(ind)}" style="padding:6px 12px;font-size:12.5px;">
                  ${esc(ind)}
                </button>
              `
            )
            .join('')}
        </div>
      </div>

      ${
        ui.compViewMode === 'map'
          ? filtered.length > 0 && selectedMapCo
            ? `
            <div class="co-map-explorer">
              <aside class="co-map-list">
                ${filtered
                  .map((c) => {
                    const live = getLiveOfficeStatus(c.timezone);
                    const dist = getDistanceLabel(c);
                    return `
                      <button type="button" class="co-map-item ${selectedMapCo.id === c.id ? 'active' : ''}" data-map-select-co="${esc(c.id)}">
                        <span class="company-logo" style="width:40px;height:40px;font-size:13px;border-radius:11px;background:${c.gradient}">${esc(c.initials)}</span>
                        <span class="co-map-item-copy">
                          <strong>${esc(c.name)}</strong>
                          <span>${icon('mapPin', 11)} ${esc(c.location)}${dist ? ` &bull; ${esc(dist)}` : ''}</span>
                          <span class="co-live-line">
                            <i class="live-dot ${live.isOpen ? 'open' : 'closed'}"></i>
                            ${esc(live.localTime)} &bull; ${esc(live.label)}
                          </span>
                        </span>
                      </button>
                    `;
                  })
                  .join('')}
              </aside>
              <div class="co-map-stage">
                <iframe
                  title="${esc(selectedMapCo.name)} live location map"
                  class="co-live-iframe"
                  loading="lazy"
                  referrerpolicy="no-referrer-when-downgrade"
                  src="${buildOsmEmbedUrl(selectedMapCo.lat, selectedMapCo.lng, 0.018)}">
                </iframe>
                <div class="co-map-overlay-card">
                  <div>
                    <strong>${esc(selectedMapCo.name)}</strong>
                    <div class="cand-sub">${esc(selectedMapCo.address || selectedMapCo.location)}</div>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <a href="${esc(buildDirectionsUrl(selectedMapCo))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-primary">${icon('navigation', 13)} Directions</a>
                    <button type="button" class="btn btn-sm btn-outline" data-open-company="${esc(selectedMapCo.id)}">Profile</button>
                  </div>
                </div>
              </div>
            </div>
          `
            : `
            <div class="empty-state">
              <div class="empty-icon">${icon('mapPin', 26)}</div>
              <h3>No company locations matched</h3>
              <p>Try clearing your search keyword or switching to All industries to view HQ maps.</p>
              <button type="button" class="btn btn-primary" id="resetCompFilterBtn">Show All Locations</button>
            </div>
          `
          : `
            <div class="companies-grid">
              ${
                filtered.length > 0
                  ? filtered
                      .map((c) => {
                        const openCount = state.jobs.filter((j) => j.companyId === c.id && !j.paused).length;
                        const following = (state.followedCompanyIds || []).includes(c.id);
                        const live = getLiveOfficeStatus(c.timezone);
                        const dist = getDistanceLabel(c);
                        return `
                          <article class="company-card company-card-with-photo company-card-clickable" data-open-company="${esc(c.id)}" role="button" tabindex="0">
                            <div class="company-cover-wrap" style="background:${c.gradient}">
                              ${c.photo ? `<img src="${esc(c.photo)}" alt="${esc(c.name)} office" class="company-cover-img" loading="lazy" />` : ''}
                              <div class="company-cover-scrim" aria-hidden="true"></div>
                              <button type="button" class="company-cover-map-btn" data-jump-map="${esc(c.id)}" aria-label="View ${esc(c.name)} on live map" title="View on Live Map">${icon('mapPin', 12)} Map</button>
                              <span class="rating-pill company-cover-rating">${icon('starFilled', 13)} ${c.rating}</span>
                            </div>
                            <div class="company-card-body">
                              <div class="company-card-top" style="margin-top:-32px;margin-bottom:10px;position:relative;z-index:2;">
                                <div class="company-logo lg" style="background:${c.gradient};border:3.5px solid #fff;">${esc(c.initials)}</div>
                                <button type="button" class="btn btn-sm ${following ? 'btn-applied' : 'btn-outline'}" data-follow-company="${esc(c.id)}" style="padding:5px 12px;font-size:12px;background:${following ? '' : '#fff'};">
                                  ${following ? 'Following' : 'Follow'}
                                </button>
                              </div>
                              <h3>${esc(c.name)} ${c.verified ? `<span class="verified-dot">${icon('shield', 15)}</span>` : ''}</h3>
                              <div class="company-meta">${esc(c.industry)} &bull; ${icon('mapPin', 12)} ${esc(c.location)}</div>
                              <div class="co-live-badge-row">
                                <span class="co-live-line"><i class="live-dot ${live.isOpen ? 'open' : 'closed'}"></i> ${esc(live.localTime)} &bull; ${esc(live.label)}</span>
                                ${dist ? `<span class="pill blue" style="font-size:10.5px;padding:2px 8px;">${esc(dist)}</span>` : ''}
                              </div>
                              <p class="company-about">${esc(c.about)}</p>
                              <div class="company-card-footer">
                                <span class="pill blue">${openCount} available ${openCount === 1 ? 'job' : 'jobs'}</span>
                                <button type="button" class="btn btn-sm btn-secondary" data-open-company="${esc(c.id)}">
                                  View Profile ${icon('chevronRight', 14)}
                                </button>
                              </div>
                            </div>
                          </article>
                        `;
                      })
                      .join('')
                  : `
                    <div class="empty-state" style="grid-column:1 / -1;">
                      <div class="empty-icon">${icon('building', 26)}</div>
                      <h3>No companies matched your search</h3>
                      <p>Try clearing your search keyword or switching to All industries.</p>
                      <button type="button" class="btn btn-primary" id="resetCompFilterBtn">Show All Companies</button>
                    </div>
                  `
              }
            </div>
          `
      }
    </section>
  `;
}

function renderCompanyDetailView() {
  const co = state.companies.find((c) => c.id === ui.activeCompanyId) || state.companies[0];
  if (!co) return renderCompaniesView();

  const availableJobs = state.jobs.filter((j) => j.companyId === co.id && !j.paused);
  const modes = Array.from(new Set(availableJobs.map((j) => j.workMode)));
  const following = (state.followedCompanyIds || []).includes(co.id);
  const totalApplicants = availableJobs.reduce((sum, j) => sum + (j.applicantsCount || 0), 0);

  return `
    <section class="cp-hero-strip">
      <div class="container">
        <div class="jd-breadcrumb-row">
          <button type="button" class="jd-back-btn" data-nav="companies">
            ${icon('arrowLeft', 16)}
            <span>Back to Companies</span>
          </button>
          <nav class="jd-breadcrumbs" aria-label="Breadcrumb">
            <span>JOBORA</span>
            <span>/</span>
            <button type="button" class="link-btn" data-nav="companies">Companies</button>
            <span>/</span>
            <strong>${esc(co.name)}</strong>
          </nav>
        </div>

        <div class="cp-hero-card">
          <div class="cp-cover cp-cover-photo" style="background:${co.gradient}">
            ${co.photo ? `<img src="${esc(co.photo)}" alt="${esc(co.name)} headquarters" class="cp-cover-img" />` : ''}
            <div class="cp-cover-scrim" aria-hidden="true"></div>
          </div>
          <div class="cp-hero-body">
            <div class="cp-logo-row">
              <div class="company-logo cp-logo" style="background:${co.gradient}">${esc(co.initials)}</div>
              <div class="cp-actions">
                <button type="button" class="btn ${following ? 'btn-applied' : 'btn-primary'}" data-follow-company="${esc(co.id)}">
                  ${icon(following ? 'check' : 'plus', 15)} ${following ? 'Following' : 'Follow Company'}
                </button>
                <button type="button" class="btn btn-outline" data-share-job="${esc(`${co.name} on JOBORA`)}">
                  ${icon('share', 15)} Share
                </button>
              </div>
            </div>

            <div class="cp-identity">
              <h1>${esc(co.name)} ${co.verified ? `<span class="verified-dot" title="Verified Employer">${icon('shield', 20)}</span>` : ''}</h1>
              <div class="cp-meta-line">
                <span class="pill blue">${esc(co.industry)}</span>
                <span>${icon('mapPin', 14)} ${esc(co.location)}</span>
                <span>&bull;</span>
                <span>${icon('users', 14)} ${esc(co.size)}</span>
                <span>&bull;</span>
                <span class="jd-rating">${icon('starFilled', 13)} ${co.rating} rating</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="container jd-layout">
      <div class="jd-main-col">
        <article class="jd-section-card">
          <h2>About ${esc(co.name)}</h2>
          <p class="jd-lead-text">${esc(co.about)}</p>
        </article>

        ${
          typeof co.lat === 'number' && typeof co.lng === 'number'
            ? (() => {
                const live = getLiveOfficeStatus(co.timezone);
                const dist = getDistanceLabel(co);
                return `
                  <article class="jd-section-card cp-map-section">
                    <div class="section-head-row" style="margin-bottom:14px;">
                      <div>
                        <div class="page-eyebrow">${icon('mapPin', 12)} Live Office Location</div>
                        <h2>${esc(co.name)} Headquarters</h2>
                        <p>${esc(co.address || co.location)}</p>
                      </div>
                      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                        <span class="pill ${live.isOpen ? 'emerald' : 'amber'}"><i class="live-dot ${live.isOpen ? 'open' : 'closed'}"></i> ${esc(live.localTime)} &bull; ${esc(live.label)}</span>
                        ${dist ? `<span class="pill blue">${esc(dist)}</span>` : ''}
                      </div>
                    </div>
                    <div class="cp-map-frame-wrap">
                      <iframe
                        title="${esc(co.name)} HQ map"
                        class="co-live-iframe"
                        loading="lazy"
                        referrerpolicy="no-referrer-when-downgrade"
                        src="${buildOsmEmbedUrl(co.lat, co.lng, ui.cpMapDelta)}">
                      </iframe>
                    </div>
                    <div class="cp-map-footer">
                      <span class="cand-sub">GPS: <strong>${esc(formatCoords(co.lat, co.lng))}</strong> &bull; ${esc(co.timezone || '')}</span>
                      <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-sm btn-outline" id="cpMapZoomInBtn" aria-label="Zoom in map" title="Zoom in">+</button>
                        <button type="button" class="btn btn-sm btn-outline" id="cpMapZoomOutBtn" aria-label="Zoom out map" title="Zoom out">&minus;</button>
                        <a href="https://www.openstreetmap.org/?mlat=${co.lat}&mlon=${co.lng}#map=15/${co.lat}/${co.lng}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline">Open Map</a>
                        <button type="button" class="btn btn-sm btn-outline" id="locateMeBtnDetail">${icon('navigation', 13)} ${ui.userLocation ? 'Update Distance' : 'My Distance'}</button>
                        <button type="button" class="btn btn-sm btn-outline" data-copy-address="${esc(co.address || co.location)}">Copy Address</button>
                        <a href="${esc(buildDirectionsUrl(co))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-primary">${icon('navigation', 13)} Get Directions</a>
                      </div>
                    </div>
                  </article>
                `;
              })()
            : ''
        }

        <div>
          <div class="section-head-row" style="margin-bottom:14px;">
            <div>
              <div class="page-eyebrow">${icon('briefcase', 12)} Now Hiring</div>
              <h2>Available Jobs (${availableJobs.length})</h2>
            </div>
            ${state.mode === 'recruiter' ? `<button type="button" class="btn btn-sm btn-primary" id="cpPostJobBtn">${icon('plus', 14)} Post Role</button>` : ''}
          </div>

          <div class="jobs-list">
            ${
              availableJobs.length > 0
                ? availableJobs.map(renderJobCard).join('')
                : `
                  <div class="empty-state">
                    <div class="empty-icon">${icon('briefcase', 26)}</div>
                    <h3>No open positions right now</h3>
                    <p>Follow ${esc(co.name)} to get notified the moment a new role is published.</p>
                    <button type="button" class="btn btn-primary" data-follow-company="${esc(co.id)}">${following ? 'Following' : 'Follow Company'}</button>
                  </div>
                `
            }
          </div>
        </div>
      </div>

      <aside class="jd-side-col" aria-label="Company snapshot">
        <div class="jd-rail-card">
          <h3>Company Snapshot</h3>
          <div class="jd-facts-list">
            <div><span>${icon('mapPin', 14)} HQ Location</span><strong>${esc(co.location)}</strong></div>
            <div><span>${icon('layers', 14)} Industry</span><strong>${esc(co.industry)}</strong></div>
            <div><span>${icon('users', 14)} Team Size</span><strong>${esc(co.size)}</strong></div>
            <div><span>${icon('calendar', 14)} Founded</span><strong>${esc(co.founded)}</strong></div>
            <div><span>${icon('briefcase', 14)} Open Roles</span><strong>${availableJobs.length}</strong></div>
            <div><span>${icon('trendingUp', 14)} Applicants</span><strong>${totalApplicants}</strong></div>
            <div><span>${icon('globe', 14)} Website</span><strong>${esc(co.website || 'verified.jobora.app')}</strong></div>
          </div>
        </div>

        ${
          modes.length > 0
            ? `
              <div class="jd-rail-card">
                <h3>Work Modes Offered</h3>
                <div class="job-skills">
                  ${modes.map((m) => `<span class="pill blue">${icon('globe', 12)} ${esc(m)}</span>`).join('')}
                </div>
              </div>
            `
            : ''
        }

        <div class="jd-rail-card">
          <h3>Explore More Employers</h3>
          <p class="cand-sub" style="margin-bottom:12px;">Discover other verified companies hiring across IT, Banking, Marketing, Engineering &amp; Healthcare.</p>
          <button type="button" class="btn btn-sm btn-secondary" style="width:100%;" data-nav="companies">Browse All Companies</button>
        </div>
      </aside>
    </section>
  `;
}

function syncApplicantToCandidate(cand, extra = {}) {
  const linkedApp = state.applications.find(
    (a) => a.jobId === cand.jobId && cand.email?.toLowerCase() === state.profile.email?.toLowerCase()
  );
  if (linkedApp) {
    linkedApp.status = cand.status;
    linkedApp.updatedDate = new Date().toISOString().slice(0, 10);
    if (extra.interviewSlot !== undefined) {
      linkedApp.interviewSlot = extra.interviewSlot || null;
    }
    if (extra.note) {
      linkedApp.note = extra.note;
    }
    addNotification(`Application updated to ${cand.status} for ${cand.role}`, 'status', {
      body: extra.note || `Your status moved to ${cand.status}.`,
      targetView: 'applications',
      jobId: cand.jobId,
    });
  }
}

function resolveCandidateFullProfile(cand) {
  const isCurrentUser =
    cand.email && state.profile.email && cand.email.toLowerCase() === state.profile.email.toLowerCase();
  const base = isCurrentUser ? state.profile : {};
  return {
    name: cand.name,
    initials: cand.initials || getInitials(cand.name),
    photoUrl: cand.photoUrl || (isCurrentUser ? state.profile.photoUrl : ''),
    headline: cand.headline || base.headline || `${cand.role} Candidate`,
    email: cand.email || base.email || '',
    location: cand.location || base.location || '',
    experience: cand.experience || base.experience || '',
    expectedSalary: cand.expectedSalary || base.expectedSalary || 'Open to discussion',
    bio: cand.bio || base.bio || `Experienced ${cand.role} candidate bringing strong execution across ${(cand.skills || []).slice(0, 3).join(', ')}.`,
    skills: Array.isArray(cand.skills) && cand.skills.length ? cand.skills : base.skills || [],
    workHistory: Array.isArray(cand.workHistory) && cand.workHistory.length ? cand.workHistory : base.workHistory || [],
    education: Array.isArray(cand.education) && cand.education.length ? cand.education : base.education || [],
    resumeName: cand.resumeName || (isCurrentUser ? state.profile.resumeName : `${cand.name.replace(/\s+/g, '_')}_Resume.pdf`),
    resume: cand.resume || (isCurrentUser ? state.profile.resume : null),
  };
}

function downloadCandidateResume(prof) {
  const r = prof.resume;
  if (r?.dataUrl) {
    const a = document.createElement('a');
    a.href = r.dataUrl;
    a.download = r.name || prof.resumeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`Downloading ${r.name || prof.resumeName}`);
    return;
  }
  const html = buildResumeDocumentHtml(prof);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeName = (prof.name || 'Candidate').replace(/[^a-z0-9]+/gi, '_');
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}_Resume.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`Downloaded resume for ${prof.name}`);
}

function openApplicantModal(candId, initialTab = 'application') {
  const cand = state.recruiterApplicants.find((c) => c.id === candId);
  if (!cand) return;

  const job = state.jobs.find((j) => j.id === cand.jobId) || null;
  const company = job ? getCompany(job.companyId) : null;
  const prof = resolveCandidateFullProfile(cand);
  const r = prof.resume;
  const isPdf = r?.dataUrl && (/\.pdf$/i.test(r.name || '') || r.type === 'application/pdf');
  const isTxt = Boolean(r?.textContent);

  const jobSkills = (job?.skills || []).map((s) => s.toLowerCase());
  const candSkillsLower = (prof.skills || []).map((s) => s.toLowerCase());
  const matchedJobSkills = (job?.skills || []).filter((s) =>
    candSkillsLower.some((cs) => cs === s.toLowerCase() || cs.includes(s.toLowerCase()) || s.toLowerCase().includes(cs))
  );
  const missingJobSkills = (job?.skills || []).filter((s) => !matchedJobSkills.includes(s));

  const resumePreviewHtml = isPdf
    ? `<div class="resume-pdf-frame-wrap" style="height:50vh;"><iframe src="${r.dataUrl}" title="${esc(prof.name)} Resume PDF" class="resume-pdf-iframe"></iframe></div>`
    : isTxt
      ? `<pre class="resume-text-preview" style="max-height:50vh;">${esc(r.textContent)}</pre>`
      : `
        <div class="resume-sheet-preview">
          <div class="rsp-header">
            <div>
              <h3>${esc(prof.name)}</h3>
              <div class="rsp-headline">${esc(prof.headline)}</div>
              <div class="rsp-contact">${esc(prof.location)} &bull; ${esc(prof.email)} &bull; ${esc(prof.experience)}</div>
            </div>
            ${prof.photoUrl ? `<img src="${esc(prof.photoUrl)}" alt="${esc(prof.name)}" class="rsp-photo" />` : `<div class="avatar-circle soft">${esc(prof.initials)}</div>`}
          </div>
          <div class="rsp-section"><h4>Summary</h4><p>${esc(prof.bio)}</p></div>
          <div class="rsp-section"><h4>Skills</h4><div class="job-skills">${(prof.skills || []).map((s) => `<span class="skill-chip matched">${esc(s)}</span>`).join('')}</div></div>
          <div class="rsp-section">
            <h4>Work Experience</h4>
            ${(prof.workHistory || []).map((e) => `<div class="rsp-entry"><div class="rsp-entry-top"><strong>${esc(e.role)}</strong><span>${esc(e.period)}</span></div><div class="rsp-entry-sub">${esc(e.company)}${e.location ? ` &bull; ${esc(e.location)}` : ''}</div>${e.summary ? `<p>${esc(e.summary)}</p>` : ''}</div>`).join('') || '<p style="font-size:13px;color:#64748B;">No work history listed.</p>'}
          </div>
          <div class="rsp-section">
            <h4>Education</h4>
            ${(prof.education || []).map((ed) => `<div class="rsp-entry edu"><div class="rsp-entry-top"><strong>${esc(ed.degree)}</strong><span>${esc(ed.period)}</span></div><div class="rsp-entry-sub">${esc(ed.school)}${ed.grade ? ` &bull; ${esc(ed.grade)}` : ''}</div></div>`).join('') || '<p style="font-size:13px;color:#64748B;">No education listed.</p>'}
          </div>
        </div>
      `;

  openModal(`
    <div class="modal-header">
      <div class="cand-cell">
        <span class="avatar-circle lg ${prof.photoUrl ? 'has-photo' : 'soft'}" style="width:54px;height:54px;font-size:18px;border:2px solid #E0EEFF;">
          ${prof.photoUrl ? `<img src="${esc(prof.photoUrl)}" alt="${esc(prof.name)}" class="profile-photo-img" />` : esc(prof.initials)}
        </span>
        <div>
          <h2 id="modalTitle">${esc(prof.name)}</h2>
          <p>${esc(prof.headline)}</p>
        </div>
      </div>
      <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
    </div>

    <div class="cand-modal-tabs" role="tablist" aria-label="Candidate viewer tabs">
      <button type="button" role="tab" class="cand-tab-btn ${initialTab === 'application' ? 'active' : ''}" data-cand-tab="application">
        ${icon('briefcase', 15)} Application Details
      </button>
      <button type="button" role="tab" class="cand-tab-btn ${initialTab === 'profile' ? 'active' : ''}" data-cand-tab="profile">
        ${icon('user', 15)} Full Profile
      </button>
      <button type="button" role="tab" class="cand-tab-btn ${initialTab === 'resume' ? 'active' : ''}" data-cand-tab="resume">
        ${icon('fileText', 15)} Resume
      </button>
    </div>

    <div class="modal-body">
      <!-- TAB 1: Application Details & Hiring Decision -->
      <div id="candTabApplication" class="${initialTab === 'application' ? '' : 'hidden'}">
        <div class="emp-cand-meta-bar">
          <span class="match-badge ${cand.match >= 88 ? 'high' : ''}">${icon('sparkles', 12)} ${cand.match}% role match</span>
          <span class="pill ${getStageBadgeClass(cand.status)}">${icon(getStageBadgeIcon(cand.status), 12)} ${esc(cand.status)}</span>
          <span style="font-size:12.5px;color:#64748B;">Applied ${esc(cand.appliedDate || cand.appliedAgo)}</span>
        </div>

        <div class="cand-app-summary">
          <div><span>Applied Position</span><strong>${esc(cand.role)}${company ? ` — ${esc(company.name)}` : ''}</strong></div>
          <div><span>Location &amp; Exp.</span><strong>${esc(prof.location)} &bull; ${esc(prof.experience)}</strong></div>
          <div><span>Expected Salary</span><strong>${esc(prof.expectedSalary)}</strong></div>
          <div><span>Attached Resume</span><strong>${esc(prof.resumeName)}</strong></div>
        </div>

        ${
          cand.coverNote
            ? `
              <div class="status-callout info" style="margin-top:0;margin-bottom:16px;">
                <strong>${icon('mail', 14)} Candidate Cover Note</strong>
                <span>${esc(cand.coverNote)}</span>
              </div>
            `
            : ''
        }

        ${
          jobSkills.length > 0
            ? `
              <div class="drawer-section" style="margin-bottom:16px;">
                <h3>Job Skill Alignment (${matchedJobSkills.length}/${jobSkills.length} matched)</h3>
                <div class="job-skills">
                  ${matchedJobSkills.map((s) => `<span class="skill-chip matched">✓ ${esc(s)}</span>`).join('')}
                  ${missingJobSkills.map((s) => `<span class="skill-chip">${esc(s)}</span>`).join('')}
                </div>
              </div>
            `
            : ''
        }

        <div class="drawer-section" style="margin-bottom:16px;">
          <h3>Update Hiring Status</h3>
          <div class="emp-stage-btn-grid">
            ${RECRUITER_STAGES.map(
              (st) => `
                <button type="button" class="emp-stage-btn ${cand.status === st ? `active ${getStageBadgeClass(st)}` : ''}" data-modal-set-stage="${esc(st)}">
                  ${icon(getStageBadgeIcon(st), 14)}
                  <span>${esc(st)}</span>
                </button>
              `
            ).join('')}
          </div>
        </div>

        <div class="form-grid">
          <div class="form-field full">
            <label for="candInterviewInput">Interview Date / Time (Optional)</label>
            <input type="text" id="candInterviewInput" class="text-input" value="${esc(cand.interviewSlot || '')}" placeholder="e.g. Jan 6, 2027 • 11:00 AM IST" />
          </div>
          <div class="form-field full">
            <label for="candNoteInput">Recruiter Note / Feedback</label>
            <textarea id="candNoteInput" class="textarea-input" style="min-height:74px;" placeholder="Add interview notes, strengths, or feedback...">${esc(cand.note || '')}</textarea>
          </div>
        </div>
      </div>

      <!-- TAB 2: Full Candidate Profile -->
      <div id="candTabProfile" class="${initialTab === 'profile' ? '' : 'hidden'}">
        <div class="drawer-section">
          <h3>Professional Summary</h3>
          <p>${esc(prof.bio)}</p>
        </div>

        <div class="cand-app-summary" style="margin-bottom:18px;">
          <div><span>Email</span><strong>${esc(prof.email)}</strong></div>
          <div><span>Location</span><strong>${esc(prof.location)}</strong></div>
          <div><span>Experience</span><strong>${esc(prof.experience)}</strong></div>
          <div><span>Target Compensation</span><strong>${esc(prof.expectedSalary)}</strong></div>
        </div>

        <div class="drawer-section">
          <h3>Core Skills (${(prof.skills || []).length})</h3>
          <div class="job-skills">
            ${(prof.skills || []).map((s) => `<span class="skill-chip matched">${esc(s)}</span>`).join('')}
          </div>
        </div>

        <div class="drawer-section">
          <h3>Work Experience</h3>
          <div class="timeline-list">
            ${
              (prof.workHistory || []).length > 0
                ? prof.workHistory
                    .map(
                      (e) => `
                        <div class="timeline-item">
                          <div class="timeline-copy">
                            <strong>${esc(e.role)}</strong>
                            <div class="timeline-sub"><span>${esc(e.company)}</span>${e.location ? `<span>&bull;</span><span style="color:#64748B;font-weight:500;">${esc(e.location)}</span>` : ''}</div>
                            <span class="timeline-period">${icon('calendar', 12)} ${esc(e.period)}</span>
                            ${e.summary ? `<p class="timeline-desc">${esc(e.summary)}</p>` : ''}
                          </div>
                        </div>
                      `
                    )
                    .join('')
                : `<p style="font-size:13.5px;color:#64748B;">No work experience listed.</p>`
            }
          </div>
        </div>

        <div class="drawer-section" style="margin-bottom:0;">
          <h3>Education</h3>
          <div class="timeline-list">
            ${
              (prof.education || []).length > 0
                ? prof.education
                    .map(
                      (ed) => `
                        <div class="timeline-item edu">
                          <div class="timeline-copy">
                            <strong>${esc(ed.degree)}</strong>
                            <div class="timeline-sub"><span>${esc(ed.school)}</span>${ed.grade ? `<span class="pill blue" style="padding:2px 8px;font-size:11px;">${esc(ed.grade)}</span>` : ''}</div>
                            <span class="timeline-period">${icon('calendar', 12)} ${esc(ed.period)}</span>
                          </div>
                        </div>
                      `
                    )
                    .join('')
                : `<p style="font-size:13.5px;color:#64748B;">No education entries listed.</p>`
            }
          </div>
        </div>
      </div>

      <!-- TAB 3: Candidate Resume Preview & Download -->
      <div id="candTabResume" class="${initialTab === 'resume' ? '' : 'hidden'}">
        <div class="cand-resume-bar">
          <div class="resume-box-info">
            <span class="resume-icon">${icon('fileText', 19)}</span>
            <div>
              <strong style="font-size:14px;">${esc(prof.resumeName)}</strong>
              <div style="font-size:12px;color:#64748B;">${r?.size ? `${esc(formatFileSize(r.size))} • Uploaded ${esc(r.uploadedAt || '')}` : 'Verified candidate resume sheet'}</div>
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-primary" id="downloadCandResumeBtn">
            ${icon('download', 14)} Download Resume
          </button>
        </div>
        ${resumePreviewHtml}
      </div>
    </div>

    <div class="modal-footer">
      <button type="button" class="btn btn-outline" id="copyCandEmailBtn">
        ${icon('mail', 15)} Copy Email
      </button>
      <button type="button" class="btn btn-secondary" id="msgCandModalBtn" style="margin-right:auto;">
        ${icon('messageCircle', 15)} Message
      </button>
      <button type="button" class="btn btn-outline" id="cancelModalBtn">Close</button>
      <button type="button" class="btn btn-primary" id="saveCandReviewBtn">Save Update</button>
    </div>
  `);

  document.getElementById('appModal')?.classList.add('modal-wide');
  let chosenStatus = cand.status;

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('downloadCandResumeBtn')?.addEventListener('click', () => downloadCandidateResume(prof));
  document.getElementById('copyCandEmailBtn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(prof.email || '').catch(() => {});
    showToast(`Copied ${prof.email}`);
  });
  document.getElementById('msgCandModalBtn')?.addEventListener('click', () => {
    closeModal();
    openConversationForCandidate(cand);
  });

  // Tab switching inside Candidate Viewer
  document.querySelectorAll('[data-cand-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const targetTab = tabBtn.dataset.candTab;
      document.querySelectorAll('[data-cand-tab]').forEach((b) => b.classList.toggle('active', b.dataset.candTab === targetTab));
      document.getElementById('candTabApplication')?.classList.toggle('hidden', targetTab !== 'application');
      document.getElementById('candTabProfile')?.classList.toggle('hidden', targetTab !== 'profile');
      document.getElementById('candTabResume')?.classList.toggle('hidden', targetTab !== 'resume');
    });
  });

  document.querySelectorAll('[data-modal-set-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      chosenStatus = btn.dataset.modalSetStage;
      document.querySelectorAll('[data-modal-set-stage]').forEach((b) => {
        const st = b.dataset.modalSetStage;
        b.className = `emp-stage-btn ${st === chosenStatus ? `active ${getStageBadgeClass(st)}` : ''}`;
      });
    });
  });

  document.getElementById('saveCandReviewBtn')?.addEventListener('click', () => {
    cand.status = chosenStatus;
    const iv = document.getElementById('candInterviewInput');
    const nt = document.getElementById('candNoteInput');
    if (iv) cand.interviewSlot = iv.value.trim();
    if (nt) cand.note = nt.value.trim();
    syncApplicantToCandidate(cand, { interviewSlot: cand.interviewSlot, note: cand.note });
    persist();
    closeModal();
    renderMain();
    showToast(`Updated ${cand.name} (${cand.status})`);
  });
}

function openEditJobModal(jobId) {
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job) return;

  openModal(`
    <form id="editJobForm">
      <div class="modal-header">
        <div>
          <h2 id="modalTitle">Edit Job Posting</h2>
          <p>Changes update live on the candidate board immediately.</p>
        </div>
        <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="form-field full">
            <label for="editTitle">Role Title</label>
            <input type="text" id="editTitle" class="text-input" value="${esc(job.title)}" required />
          </div>
          <div class="form-field">
            <label for="editCategory">Category</label>
            <select id="editCategory" class="select-input" style="width:100%;">
              ${CATEGORIES.filter((c) => c !== 'All').map((c) => `<option value="${esc(c)}" ${job.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="editLocation">Location</label>
            <input type="text" id="editLocation" class="text-input" value="${esc(job.location)}" required />
          </div>
          <div class="form-field">
            <label for="editWorkMode">Work Mode</label>
            <select id="editWorkMode" class="select-input" style="width:100%;">
              ${WORK_MODES.filter((m) => m !== 'All').map((m) => `<option value="${esc(m)}" ${job.workMode === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="editExperience">Experience Level</label>
            <select id="editExperience" class="select-input" style="width:100%;">
              ${EXPERIENCE_LEVELS.filter((e) => e !== 'All').map((e) => `<option value="${esc(e)}" ${job.experience === e ? 'selected' : ''}>${esc(e)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="editSalMin">Min Salary ($k)</label>
            <input type="number" id="editSalMin" class="text-input" value="${job.salaryMin}" required />
          </div>
          <div class="form-field">
            <label for="editSalMax">Max Salary ($k)</label>
            <input type="number" id="editSalMax" class="text-input" value="${job.salaryMax}" required />
          </div>
          <div class="form-field full">
            <label for="editSkills">Skills (comma-separated)</label>
            <input type="text" id="editSkills" class="text-input" value="${esc((job.skills || []).join(', '))}" required />
          </div>
          <div class="form-field full">
            <label for="editSummary">Role Summary</label>
            <textarea id="editSummary" class="textarea-input" required>${esc(job.summary)}</textarea>
          </div>
          <div class="form-field full">
            <label for="editRequirements">Requirements (one per line)</label>
            <textarea id="editRequirements" class="textarea-input" style="min-height:86px;">${esc((job.requirements || []).join('\n'))}</textarea>
          </div>
          <div class="form-field full">
            <label for="editResponsibilities">Responsibilities (one per line)</label>
            <textarea id="editResponsibilities" class="textarea-input" style="min-height:80px;">${esc((job.responsibilities || []).join('\n'))}</textarea>
          </div>
          <div class="form-field full">
            <label for="editBenefits">Benefits &amp; Perks (comma-separated)</label>
            <input type="text" id="editBenefits" class="text-input" value="${esc((job.benefits || []).join(', '))}" />
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Changes</button>
      </div>
    </form>
  `);

  document.getElementById('appModal')?.classList.add('modal-wide');
  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('editJobForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const min = Number(document.getElementById('editSalMin').value);
    const max = Math.max(min + 5, Number(document.getElementById('editSalMax').value));
    const reqs = document.getElementById('editRequirements').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const resps = document.getElementById('editResponsibilities').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const bens = document.getElementById('editBenefits').value.split(',').map((b) => b.trim()).filter(Boolean);
    job.title = document.getElementById('editTitle').value.trim();
    job.category = document.getElementById('editCategory').value;
    job.location = document.getElementById('editLocation').value.trim();
    job.workMode = document.getElementById('editWorkMode').value;
    job.experience = document.getElementById('editExperience').value;
    job.salaryMin = min;
    job.salaryMax = max;
    job.salaryLabel = `$${min}k – $${max}k`;
    job.skills = document.getElementById('editSkills').value.split(',').map((s) => s.trim()).filter(Boolean);
    job.summary = document.getElementById('editSummary').value.trim();
    if (reqs.length) job.requirements = reqs;
    if (resps.length) job.responsibilities = resps;
    if (bens.length) job.benefits = bens;
    persist();
    closeModal();
    renderMain();
    showToast(`Updated "${job.title}"`);
  });
}

function renderRecruiterView() {
  const openJobsCount = state.jobs.filter((j) => !j.paused).length;
  const pausedJobsCount = state.jobs.filter((j) => j.paused).length;
  const totalApplicants = state.recruiterApplicants.length;
  const countByStage = (st) => state.recruiterApplicants.filter((a) => a.status === st).length;
  const appliedCount = countByStage('Applied');
  const shortlistedCount = countByStage('Shortlisted');
  const selectedCount = countByStage('Selected');
  const rejectedCount = countByStage('Rejected');
  const pct = (n) => (totalApplicants > 0 ? Math.round((n / totalApplicants) * 100) : 0);

  const candQuery = ui.empCandSearch.trim().toLowerCase();
  const filteredApplicants = state.recruiterApplicants.filter((a) => {
    if (ui.recruiterStageFilter !== 'All' && a.status !== ui.recruiterStageFilter) return false;
    if (ui.empJobFilter !== 'All' && a.jobId !== ui.empJobFilter) return false;
    if (candQuery) {
      const hay = `${a.name} ${a.role} ${a.location} ${a.email || ''} ${(a.skills || []).join(' ')}`.toLowerCase();
      if (!hay.includes(candQuery)) return false;
    }
    return true;
  });

  const jobQuery = ui.empJobSearch.trim().toLowerCase();
  const filteredJobs = state.jobs.filter((job) => {
    if (!jobQuery) return true;
    const co = getCompany(job.companyId);
    return `${job.title} ${co.name} ${job.category} ${job.location} ${job.workMode}`.toLowerCase().includes(jobQuery);
  });

  const employerLabel = state.authUser?.companyName || 'JOBORA Hiring Hub';

  return `
    <div class="page-header">
      <div class="container page-header-inner">
        <div>
          <div class="page-eyebrow">${icon('building', 12)} ${esc(employerLabel)}</div>
          <h1>Employer Dashboard</h1>
          <p>Publish roles, edit active postings, and manage candidates across your hiring funnel.</p>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline" data-nav="search">
            ${icon('search', 16)} Browse Board
          </button>
          <button type="button" class="btn btn-primary" id="openPostJobBtn">
            ${icon('plus', 17)} Post a New Job
          </button>
        </div>
      </div>
    </div>

    <section class="container">
      <!-- Employer KPI Strip -->
      <div class="dash-kpi-grid" style="margin-bottom:20px;">
        <div class="dash-kpi-card" style="cursor:default;">
          <span class="dash-kpi-icon blue">${icon('briefcase', 19)}</span>
          <div class="dash-kpi-copy">
            <strong>${openJobsCount}</strong>
            <span>Active Postings${pausedJobsCount ? ` (${pausedJobsCount} paused)` : ''}</span>
          </div>
        </div>
        <button type="button" class="dash-kpi-card" data-recruiter-stage="All">
          <span class="dash-kpi-icon sky">${icon('users', 19)}</span>
          <div class="dash-kpi-copy">
            <strong>${totalApplicants}</strong>
            <span>Total Applicants</span>
          </div>
        </button>
        <button type="button" class="dash-kpi-card" data-recruiter-stage="Shortlisted">
          <span class="dash-kpi-icon amber-kpi">${icon('sparkles', 19)}</span>
          <div class="dash-kpi-copy">
            <strong>${shortlistedCount}</strong>
            <span>Shortlisted</span>
          </div>
        </button>
        <button type="button" class="dash-kpi-card" data-recruiter-stage="Selected">
          <span class="dash-kpi-icon emerald">${icon('award', 19)}</span>
          <div class="dash-kpi-copy">
            <strong>${selectedCount}</strong>
            <span>Selected</span>
          </div>
        </button>
      </div>

      <!-- Visual Hiring Funnel Distribution -->
      <div class="panel-card emp-funnel-card">
        <div class="emp-funnel-head">
          <strong>Hiring Funnel Overview</strong>
          <span>${totalApplicants} total candidates in pipeline</span>
        </div>
        <div class="emp-funnel-bar" aria-label="Applicant stage distribution">
          <span class="seg-applied" style="width:${pct(appliedCount)}%" title="Applied: ${appliedCount}"></span>
          <span class="seg-shortlisted" style="width:${pct(shortlistedCount)}%" title="Shortlisted: ${shortlistedCount}"></span>
          <span class="seg-selected" style="width:${pct(selectedCount)}%" title="Selected: ${selectedCount}"></span>
          <span class="seg-rejected" style="width:${pct(rejectedCount)}%" title="Rejected: ${rejectedCount}"></span>
        </div>
        <div class="emp-funnel-legend">
          <span><i class="dot-applied"></i>Applied: <strong>${appliedCount}</strong> (${pct(appliedCount)}%)</span>
          <span><i class="dot-shortlisted"></i>Shortlisted: <strong>${shortlistedCount}</strong> (${pct(shortlistedCount)}%)</span>
          <span><i class="dot-selected"></i>Selected: <strong>${selectedCount}</strong> (${pct(selectedCount)}%)</span>
          <span><i class="dot-rejected"></i>Rejected: <strong>${rejectedCount}</strong> (${pct(rejectedCount)}%)</span>
        </div>
      </div>

      <!-- Upcoming Interviews Panel -->
      <div class="panel-card" id="empInterviewsPanel">
        <div class="panel-header">
          <div>
            <h2>${icon('calendar', 17)} Upcoming Interviews (${(state.interviews || []).length})</h2>
            <p class="cand-sub" style="margin-top:2px;">Manage scheduled dates, times, video links, and in-person meeting rooms.</p>
          </div>
          <button type="button" class="btn btn-sm btn-secondary" id="empNewInterviewBtn">
            ${icon('plus', 14)} Schedule Interview
          </button>
        </div>
        <div class="iv-panel-list">
          ${
            (state.interviews || []).length > 0
              ? state.interviews
                  .map((iv) => {
                    const badge = getDateBadgeParts(iv.date);
                    const isUrl = /^https?:\/\//i.test(iv.locationOrLink || '');
                    return `
                      <div class="iv-detail-card">
                        <div class="iv-date-badge">
                          <span>${esc(badge.mon)}</span>
                          <strong>${esc(badge.day)}</strong>
                        </div>
                        <div class="iv-detail-body">
                          <div class="iv-detail-top">
                            <strong>${esc(iv.candidateName)} — ${esc(iv.role)}</strong>
                            <span class="pill blue" style="font-size:11px;padding:2px 9px;">${icon(getMeetingIcon(iv.mode), 11)} ${esc(iv.mode)}</span>
                          </div>
                          <div class="iv-detail-time">${icon('clock', 13)} ${esc(formatInterviewDisplay(iv))}</div>
                          <div class="iv-detail-meta">
                            <span><strong>Panel:</strong> ${esc(iv.interviewer)}</span>
                            <span>&bull;</span>
                            <span>${esc(iv.locationOrLink)}</span>
                          </div>
                          ${iv.notes ? `<p class="iv-detail-notes">${esc(iv.notes)}</p>` : ''}
                        </div>
                        <div class="iv-detail-actions">
                          ${isUrl ? `<button type="button" class="btn btn-sm btn-outline" data-copy-iv-link="${esc(iv.locationOrLink)}">Copy Link</button>` : ''}
                          <button type="button" class="btn btn-sm btn-secondary" data-download-ics="${esc(iv.id)}">${icon('download', 13)} .ics</button>
                          <button type="button" class="btn btn-sm btn-outline" data-reschedule-iv="${esc(iv.id)}">Reschedule</button>
                          <button type="button" class="btn btn-sm btn-danger-ghost" data-cancel-iv="${esc(iv.id)}" aria-label="Cancel interview with ${esc(iv.candidateName)}">${icon('trash', 14)}</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
              : `<div style="padding:28px;text-align:center;color:#64748B;font-size:13.5px;">No interviews scheduled yet. Click <strong>+ Schedule Interview</strong> to invite a candidate.</div>`
          }
        </div>
      </div>

      <!-- Applicant Management Panel -->
      <div class="panel-card" id="empApplicantsPanel">
        <div class="panel-header">
          <div>
            <h2>Applicant Management (${filteredApplicants.length})</h2>
            <p class="cand-sub" style="margin-top:2px;">Search candidates, filter by job posting, review profiles, and update statuses.</p>
          </div>
          <div class="tabs-bar" style="margin-bottom:0;">
            ${['All', ...RECRUITER_STAGES]
              .map(
                (stage) => `
                  <button type="button" class="tab-btn ${ui.recruiterStageFilter === stage ? 'active' : ''}" style="padding:6px 12px;font-size:12.5px;" data-recruiter-stage="${esc(stage)}">
                    ${esc(stage)} <span class="tab-count">${stage === 'All' ? totalApplicants : countByStage(stage)}</span>
                  </button>
                `
              )
              .join('')}
          </div>
        </div>

        <div class="emp-filter-strip">
          <div class="saved-search-wrap" style="max-width:320px;">
            ${icon('search', 15)}
            <input type="text" id="empCandSearch" placeholder="Search candidate, skill, or city…" value="${esc(ui.empCandSearch)}" autocomplete="off" />
          </div>
          <select id="empJobFilterSel" class="select-input" aria-label="Filter applicants by job">
            <option value="All">All job postings</option>
            ${state.jobs.map((j) => `<option value="${esc(j.id)}" ${ui.empJobFilter === j.id ? 'selected' : ''}>${esc(j.title)}</option>`).join('')}
          </select>
          ${ui.empJobFilter !== 'All' || ui.empCandSearch ? `<button type="button" class="link-btn" id="empClearCandFilterBtn">Reset</button>` : ''}
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Candidate</th>
                <th>Applied Role</th>
                <th>Match</th>
                <th>Experience</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredApplicants.length > 0
                  ? filteredApplicants
                      .map(
                        (cand) => `
                          <tr>
                            <td>
                              <div class="cand-cell" style="cursor:pointer;" data-review-cand="${esc(cand.id)}">
                                <span class="avatar-circle soft">${esc(cand.initials)}</span>
                                <div>
                                  <strong>${esc(cand.name)}</strong>
                                  <div class="cand-sub">${esc(cand.location)} &bull; ${esc(cand.appliedAgo)}</div>
                                </div>
                              </div>
                            </td>
                            <td>
                              <strong>${esc(cand.role)}</strong>
                              <div class="cand-sub">${esc((cand.skills || []).slice(0, 2).join(', '))}</div>
                            </td>
                            <td><span class="match-badge ${cand.match >= 88 ? 'high' : ''}">${cand.match}%</span></td>
                            <td>${esc(cand.experience)}</td>
                            <td>
                              <select class="status-select" data-cand-status="${esc(cand.id)}" aria-label="Update status for ${esc(cand.name)}">
                                ${RECRUITER_STAGES.map((st) => `<option value="${esc(st)}" ${cand.status === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
                              </select>
                            </td>
                            <td>
                              <div style="display:flex;gap:5px;flex-wrap:nowrap;">
                                <button type="button" class="btn btn-sm btn-primary" data-schedule-cand="${esc(cand.id)}" title="Schedule interview">${icon('calendar', 13)}</button>
                                <button type="button" class="btn btn-sm btn-secondary" data-review-cand="${esc(cand.id)}" data-open-tab="application">Details</button>
                                <button type="button" class="btn btn-sm btn-outline" data-review-cand="${esc(cand.id)}" data-open-tab="profile">Profile</button>
                                <button type="button" class="btn btn-sm btn-outline" data-review-cand="${esc(cand.id)}" data-open-tab="resume">Resume</button>
                              </div>
                            </td>
                          </tr>
                        `
                      )
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;color:#64748B;padding:32px;">No applicants match your current filter.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- Job Postings Management Panel -->
      <div class="panel-card">
        <div class="panel-header">
          <div>
            <h2>Manage Job Postings (${filteredJobs.length})</h2>
            <p class="cand-sub" style="margin-top:2px;">Edit, pause/reopen, preview, or delete published job listings.</p>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <div class="saved-search-wrap" style="padding:6px 11px;min-width:200px;">
              ${icon('search', 14)}
              <input type="text" id="empJobSearch" placeholder="Search postings…" value="${esc(ui.empJobSearch)}" autocomplete="off" />
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="openPostJobBtnSecondary">${icon('plus', 14)} Post Role</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Role Title</th>
                <th>Company</th>
                <th>Salary</th>
                <th>Status</th>
                <th>Applicants</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filteredJobs
                .map((job) => {
                  const company = getCompany(job.companyId);
                  const pipelineCount = state.recruiterApplicants.filter((a) => a.jobId === job.id).length;
                  return `
                    <tr class="${job.paused ? 'job-row-paused' : ''}">
                      <td><strong>${esc(job.title)}</strong><div class="cand-sub">${esc(job.category)} &bull; ${esc(job.workMode)} &bull; ${esc(job.experience)}</div></td>
                      <td>${esc(company.name)}</td>
                      <td>${esc(job.salaryLabel)}</td>
                      <td>
                        <span class="pill ${job.paused ? 'amber' : 'emerald'}">${job.paused ? 'Paused' : 'Open'}</span>
                      </td>
                      <td>
                        <button type="button" class="link-btn" data-filter-emp-job="${esc(job.id)}" style="padding:0;">
                          ${job.applicantsCount} total${pipelineCount > 0 ? ` (${pipelineCount} active)` : ''}
                        </button>
                      </td>
                      <td>
                        <div style="display:flex;gap:5px;flex-wrap:nowrap;">
                          <button type="button" class="btn btn-sm btn-outline" data-edit-job="${esc(job.id)}" title="Edit posting" aria-label="Edit ${esc(job.title)}">${icon('edit', 14)}</button>
                          <button type="button" class="btn btn-sm btn-outline" data-toggle-job-pause="${esc(job.id)}" title="${job.paused ? 'Reopen posting' : 'Pause posting'}" aria-label="${job.paused ? 'Reopen' : 'Pause'} ${esc(job.title)}">${icon(job.paused ? 'play' : 'pause', 14)}</button>
                          <button type="button" class="btn btn-sm btn-outline" data-open-job="${esc(job.id)}">Preview</button>
                          <button type="button" class="btn btn-sm btn-danger-ghost" data-delete-job="${esc(job.id)}" aria-label="Remove ${esc(job.title)}">${icon('trash', 15)}</button>
                        </div>
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

function renderProfileView() {
  const p = state.profile;
  const completeness = getProfileCompleteness();
  const workHistory = p.workHistory || [];
  const education = p.education || [];
  const achievements = p.achievements || [];
  const suggestedSkills = ['Python', 'AWS', 'Docker', 'Next.js', 'UX Research', 'Tailwind CSS', 'PostgreSQL', 'Agile']
    .filter((sk) => !(p.skills || []).some((cur) => cur.toLowerCase() === sk.toLowerCase()))
    .slice(0, 6);

  return `
    <div class="page-header">
      <div class="container page-header-inner">
        <div>
          <div class="page-eyebrow">Your Talent Identity</div>
          <h1>Job Seeker Profile</h1>
          <p>Keep your photo, experience, education, and skills updated to unlock higher match scores.</p>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span class="pill blue">${icon('sparkles', 13)} ${completeness}% complete</span>
          ${p.openToWork ? `<span class="pill emerald">${icon('checkCircle', 14)} Open to Work</span>` : `<span class="pill">Not actively looking</span>`}
        </div>
      </div>
    </div>

    <section class="container">
      <div class="profile-layout">
        <!-- Left Identity & Photo Card -->
        <aside class="profile-summary-card">
          <div class="profile-cover"></div>
          <div class="profile-summary-body">
            <div class="profile-avatar-wrap">
              <div class="avatar-circle lg ${p.photoUrl ? 'has-photo' : ''}">
                ${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="${esc(p.name)} profile photo" class="profile-photo-img" />` : esc(getInitials(p.name))}
              </div>
              <label class="profile-photo-trigger" title="Upload profile photo" aria-label="Upload profile photo">
                ${icon('camera', 14)}
                <input type="file" id="profilePhotoInput" accept="image/png,image/jpeg,image/webp" class="hidden" />
              </label>
            </div>

            <div class="profile-photo-actions">
              <label class="btn btn-sm btn-secondary" style="cursor:pointer;">
                ${icon('camera', 14)} ${p.photoUrl ? 'Change Photo' : 'Upload Photo'}
                <input type="file" id="profilePhotoInputBtn" accept="image/png,image/jpeg,image/webp" class="hidden" />
              </label>
              ${p.photoUrl ? `<button type="button" class="btn btn-sm btn-danger-ghost" id="removePhotoBtn">Remove</button>` : ''}
            </div>

            <h2 style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:14px;">
              <span>${esc(p.name)}</span>
              ${state.authUser?.verified ? `<span class="pill emerald" style="font-size:11px;padding:3px 9px;" title="Verified via ${esc(state.authUser.verifiedChannel || 'email')}">${icon('shield', 12)} Verified</span>` : ''}
            </h2>
            <p class="profile-headline">${esc(p.headline)}</p>

            <div class="profile-mini-stats profile-mini-stats-4">
              <div><strong>${(p.skills || []).length}</strong><span>Skills</span></div>
              <div><strong>${workHistory.length}</strong><span>Roles</span></div>
              <div><strong>${education.length}</strong><span>Degrees</span></div>
              <div><strong>${achievements.length}</strong><span>Awards</span></div>
            </div>

            <div class="profile-info-list">
              <div>${icon('mapPin', 15)} <span>${esc(p.location)}</span></div>
              <div>${icon('mail', 15)} <span>${esc(p.email)}</span></div>
              <div>${icon('briefcase', 15)} <span>${esc(p.experience)} experience</span></div>
              <div>${icon('dollar', 15)} <span>Target: ${esc(p.expectedSalary)}</span></div>
              <div>${icon('fileText', 15)} <span>${esc(p.resumeName)}</span></div>
            </div>
          </div>
        </aside>

        <!-- Right Editable Profile Sections Stack -->
        <div class="profile-main-stack">
          <!-- Basic Info, Bio & Resume Card -->
          <form class="profile-form-card" id="profileForm">
            <div class="profile-section-head">
              <div class="profile-section-title">
                <span class="profile-section-icon">${icon('user', 18)}</span>
                <div>
                  <h3>Personal Details &amp; Summary</h3>
                  <span>Shown to verified employers when you apply</span>
                </div>
              </div>
              <button type="submit" class="btn btn-sm btn-primary">Save Changes</button>
            </div>

            <div class="toggle-row">
              <div>
                <strong>Open to new opportunities</strong>
                <span>Let verified recruiters know you’re open to interviews.</span>
              </div>
              <label class="switch" aria-label="Toggle open to work">
                <input type="checkbox" id="profOpenToWork" ${p.openToWork ? 'checked' : ''} />
                <span class="switch-slider"></span>
              </label>
            </div>

            <div class="form-grid">
              <div class="form-field">
                <label for="profName">Full Name</label>
                <input type="text" id="profName" class="text-input" value="${esc(p.name)}" required />
              </div>
              <div class="form-field">
                <label for="profEmail">Email Address</label>
                <input type="email" id="profEmail" class="text-input" value="${esc(p.email)}" required />
              </div>
              <div class="form-field full">
                <label for="profHeadline">Professional Headline</label>
                <input type="text" id="profHeadline" class="text-input" value="${esc(p.headline)}" />
              </div>
              <div class="form-field">
                <label for="profLocation">Preferred Location</label>
                <input type="text" id="profLocation" class="text-input" value="${esc(p.location)}" />
              </div>
              <div class="form-field">
                <label for="profExperience">Total Experience</label>
                <input type="text" id="profExperience" class="text-input" value="${esc(p.experience)}" />
              </div>
              <div class="form-field full">
                <label for="profSalary">Expected Salary Range</label>
                <input type="text" id="profSalary" class="text-input" value="${esc(p.expectedSalary)}" />
              </div>
              <div class="form-field full">
                <label for="profBio">About / Bio</label>
                <textarea id="profBio" class="textarea-input">${esc(p.bio)}</textarea>
              </div>
              <div class="form-field full">
                <label>Resume / CV</label>
                <div class="resume-center" id="resumeDropzone">
                  <div class="resume-center-top">
                    <div class="resume-box-info">
                      <span class="resume-icon lg">${icon('fileText', 22)}</span>
                      <div>
                        <strong id="profileResumeLabel" style="font-size:15px;color:#0B1B3B;">${esc(p.resumeName)}</strong>
                        <div class="resume-meta-line">
                          ${
                            p.resume?.size
                              ? `<span>${esc(formatFileSize(p.resume.size))}</span><span>&bull;</span><span>Updated ${esc(p.resume.uploadedAt || 'recently')}</span><span>&bull;</span><span class="pill emerald" style="padding:2px 8px;font-size:10.5px;">Custom Upload</span>`
                              : `<span>Built from your live profile</span><span>&bull;</span><span>Ready for One-Click Apply</span>`
                          }
                        </div>
                      </div>
                    </div>
                    <div class="resume-action-row">
                      <button type="button" class="btn btn-sm btn-secondary" id="previewResumeBtn">
                        ${icon('eye', 14)} Preview
                      </button>
                      <button type="button" class="btn btn-sm btn-outline" id="downloadResumeBtn">
                        ${icon('download', 14)} Download
                      </button>
                      <label class="btn btn-sm btn-primary" style="cursor:pointer;">
                        ${icon('upload', 14)} ${p.resume?.dataUrl ? 'Replace' : 'Upload'}
                        <input type="file" id="profileResumeInput" accept=".pdf,.doc,.docx,.txt" class="hidden" />
                      </label>
                      ${
                        p.resume?.dataUrl
                          ? `<button type="button" class="btn btn-sm btn-danger-ghost" id="removeResumeBtn" title="Reset to default profile resume" aria-label="Remove uploaded resume">${icon('trash', 15)}</button>`
                          : ''
                      }
                    </div>
                  </div>
                  <div class="resume-drop-hint">
                    ${icon('upload', 13)}
                    <span>Drag &amp; drop a new <strong>PDF, DOC, DOCX, or TXT</strong> file here (max 3 MB) to upload or replace instantly.</span>
                  </div>
                </div>
              </div>
            </div>
          </form>

          <!-- Skills Card -->
          <section class="profile-section-card">
            <div class="profile-section-head">
              <div class="profile-section-title">
                <span class="profile-section-icon">${icon('sparkles', 18)}</span>
                <div>
                  <h3>Skills &amp; Expertise</h3>
                  <span>Powers real-time job match percentages across JOBORA</span>
                </div>
              </div>
              <span class="pill blue">${(p.skills || []).length} added</span>
            </div>

            <div class="skills-editor" id="skillsEditor">
              ${(p.skills || [])
                .map(
                  (s) => `
                    <span class="skill-removable">
                      ${esc(s)}
                      <button type="button" data-remove-skill="${esc(s)}" aria-label="Remove ${esc(s)}">${icon('x', 13)}</button>
                    </span>
                  `
                )
                .join('')}
            </div>

            <div class="inline-add">
              <input type="text" id="newSkillInput" class="text-input" placeholder="Add a skill (e.g. Python, Next.js, AWS)" />
              <button type="button" class="btn btn-primary" id="addSkillBtn">Add Skill</button>
            </div>

            ${
              suggestedSkills.length > 0
                ? `
                  <div class="suggested-skills-row">
                    <span class="suggested-label">Suggested:</span>
                    ${suggestedSkills
                      .map((sk) => `<button type="button" class="quick-chip" data-suggest-skill="${esc(sk)}">+ ${esc(sk)}</button>`)
                      .join('')}
                  </div>
                `
                : ''
            }
          </section>

          <!-- Work Experience Timeline Card -->
          <section class="profile-section-card">
            <div class="profile-section-head">
              <div class="profile-section-title">
                <span class="profile-section-icon">${icon('briefcase', 18)}</span>
                <div>
                  <h3>Work Experience</h3>
                  <span>Highlight your roles, internships, and key impact</span>
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-secondary" id="addExperienceBtn">${icon('plus', 14)} Add Experience</button>
            </div>

            <div class="timeline-list">
              ${
                workHistory.length > 0
                  ? workHistory
                      .map(
                        (exp) => `
                          <article class="timeline-item">
                            <div class="timeline-copy">
                              <strong>${esc(exp.role)}</strong>
                              <div class="timeline-sub">
                                <span>${esc(exp.company)}</span>
                                ${exp.location ? `<span>&bull;</span><span style="color:#64748B;font-weight:500;">${esc(exp.location)}</span>` : ''}
                              </div>
                              <span class="timeline-period">${icon('calendar', 12)} ${esc(exp.period)}</span>
                              ${exp.summary ? `<p class="timeline-desc">${esc(exp.summary)}</p>` : ''}
                            </div>
                            <button type="button" class="btn btn-sm btn-danger-ghost" data-delete-exp="${esc(exp.id)}" aria-label="Remove ${esc(exp.role)}">
                              ${icon('trash', 15)}
                            </button>
                          </article>
                        `
                      )
                      .join('')
                  : `<p style="color:#64748B;font-size:13.5px;">No experience added yet. Add an internship, freelance project, or full-time role.</p>`
              }
            </div>
          </section>

          <!-- Education Timeline Card -->
          <section class="profile-section-card">
            <div class="profile-section-head">
              <div class="profile-section-title">
                <span class="profile-section-icon">${icon('graduationCap', 18)}</span>
                <div>
                  <h3>Education</h3>
                  <span>Degrees, certifications, and academic achievements</span>
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-secondary" id="addEducationBtn">${icon('plus', 14)} Add Education</button>
            </div>

            <div class="timeline-list">
              ${
                education.length > 0
                  ? education
                      .map(
                        (edu) => `
                          <article class="timeline-item edu">
                            <div class="timeline-copy">
                              <strong>${esc(edu.degree)}</strong>
                              <div class="timeline-sub">
                                <span>${esc(edu.school)}</span>
                                ${edu.grade ? `<span class="pill blue" style="padding:2px 8px;font-size:11px;">${esc(edu.grade)}</span>` : ''}
                              </div>
                              <span class="timeline-period">${icon('calendar', 12)} ${esc(edu.period)}</span>
                              ${edu.notes ? `<p class="timeline-desc">${esc(edu.notes)}</p>` : ''}
                            </div>
                            <button type="button" class="btn btn-sm btn-danger-ghost" data-delete-edu="${esc(edu.id)}" aria-label="Remove ${esc(edu.degree)}">
                              ${icon('trash', 15)}
                            </button>
                          </article>
                        `
                      )
                      .join('')
                  : `<p style="color:#64748B;font-size:13.5px;">No education entries added yet. Click "+ Add Education" to showcase your degree.</p>`
              }
            </div>
          </section>

          <!-- Achievements & Certifications Card -->
          <section class="profile-section-card" id="achievementsSection">
            <div class="profile-section-head">
              <div class="profile-section-title">
                <span class="profile-section-icon ach-icon-head">${icon('award', 18)}</span>
                <div>
                  <h3>Achievements &amp; Certifications</h3>
                  <span>Highlight awards, hackathons, honors, and verified credentials</span>
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-secondary" id="addAchievementBtn">${icon('plus', 14)} Add Achievement</button>
            </div>

            <div class="ach-grid">
              ${
                achievements.length > 0
                  ? achievements
                      .map((ach) => {
                        const badgeCls =
                          ach.category === 'Certification'
                            ? 'emerald'
                            : ach.category === 'Hackathon'
                              ? 'indigo'
                              : ach.category === 'Honor'
                                ? 'amber'
                                : 'blue';
                        return `
                          <article class="ach-card">
                            <div class="ach-card-top">
                              <span class="ach-trophy ${badgeCls}">${icon(ach.category === 'Certification' ? 'shield' : 'award', 17)}</span>
                              <div class="ach-badges">
                                <span class="pill ${badgeCls}" style="font-size:11px;padding:3px 9px;">${esc(ach.category || 'Award')}</span>
                                <button type="button" class="btn btn-sm btn-danger-ghost" data-delete-ach="${esc(ach.id)}" aria-label="Remove ${esc(ach.title)}" style="padding:4px 6px;">
                                  ${icon('trash', 14)}
                                </button>
                              </div>
                            </div>
                            <h4 class="ach-title">${esc(ach.title)}</h4>
                            <div class="ach-meta">
                              <span>${esc(ach.issuer)}</span>
                              ${ach.year ? `<span>&bull;</span><strong>${esc(ach.year)}</strong>` : ''}
                            </div>
                            ${ach.description ? `<p class="ach-desc">${esc(ach.description)}</p>` : ''}
                            ${
                              ach.link
                                ? `<a href="${esc(ach.link)}" target="_blank" rel="noopener noreferrer" class="ach-link">${icon('external', 12)} View Credential</a>`
                                : ''
                            }
                          </article>
                        `;
                      })
                      .join('')
                  : `<p style="color:#64748B;font-size:13.5px;grid-column:1 / -1;">No achievements added yet. Showcase hackathons, certifications, awards, or leadership milestones!</p>`
              }
            </div>
          </section>
        </div>
      </div>
    </section>
  `;
}

// ============================================================================
// Resume Upload, Preview, Download & Replacement Center
// ============================================================================

function formatFileSize(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildResumeDocumentHtml(p) {
  const skillsHtml = (p.skills || [])
    .map((s) => `<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#EFF6FF;color:#1D4ED8;font-size:12px;font-weight:600;margin:0 6px 6px 0;border:1px solid #BFDBFE;">${esc(s)}</span>`)
    .join('');

  const expHtml = (p.workHistory || [])
    .map(
      (e) => `
        <div style="margin-bottom:14px;padding-left:12px;border-left:3px solid #2563EB;">
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
            <strong style="font-size:14.5px;color:#0B1B3B;">${esc(e.role)}</strong>
            <span style="font-size:12px;color:#64748B;font-weight:600;">${esc(e.period)}</span>
          </div>
          <div style="font-size:13px;color:#1D4ED8;font-weight:600;margin:2px 0 4px;">${esc(e.company)}${e.location ? ` &bull; ${esc(e.location)}` : ''}</div>
          ${e.summary ? `<p style="margin:0;font-size:13px;color:#334155;line-height:1.5;">${esc(e.summary)}</p>` : ''}
        </div>
      `
    )
    .join('');

  const eduHtml = (p.education || [])
    .map(
      (ed) => `
        <div style="margin-bottom:12px;padding-left:12px;border-left:3px solid #0EA5E9;">
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
            <strong style="font-size:14px;color:#0B1B3B;">${esc(ed.degree)}</strong>
            <span style="font-size:12px;color:#64748B;font-weight:600;">${esc(ed.period)}</span>
          </div>
          <div style="font-size:13px;color:#0369A1;font-weight:600;margin:2px 0;">${esc(ed.school)}${ed.grade ? ` &bull; ${esc(ed.grade)}` : ''}</div>
          ${ed.notes ? `<p style="margin:3px 0 0;font-size:12.5px;color:#475569;">${esc(ed.notes)}</p>` : ''}
        </div>
      `
    )
    .join('');

  const achHtml = (p.achievements || [])
    .map(
      (a) => `
        <div style="margin-bottom:10px;padding-left:12px;border-left:3px solid #D97706;">
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
            <strong style="font-size:13.5px;color:#0B1B3B;">${esc(a.title)}</strong>
            <span style="font-size:12px;color:#64748B;font-weight:600;">${esc(a.year || '')}</span>
          </div>
          <div style="font-size:12.5px;color:#B45309;font-weight:600;">${esc(a.category || 'Award')} &bull; ${esc(a.issuer || '')}</div>
          ${a.description ? `<p style="margin:2px 0 0;font-size:12.5px;color:#475569;">${esc(a.description)}</p>` : ''}
        </div>
      `
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>${esc(p.name)} — Resume</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0B1B3B; margin: 0; padding: 32px; background: #F8FAFC; }
  .sheet { max-width: 760px; margin: 0 auto; background: #fff; padding: 36px 40px; border-radius: 12px; box-shadow: 0 8px 28px rgba(11,27,59,0.08); }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; color: #1D4ED8; border-bottom: 1.5px solid #E2E8F0; padding-bottom: 5px; margin: 22px 0 12px; }
  @media print { body { background: #fff; padding: 0; } .sheet { box-shadow: none; border-radius: 0; padding: 18px; } }
</style></head>
<body><div class="sheet">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #1D4ED8;padding-bottom:16px;">
    <div>
      <h1 style="margin:0;font-size:28px;letter-spacing:-0.02em;">${esc(p.name)}</h1>
      <div style="font-size:15px;color:#2563EB;font-weight:600;margin-top:4px;">${esc(p.headline)}</div>
      <div style="font-size:12.5px;color:#64748B;margin-top:8px;">${esc(p.location)} &bull; ${esc(p.email)} &bull; Experience: ${esc(p.experience)}</div>
    </div>
    ${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="${esc(p.name)}" style="width:68px;height:68px;border-radius:50%;object-fit:cover;border:3px solid #E0EEFF;" />` : ''}
  </div>
  <h2>Professional Summary</h2>
  <p style="font-size:13.5px;line-height:1.65;color:#334155;margin:0;">${esc(p.bio)}</p>
  <h2>Core Skills</h2>
  <div>${skillsHtml || '<span style="color:#64748B;font-size:13px;">No skills added</span>'}</div>
  <h2>Work Experience</h2>
  ${expHtml || '<p style="color:#64748B;font-size:13px;">No experience added</p>'}
  <h2>Education</h2>
  ${eduHtml || '<p style="color:#64748B;font-size:13px;">No education added</p>'}
  ${achHtml ? `<h2>Achievements &amp; Certifications</h2>${achHtml}` : ''}
</div></body></html>`;
}

function saveUploadedResumeFile(file) {
  if (!file) return;
  const allowedExt = /\.(pdf|doc|docx|txt)$/i;
  if (!allowedExt.test(file.name)) {
    showToast('Please upload a PDF, DOC, DOCX, or TXT file.', 'error');
    return;
  }
  if (file.size > 3 * 1024 * 1024) {
    showToast('Resume file must be under 3 MB.', 'error');
    return;
  }

  const reader = new FileReader();
  const isText = /\.txt$/i.test(file.name);
  const replaced = Boolean(state.profile.resume?.dataUrl);

  reader.onload = () => {
    const today = new Date().toISOString().slice(0, 10);
    state.profile.resumeName = file.name;
    state.profile.resume = {
      name: file.name,
      type: file.type || (isText ? 'text/plain' : 'application/octet-stream'),
      size: file.size,
      uploadedAt: today,
      dataUrl: isText ? '' : String(reader.result || ''),
      textContent: isText ? String(reader.result || '') : '',
    };
    persist();
    renderMain();
    addNotification(`${replaced ? 'Replaced' : 'Uploaded'} resume: ${file.name}`, 'info');
    showToast(`${replaced ? 'Resume replaced' : 'Resume uploaded'}: ${file.name}`);
  };

  if (isText) {
    reader.readAsText(file);
  } else {
    reader.readAsDataURL(file);
  }
}

function downloadActiveResume() {
  const p = state.profile;
  const r = p.resume;

  if (r?.dataUrl) {
    const a = document.createElement('a');
    a.href = r.dataUrl;
    a.download = r.name || p.resumeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`Downloading ${r.name || p.resumeName}`);
    return;
  }

  if (r?.textContent) {
    const blob = new Blob([r.textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = r.name || 'resume.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Downloading ${r.name}`);
    return;
  }

  // Fallback: export polished printable HTML resume built from live profile
  const html = buildResumeDocumentHtml(p);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeName = (p.name || 'JOBORA_Candidate').replace(/[^a-z0-9]+/gi, '_');
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}_Resume.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Downloaded formatted JOBORA resume (open & Print to PDF)');
}

function openResumePreviewModal() {
  const p = state.profile;
  const r = p.resume;
  const isPdf = r?.dataUrl && (/\.pdf$/i.test(r.name || '') || r.type === 'application/pdf');
  const isTxt = Boolean(r?.textContent);

  let bodyHtml = '';
  if (isPdf) {
    bodyHtml = `
      <div class="resume-pdf-frame-wrap">
        <iframe src="${r.dataUrl}" title="Resume PDF preview" class="resume-pdf-iframe"></iframe>
      </div>
    `;
  } else if (isTxt) {
    bodyHtml = `<pre class="resume-text-preview">${esc(r.textContent)}</pre>`;
  } else {
    bodyHtml = `
      ${
        r?.dataUrl
          ? `<div class="resume-docx-note">${icon('fileText', 15)} <span>Previewing live profile sheet for <strong>${esc(r.name)}</strong> (${esc(formatFileSize(r.size))}). Click <strong>Download</strong> to open the original Word file.</span></div>`
          : ''
      }
      <div class="resume-sheet-preview">
        <div class="rsp-header">
          <div>
            <h3>${esc(p.name)}</h3>
            <div class="rsp-headline">${esc(p.headline)}</div>
            <div class="rsp-contact">${esc(p.location)} &bull; ${esc(p.email)} &bull; ${esc(p.experience)}</div>
          </div>
          ${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="${esc(p.name)}" class="rsp-photo" />` : `<div class="avatar-circle">${esc(getInitials(p.name))}</div>`}
        </div>

        <div class="rsp-section">
          <h4>Summary</h4>
          <p>${esc(p.bio)}</p>
        </div>

        <div class="rsp-section">
          <h4>Skills</h4>
          <div class="job-skills">${(p.skills || []).map((s) => `<span class="skill-chip matched">${esc(s)}</span>`).join('')}</div>
        </div>

        <div class="rsp-section">
          <h4>Work Experience</h4>
          ${(p.workHistory || [])
            .map(
              (e) => `
                <div class="rsp-entry">
                  <div class="rsp-entry-top"><strong>${esc(e.role)}</strong><span>${esc(e.period)}</span></div>
                  <div class="rsp-entry-sub">${esc(e.company)}${e.location ? ` &bull; ${esc(e.location)}` : ''}</div>
                  ${e.summary ? `<p>${esc(e.summary)}</p>` : ''}
                </div>
              `
            )
            .join('')}
        </div>

        <div class="rsp-section">
          <h4>Education</h4>
          ${(p.education || [])
            .map(
              (ed) => `
                <div class="rsp-entry edu">
                  <div class="rsp-entry-top"><strong>${esc(ed.degree)}</strong><span>${esc(ed.period)}</span></div>
                  <div class="rsp-entry-sub">${esc(ed.school)}${ed.grade ? ` &bull; ${esc(ed.grade)}` : ''}</div>
                  ${ed.notes ? `<p>${esc(ed.notes)}</p>` : ''}
                </div>
              `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  openModal(`
    <div class="modal-header">
      <div>
        <h2 id="modalTitle">Resume Preview</h2>
        <p>${esc(p.resumeName)}${r?.size ? ` &bull; ${esc(formatFileSize(r.size))}` : ''}</p>
      </div>
      <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close preview">${icon('x', 18)}</button>
    </div>
    <div class="modal-body resume-preview-body">
      ${bodyHtml}
    </div>
    <div class="modal-footer">
      <label class="btn btn-outline" style="cursor:pointer;margin-right:auto;">
        ${icon('upload', 15)} Replace File
        <input type="file" id="modalResumeReplaceInput" accept=".pdf,.doc,.docx,.txt" class="hidden" />
      </label>
      <button type="button" class="btn btn-outline" id="cancelModalBtn">Close</button>
      <button type="button" class="btn btn-primary" id="modalResumeDownloadBtn">${icon('download', 15)} Download</button>
    </div>
  `);

  document.getElementById('appModal')?.classList.add('modal-wide');
  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('modalResumeDownloadBtn')?.addEventListener('click', downloadActiveResume);
  document.getElementById('modalResumeReplaceInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) {
      closeModal();
      saveUploadedResumeFile(file);
    }
  });
}

function openAddExperienceModal() {
  openModal(`
    <form id="addExpForm">
      <div class="modal-header">
        <div>
          <h2 id="modalTitle">Add Work Experience</h2>
          <p>Showcase a full-time role, internship, or freelance project.</p>
        </div>
        <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="form-field full">
            <label for="expRole">Job Title / Role *</label>
            <input type="text" id="expRole" class="text-input" placeholder="e.g. Junior Frontend Developer" required />
          </div>
          <div class="form-field">
            <label for="expCompany">Company / Organization *</label>
            <input type="text" id="expCompany" class="text-input" placeholder="e.g. Cloudwave Systems" required />
          </div>
          <div class="form-field">
            <label for="expLocation">Location</label>
            <input type="text" id="expLocation" class="text-input" placeholder="e.g. Bengaluru, IN" />
          </div>
          <div class="form-field full">
            <label for="expPeriod">Time Period *</label>
            <input type="text" id="expPeriod" class="text-input" placeholder="e.g. Jun 2025 – Present" required />
          </div>
          <div class="form-field full">
            <label for="expSummary">Highlights &amp; Impact</label>
            <textarea id="expSummary" class="textarea-input" placeholder="Describe what you built, shipped, or improved..."></textarea>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
        <button type="submit" class="btn btn-primary">${icon('plus', 15)} Save Experience</button>
      </div>
    </form>
  `);

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('addExpForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const entry = {
      id: `exp-${Date.now()}`,
      role: document.getElementById('expRole').value.trim(),
      company: document.getElementById('expCompany').value.trim(),
      location: document.getElementById('expLocation').value.trim(),
      period: document.getElementById('expPeriod').value.trim(),
      summary: document.getElementById('expSummary').value.trim(),
    };
    state.profile.workHistory = [entry, ...(state.profile.workHistory || [])];
    persist();
    closeModal();
    renderMain();
    showToast(`Added experience: ${entry.role}`);
  });
}

function openAddEducationModal() {
  openModal(`
    <form id="addEduForm">
      <div class="modal-header">
        <div>
          <h2 id="modalTitle">Add Education</h2>
          <p>Add your degree, diploma, or notable certification.</p>
        </div>
        <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="form-field full">
            <label for="eduDegree">Degree / Program *</label>
            <input type="text" id="eduDegree" class="text-input" placeholder="e.g. B.Sc. Information Technology" required />
          </div>
          <div class="form-field full">
            <label for="eduSchool">Institution / University *</label>
            <input type="text" id="eduSchool" class="text-input" placeholder="e.g. KPR College of Arts Science and Research" required />
          </div>
          <div class="form-field">
            <label for="eduPeriod">Years *</label>
            <input type="text" id="eduPeriod" class="text-input" placeholder="e.g. 2024 – 2027" required />
          </div>
          <div class="form-field">
            <label for="eduGrade">GPA / Grade (Optional)</label>
            <input type="text" id="eduGrade" class="text-input" placeholder="e.g. 9.1 CGPA or 94%" />
          </div>
          <div class="form-field full">
            <label for="eduNotes">Coursework / Highlights</label>
            <textarea id="eduNotes" class="textarea-input" placeholder="Relevant subjects, honors, or societies..."></textarea>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
        <button type="submit" class="btn btn-primary">${icon('plus', 15)} Save Education</button>
      </div>
    </form>
  `);

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('addEduForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const entry = {
      id: `edu-${Date.now()}`,
      degree: document.getElementById('eduDegree').value.trim(),
      school: document.getElementById('eduSchool').value.trim(),
      period: document.getElementById('eduPeriod').value.trim(),
      grade: document.getElementById('eduGrade').value.trim(),
      notes: document.getElementById('eduNotes').value.trim(),
    };
    state.profile.education = [entry, ...(state.profile.education || [])];
    persist();
    closeModal();
    renderMain();
    showToast(`Added education: ${entry.degree}`);
  });
}

function openAddAchievementModal() {
  openModal(`
    <form id="addAchForm">
      <div class="modal-header">
        <div>
          <h2 id="modalTitle">Add Achievement</h2>
          <p>Showcase an award, hackathon, certification, or notable milestone.</p>
        </div>
        <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="form-field full">
            <label for="achTitle">Achievement Title *</label>
            <input type="text" id="achTitle" class="text-input" placeholder="e.g. Google UX Design Certificate or Hackathon Winner" required />
          </div>
          <div class="form-field">
            <label for="achCategory">Category *</label>
            <select id="achCategory" class="select-input" style="width:100%;">
              <option value="Award">Award</option>
              <option value="Certification">Certification</option>
              <option value="Hackathon">Hackathon</option>
              <option value="Honor">Honor / Recognition</option>
              <option value="Publication">Publication</option>
            </select>
          </div>
          <div class="form-field">
            <label for="achYear">Year *</label>
            <input type="text" id="achYear" class="text-input" placeholder="e.g. 2026" maxlength="10" required />
          </div>
          <div class="form-field full">
            <label for="achIssuer">Issued By / Organization *</label>
            <input type="text" id="achIssuer" class="text-input" placeholder="e.g. AWS, Coursera, Smart India Hackathon" required />
          </div>
          <div class="form-field full">
            <label for="achDesc">Description / Impact</label>
            <textarea id="achDesc" class="textarea-input" style="min-height:80px;" placeholder="Share what you accomplished, ranked, or delivered..."></textarea>
          </div>
          <div class="form-field full">
            <label for="achLink">Credential / Proof URL (Optional)</label>
            <input type="url" id="achLink" class="text-input" placeholder="https://..." />
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
        <button type="submit" class="btn btn-primary">${icon('award', 15)} Save Achievement</button>
      </div>
    </form>
  `);

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('addAchForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const entry = {
      id: `ach-${Date.now()}`,
      title: document.getElementById('achTitle').value.trim(),
      category: document.getElementById('achCategory').value,
      year: document.getElementById('achYear').value.trim(),
      issuer: document.getElementById('achIssuer').value.trim(),
      description: document.getElementById('achDesc').value.trim(),
      link: document.getElementById('achLink').value.trim(),
    };
    state.profile.achievements = [entry, ...(state.profile.achievements || [])];
    persist();
    closeModal();
    renderMain();
    showToast(`Added achievement: ${entry.title}`);
  });
}

// ============================================================================
// Main View Router
// ============================================================================

// ============================================================================
// Dedicated Job Search Page (Keyword, Company & Location + Keyboard Nav)
// ============================================================================

function getAdvancedSearchResults() {
  const kw = ui.advKeyword.trim().toLowerCase();
  const co = ui.advCompany.trim().toLowerCase();
  const loc = ui.advLocation.trim().toLowerCase();

  let list = state.jobs.filter((job) => {
    const company = getCompany(job.companyId);
    if (ui.advCategory !== 'All' && job.category !== ui.advCategory) return false;
    if (ui.advWorkMode !== 'All' && job.workMode !== ui.advWorkMode) return false;
    if (ui.advExperience !== 'All' && job.experience !== ui.advExperience) return false;
    if (ui.advJobType !== 'All' && job.type !== ui.advJobType) return false;
    if (ui.advMinSalary > 0 && job.salaryMax < ui.advMinSalary) return false;

    if (kw) {
      const kwHay = [
        job.title,
        job.category,
        job.summary,
        ...(job.skills || []),
        ...(job.requirements || []),
      ]
        .join(' ')
        .toLowerCase();
      if (!kwHay.includes(kw)) return false;
    }

    if (co) {
      const coHay = `${company.name} ${company.industry}`.toLowerCase();
      if (!coHay.includes(co)) return false;
    }

    if (loc) {
      const locHay = `${job.location} ${job.workMode}`.toLowerCase();
      if (!locHay.includes(loc)) return false;
    }

    return true;
  });

  if (ui.advSort === 'salary') {
    list = list.sort((a, b) => b.salaryMax - a.salaryMax);
  } else if (ui.advSort === 'newest') {
    list = list.sort((a, b) => a.postedDaysAgo - b.postedDaysAgo);
  } else {
    list = list.sort((a, b) => (computeMatch(b) + (b.featured ? 4 : 0)) - (computeMatch(a) + (a.featured ? 4 : 0)));
  }

  return list;
}

function recordRecentSearch() {
  const entry = {
    keyword: ui.advKeyword.trim(),
    company: ui.advCompany.trim(),
    location: ui.advLocation.trim(),
  };
  if (!entry.keyword && !entry.company && !entry.location) return;

  const key = JSON.stringify(entry).toLowerCase();
  const existing = (state.recentSearches || []).filter(
    (item) => JSON.stringify(item).toLowerCase() !== key
  );
  state.recentSearches = [entry, ...existing].slice(0, 5);
  persist();
}

function renderSearchView() {
  const results = getAdvancedSearchResults();
  const uniqueLocations = Array.from(
    new Set(['Remote', ...state.jobs.map((j) => j.location)])
  ).sort();

  const activeChips = [];
  if (ui.advKeyword.trim()) activeChips.push({ key: 'advKeyword', label: `Keyword: ${ui.advKeyword.trim()}` });
  if (ui.advCompany.trim()) activeChips.push({ key: 'advCompany', label: `Company: ${ui.advCompany.trim()}` });
  if (ui.advLocation.trim()) activeChips.push({ key: 'advLocation', label: `Location: ${ui.advLocation.trim()}` });
  if (ui.advCategory !== 'All') activeChips.push({ key: 'advCategory', label: `Category: ${ui.advCategory}` });
  if (ui.advWorkMode !== 'All') activeChips.push({ key: 'advWorkMode', label: ui.advWorkMode });
  if (ui.advExperience !== 'All') activeChips.push({ key: 'advExperience', label: ui.advExperience });
  if (ui.advJobType !== 'All') activeChips.push({ key: 'advJobType', label: ui.advJobType });
  if (ui.advMinSalary > 0) activeChips.push({ key: 'advMinSalary', label: `Salary: $${ui.advMinSalary}k+` });

  const safeKbdIdx = ui.kbdIndex >= 0 && ui.kbdIndex < results.length ? ui.kbdIndex : -1;

  return `
    <section class="search-page-hero">
      <div class="hero-bg-grid" aria-hidden="true"></div>
      <div class="container search-page-hero-inner">
        <div class="page-eyebrow">${icon('search', 12)} Smart Job Search</div>
        <h1>Search by keyword, company &amp; location</h1>
        <p>Pinpoint your ideal role in seconds with autocomplete suggestions and full keyboard navigation.</p>

        <form class="adv-search-bar" id="advSearchForm" role="search">
          <div class="adv-field">
            <label for="advKeywordInput">${icon('search', 14)} Keyword</label>
            <input type="text" id="advKeywordInput" placeholder="Title, skill, or role (e.g. React)" value="${esc(ui.advKeyword)}" autocomplete="off" />
          </div>

          <div class="adv-field">
            <label for="advCompanyInput">${icon('building', 14)} Company</label>
            <input type="text" id="advCompanyInput" list="companySuggestions" placeholder="Any company (e.g. Cloudwave)" value="${esc(ui.advCompany)}" autocomplete="off" />
            <datalist id="companySuggestions">
              ${state.companies.map((c) => `<option value="${esc(c.name)}"></option>`).join('')}
            </datalist>
          </div>

          <div class="adv-field">
            <label for="advLocationInput">${icon('mapPin', 14)} Location</label>
            <input type="text" id="advLocationInput" list="locationSuggestions" placeholder="City or Remote" value="${esc(ui.advLocation)}" autocomplete="off" />
            <datalist id="locationSuggestions">
              ${uniqueLocations.map((loc) => `<option value="${esc(loc)}"></option>`).join('')}
            </datalist>
          </div>

          <div class="adv-search-actions">
            <button type="submit" class="btn btn-primary adv-submit-btn">
              ${icon('search', 16)} Search
            </button>
          </div>
        </form>

        <!-- Keyboard Shortcut Hint Strip -->
        <div class="kbd-hint-bar" aria-label="Keyboard shortcuts">
          <span><kbd>/</kbd> or <kbd>Ctrl+K</kbd> Focus keyword</span>
          <span><kbd>↑</kbd> <kbd>↓</kbd> Browse results</span>
          <span><kbd>Enter</kbd> Open role</span>
          <span><kbd>S</kbd> Save role</span>
          <span><kbd>Esc</kbd> Clear focus</span>
        </div>

        ${
          (state.recentSearches || []).length > 0
            ? `
              <div class="recent-searches-row">
                <span class="recent-label">${icon('clock', 13)} Recent:</span>
                ${state.recentSearches
                  .map((rs, i) => {
                    const parts = [rs.keyword, rs.company, rs.location].filter(Boolean);
                    return `<button type="button" class="recent-chip" data-apply-recent="${i}">${esc(parts.join(' • '))}</button>`;
                  })
                  .join('')}
                <button type="button" class="link-btn" id="clearRecentSearchesBtn">Clear</button>
              </div>
            `
            : ''
        }
      </div>
    </section>

    <section class="container search-page-body">
      <!-- Compact Inline Filter Controls -->
      <div class="adv-filter-bar">
        <div class="adv-filter-group">
          <label for="advCategorySel">Category</label>
          <select id="advCategorySel" class="select-input">
            ${CATEGORIES.map((c) => `<option value="${esc(c)}" ${ui.advCategory === c ? 'selected' : ''}>${esc(c === 'All' ? 'All categories' : c)}</option>`).join('')}
          </select>
        </div>

        <div class="adv-filter-group">
          <label for="advWorkModeSel">Work Mode</label>
          <select id="advWorkModeSel" class="select-input">
            ${WORK_MODES.map((m) => `<option value="${esc(m)}" ${ui.advWorkMode === m ? 'selected' : ''}>${esc(m === 'All' ? 'Any mode' : m)}</option>`).join('')}
          </select>
        </div>

        <div class="adv-filter-group">
          <label for="advExpSel">Experience</label>
          <select id="advExpSel" class="select-input">
            ${EXPERIENCE_LEVELS.map((e) => `<option value="${esc(e)}" ${ui.advExperience === e ? 'selected' : ''}>${esc(e === 'All' ? 'All levels' : e)}</option>`).join('')}
          </select>
        </div>

        <div class="adv-filter-group">
          <label for="advTypeSel">Job Type</label>
          <select id="advTypeSel" class="select-input">
            ${JOB_TYPES.map((t) => `<option value="${esc(t)}" ${ui.advJobType === t ? 'selected' : ''}>${esc(t === 'All' ? 'Any type' : t)}</option>`).join('')}
          </select>
        </div>

        <div class="adv-filter-group">
          <label for="advSalarySel">Salary</label>
          <select id="advSalarySel" class="select-input">
            ${SALARY_BANDS.map((b) => `<option value="${b.value}" ${ui.advMinSalary === b.value ? 'selected' : ''}>${esc(b.value === 0 ? 'Any salary' : `${b.label} max`)}</option>`).join('')}
          </select>
        </div>

        <div class="adv-filter-group">
          <label for="advSortSel">Sort By</label>
          <select id="advSortSel" class="select-input">
            <option value="relevant" ${ui.advSort === 'relevant' ? 'selected' : ''}>Most Relevant</option>
            <option value="salary" ${ui.advSort === 'salary' ? 'selected' : ''}>Highest Salary</option>
            <option value="newest" ${ui.advSort === 'newest' ? 'selected' : ''}>Newest First</option>
          </select>
        </div>

        ${activeChips.length > 0 ? `<button type="button" class="btn btn-sm btn-outline" id="advResetAllBtn" style="margin-left:auto;">Reset all</button>` : ''}
      </div>

      ${
        activeChips.length > 0
          ? `
            <div class="active-chips-row">
              ${activeChips
                .map(
                  (chip) => `
                    <button type="button" class="active-chip" data-clear-adv="${esc(chip.key)}" aria-label="Remove filter ${esc(chip.label)}">
                      <span>${esc(chip.label)}</span>
                      ${icon('x', 13)}
                    </button>
                  `
                )
                .join('')}
            </div>
          `
          : ''
      }

      <!-- Quick Company Pick Strip -->
      <div class="quick-companies-strip">
        <span class="recent-label">${icon('building', 13)} Top companies:</span>
        ${state.companies
          .slice(0, 6)
          .map(
            (c) => `
              <button type="button" class="quick-chip ${ui.advCompany.toLowerCase() === c.name.toLowerCase() ? 'active-co' : ''}" data-pick-company="${esc(c.name)}">
                ${esc(c.name)}
              </button>
            `
          )
          .join('')}
      </div>

      <div class="results-toolbar" style="margin-top:18px;">
        <div class="results-meta">
          <h2>${results.length} matching ${results.length === 1 ? 'job' : 'jobs'}</h2>
          <p>Use <kbd>↑</kbd> <kbd>↓</kbd> arrows and <kbd>Enter</kbd> to navigate results with your keyboard.</p>
        </div>
      </div>

      <div class="jobs-list" id="searchResultsList">
        ${
          results.length > 0
            ? results
                .map((job, idx) => {
                  const html = renderJobCard(job);
                  if (idx === safeKbdIdx) {
                    return html.replace('class="job-card', 'class="job-card kbd-selected').replace('<article ', `<article data-result-idx="${idx}" `);
                  }
                  return html.replace('<article ', `<article data-result-idx="${idx}" `);
                })
                .join('')
            : `
              <div class="empty-state">
                <div class="empty-icon">${icon('search', 26)}</div>
                <h3>No jobs matched your search</h3>
                <p>Try clearing the company name, broadening your location to "Remote", or searching a different skill keyword.</p>
                <button type="button" class="btn btn-primary" id="advEmptyResetBtn">Clear Search &amp; Filters</button>
              </div>
            `
        }
      </div>
    </section>
  `;
}

// ============================================================================
// Detailed Full-Page Job Information View
// ============================================================================

function openJobDetailPage(jobId) {
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job) return;
  if (state.view !== 'job-detail') {
    ui.prevView = state.view;
  }
  ui.activeJobId = jobId;
  closeDrawer();
  state.view = 'job-detail';
  persist();
  renderMain();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function getViewLabel(viewId) {
  const map = {
    discover: 'Dashboard',
    search: 'Search Jobs',
    saved: 'Saved Jobs',
    applications: 'Applications',
    companies: 'Companies',
    recruiter: 'Recruiter Studio',
    profile: 'Profile',
  };
  return map[viewId] || 'Dashboard';
}

function renderJobDetailView() {
  const job = state.jobs.find((j) => j.id === ui.activeJobId) || state.jobs[0];
  if (!job) {
    return `
      <section class="container" style="padding-top:48px;">
        <div class="empty-state">
          <div class="empty-icon">${icon('briefcase', 26)}</div>
          <h3>Job posting not found</h3>
          <p>This opportunity may have been filled or removed.</p>
          <button type="button" class="btn btn-primary" data-nav="discover">Back to Dashboard</button>
        </div>
      </section>
    `;
  }

  const company = getCompany(job.companyId);
  const saved = isJobSaved(job.id);
  const application = getApplication(job.id);
  const match = computeMatch(job);
  const userSkills = (state.profile.skills || []).map((s) => s.toLowerCase());
  const matchedSkills = (job.skills || []).filter((s) =>
    userSkills.some((u) => u === s.toLowerCase() || s.toLowerCase().includes(u) || u.includes(s.toLowerCase()))
  );
  const missingSkills = (job.skills || []).filter((s) => !matchedSkills.includes(s));

  const similarJobs = state.jobs
    .filter((j) => j.id !== job.id && (j.category === job.category || j.companyId === job.companyId))
    .sort((a, b) => computeMatch(b) - computeMatch(a))
    .slice(0, 3);

  const backTarget = ui.prevView && ui.prevView !== 'job-detail' ? ui.prevView : 'discover';

  return `
    <section class="jd-top-strip">
      <div class="container">
        <div class="jd-breadcrumb-row">
          <button type="button" class="jd-back-btn" id="jdBackBtn" data-jd-back="${esc(backTarget)}">
            ${icon('arrowLeft', 16)}
            <span>Back to ${esc(getViewLabel(backTarget))}</span>
          </button>
          <nav class="jd-breadcrumbs" aria-label="Breadcrumb">
            <span>JOBORA</span>
            <span>/</span>
            <button type="button" class="link-btn" data-jd-cat="${esc(job.category)}">${esc(job.category)}</button>
            <span>/</span>
            <strong>${esc(job.title)}</strong>
          </nav>
        </div>

        <div class="jd-hero-card">
          <div class="jd-hero-main">
            <div class="company-logo jd-logo" style="background:${company.gradient}">${esc(company.initials)}</div>
            <div class="jd-hero-copy">
              <div class="jd-tag-row">
                ${job.featured ? `<span class="pill blue">${icon('sparkles', 12)} Featured Role</span>` : ''}
                ${job.urgent ? `<span class="pill rose">Actively Hiring</span>` : ''}
                <span class="pill">${esc(job.category)}</span>
              </div>
              <h1 class="jd-title">${esc(job.title)}</h1>
              <div class="jd-company-line">
                <strong>${esc(company.name)}</strong>
                ${company.verified ? `<span class="verified-dot" title="Verified Employer">${icon('shield', 15)}</span>` : ''}
                <span>&bull;</span>
                <span>${icon('mapPin', 14)} ${esc(job.location)}</span>
                <span>&bull;</span>
                <span class="jd-rating">${icon('starFilled', 13)} ${company.rating}</span>
              </div>
              <div class="jd-pills-row">
                <span class="pill salary">${icon('dollar', 13)} ${esc(job.salaryLabel)} / year</span>
                <span class="pill blue">${icon('globe', 13)} ${esc(job.workMode)}</span>
                <span class="pill">${icon('briefcase', 13)} ${esc(job.type)}</span>
                <span class="pill">${icon('award', 13)} ${esc(job.experience)}</span>
              </div>
            </div>
          </div>

          <div class="jd-hero-actions">
            ${
              application
                ? `<button type="button" class="btn btn-lg btn-applied" data-nav="applications">${icon('checkCircle', 18)} Applied (${esc(application.status)})</button>`
                : `<button type="button" class="btn btn-lg btn-primary" data-quick-apply="${esc(job.id)}">${icon('send', 17)} Apply Now</button>`
            }
            <div class="jd-secondary-actions">
              <button type="button" class="btn btn-outline" data-toggle-save="${esc(job.id)}">
                ${icon(saved ? 'bookmarkFilled' : 'bookmark', 16)} ${saved ? 'Saved' : 'Save Role'}
              </button>
              <button type="button" class="btn btn-outline" id="jdShareBtn" data-share-job="${esc(job.title)}">
                ${icon('share', 16)} Share
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="container jd-layout">
      <!-- Left Editorial Detail Column -->
      <div class="jd-main-col">
        <article class="jd-section-card">
          <h2>About the Role</h2>
          <p class="jd-lead-text">${esc(job.summary)}</p>
        </article>

        <article class="jd-section-card">
          <h2>Key Responsibilities</h2>
          <ul class="drawer-bullets jd-list">
            ${(job.responsibilities || [])
              .map((item) => `<li><span class="bullet-icon">${icon('checkCircle', 17)}</span><span>${esc(item)}</span></li>`)
              .join('')}
          </ul>
        </article>

        <article class="jd-section-card">
          <h2>Requirements &amp; Qualifications</h2>
          <ul class="drawer-bullets jd-list">
            ${(job.requirements || [])
              .map((item) => `<li><span class="bullet-icon">${icon('chevronRight', 17)}</span><span>${esc(item)}</span></li>`)
              .join('')}
          </ul>
        </article>

        <article class="jd-section-card">
          <h2>Required Skills</h2>
          <div class="job-skills" style="gap:8px;">
            ${(job.skills || [])
              .map((s) => {
                const isMatched = matchedSkills.includes(s);
                return `<span class="skill-chip jd-skill ${isMatched ? 'matched' : ''}">${isMatched ? '✓ ' : ''}${esc(s)}</span>`;
              })
              .join('')}
          </div>
        </article>

        <article class="jd-section-card">
          <h2>Perks &amp; Benefits</h2>
          <div class="jd-benefits-grid">
            ${(job.benefits || [])
              .map(
                (b) => `
                  <div class="jd-benefit-item">
                    <span class="jd-benefit-icon">${icon('check', 14)}</span>
                    <span>${esc(b)}</span>
                  </div>
                `
              )
              .join('')}
          </div>
        </article>

        ${
          similarJobs.length > 0
            ? `
              <div class="jd-similar-section">
                <div class="section-head-row" style="margin-bottom:14px;">
                  <div>
                    <div class="page-eyebrow">More Like This</div>
                    <h2>Similar Opportunities</h2>
                  </div>
                </div>
                <div class="jobs-list">
                  ${similarJobs.map(renderJobCard).join('')}
                </div>
              </div>
            `
            : ''
        }
      </div>

      <!-- Right Sticky Summary & Apply Rail -->
      <aside class="jd-side-col" aria-label="Job summary and apply">
        <div class="jd-rail-card jd-apply-card">
          <div class="jd-apply-head">
            <span class="jd-salary-big">${esc(job.salaryLabel)}</span>
            <span class="jd-salary-sub">Estimated annual compensation</span>
          </div>
          ${
            application
              ? `
                <div class="jd-applied-note">
                  ${icon('checkCircle', 18)}
                  <div>
                    <strong>Application submitted</strong>
                    <span>Status: ${esc(application.status)} &bull; Applied ${esc(application.appliedDate)}</span>
                  </div>
                </div>
                <button type="button" class="btn btn-secondary btn-lg" style="width:100%;" data-nav="applications">Track Application</button>
              `
              : `
                <button type="button" class="btn btn-primary btn-lg" style="width:100%;" data-quick-apply="${esc(job.id)}">
                  ${icon('send', 17)} Apply Now
                </button>
                <p class="jd-resume-hint">${icon('fileText', 14)} Applies with <strong>${esc(state.profile.resumeName)}</strong></p>
              `
          }
          <button type="button" class="btn btn-outline" style="width:100%;margin-top:10px;" data-toggle-save="${esc(job.id)}">
            ${icon(saved ? 'bookmarkFilled' : 'bookmark', 16)} ${saved ? 'Saved to Shortlist' : 'Save for Later'}
          </button>
        </div>

        <div class="jd-rail-card jd-match-card">
          <div class="match-card-top">
            <strong>${icon('sparkles', 15)} Skill Match Score</strong>
            <span class="match-badge ${match >= 85 ? 'high' : ''}">${match}% fit</span>
          </div>
          <div class="match-bar"><div class="match-bar-fill" style="width:${match}%"></div></div>
          <p class="jd-match-copy">
            You match <strong>${matchedSkills.length} of ${(job.skills || []).length}</strong> core skills listed for this role.
            ${missingSkills.length > 0 ? ` Consider adding <em>${esc(missingSkills[0])}</em> to your profile.` : ' Outstanding alignment!'}
          </p>
          <button type="button" class="link-btn" style="padding-left:0;" data-nav="profile">Update my skills &rarr;</button>
        </div>

        <div class="jd-rail-card">
          <h3>Job Overview</h3>
          <div class="jd-facts-list">
            <div><span>${icon('calendar', 14)} Posted</span><strong>${esc(formatDaysAgo(job.postedDaysAgo))}</strong></div>
            <div><span>${icon('users', 14)} Applicants</span><strong>${job.applicantsCount} applied</strong></div>
            <div><span>${icon('layers', 14)} Category</span><strong>${esc(job.category)}</strong></div>
            <div><span>${icon('award', 14)} Experience</span><strong>${esc(job.experience)}</strong></div>
            <div><span>${icon('briefcase', 14)} Job Type</span><strong>${esc(job.type)}</strong></div>
            <div><span>${icon('globe', 14)} Work Mode</span><strong>${esc(job.workMode)}</strong></div>
          </div>
        </div>

        <div class="jd-rail-card jd-co-photo-card">
          ${company.photo ? `<div class="jd-co-banner"><img src="${esc(company.photo)}" alt="${esc(company.name)} office" loading="lazy" /></div>` : ''}
          <div class="jd-co-card-inner">
            <div class="jd-co-head">
              <div class="company-logo" style="background:${company.gradient}">${esc(company.initials)}</div>
              <div>
                <h3>${esc(company.name)}</h3>
                <span class="cand-sub">${esc(company.industry)} &bull; ${company.rating} ★</span>
              </div>
            </div>
            <p class="jd-co-about">${esc(company.about)}</p>
            <div class="jd-co-meta">
              <span>${esc(company.size)}</span>
              <span>&bull;</span>
              <span>Founded ${esc(company.founded)}</span>
            </div>
            ${
              typeof company.lat === 'number' && typeof company.lng === 'number'
                ? (() => {
                    const live = getLiveOfficeStatus(company.timezone);
                    const dist = getDistanceLabel(company);
                    return `
                      <div class="co-live-badge-row" style="margin-top:10px;">
                        <span class="co-live-line"><i class="live-dot ${live.isOpen ? 'open' : 'closed'}"></i> ${esc(live.localTime)} &bull; ${esc(live.label)}</span>
                        ${dist ? `<span class="pill blue" style="font-size:10.5px;padding:2px 8px;">${esc(dist)}</span>` : ''}
                      </div>
                      <div class="cand-sub" style="margin-top:4px;">${icon('mapPin', 11)} ${esc(company.address || company.location)}</div>
                      <div style="display:flex;gap:8px;margin-top:10px;">
                        <a href="${esc(buildDirectionsUrl(company))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline" style="flex:1;justify-content:center;">${icon('navigation', 13)} Directions</a>
                        <button type="button" class="btn btn-sm btn-outline" data-copy-address="${esc(company.address || company.location)}" title="Copy HQ address">Copy</button>
                      </div>
                    `;
                  })()
                : ''
            }
            <button type="button" class="btn btn-sm btn-secondary" style="width:100%;margin-top:10px;" data-view-company-jobs="${esc(company.id)}">
              View All Roles at ${esc(company.name)}
            </button>
          </div>
        </div>
      </aside>
    </section>
  `;
}

// ============================================================================
// Real-Time Messaging System (Employer ↔ Job Seeker)
// Uses BroadcastChannel + storage events for instant cross-tab real-time sync
// ============================================================================

const chatChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('jobora_chat_v1') : null;
let autoReplyTimerId = null;

function formatNowTime() {
  return new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function getConversationPartner(conv) {
  if (state.mode === 'recruiter') {
    return {
      name: conv.candidateName,
      subtitle: `${conv.roleTitle} Applicant`,
      initials: conv.candidateInitials || getInitials(conv.candidateName),
      gradient: 'linear-gradient(135deg, #1E3A8A 0%, #3B82F6 100%)',
    };
  }
  return {
    name: conv.employerName,
    subtitle: conv.employerTitle || conv.companyName,
    initials: conv.companyInitials || getInitials(conv.companyName),
    gradient: conv.companyGradient || 'linear-gradient(135deg, #1D4ED8 0%, #0EA5E9 100%)',
  };
}

function markConversationRead(convId) {
  const conv = (state.conversations || []).find((c) => c.id === convId);
  if (!conv) return;
  if (state.mode === 'recruiter') conv.unreadRecruiter = 0;
  else conv.unreadCandidate = 0;
  (conv.messages || []).forEach((m) => {
    if (m.sender !== (state.mode === 'recruiter' ? 'recruiter' : 'candidate')) m.read = true;
  });
}

function openConversationForJob(jobId) {
  if (!Array.isArray(state.conversations)) state.conversations = [];
  let conv = state.conversations.find((c) => c.jobId === jobId);
  if (!conv) {
    const job = state.jobs.find((j) => j.id === jobId);
    const co = job ? getCompany(job.companyId) : state.companies[0];
    conv = {
      id: `conv-${Date.now()}`,
      jobId,
      employerName: `${co.name} Hiring Team`,
      employerTitle: `${co.industry} • ${co.name}`,
      companyName: co.name,
      companyInitials: co.initials,
      companyGradient: co.gradient,
      candidateName: state.profile.name,
      candidateInitials: getInitials(state.profile.name),
      roleTitle: job?.title || 'Open Role',
      online: true,
      unreadCandidate: 0,
      unreadRecruiter: 0,
      messages: [
        {
          id: `m-${Date.now()}`,
          sender: 'recruiter',
          text: `Hi ${state.profile.name.split(' ')[0]}! Feel free to message us anytime regarding the ${job?.title || 'role'} at ${co.name}.`,
          time: formatNowTime(),
          read: true,
        },
      ],
    };
    state.conversations.unshift(conv);
  }
  ui.activeConvId = conv.id;
  markConversationRead(conv.id);
  persist();
  navigate('messages');
}

function openConversationForCandidate(cand) {
  if (!Array.isArray(state.conversations)) state.conversations = [];
  let conv = state.conversations.find((c) => c.jobId === cand.jobId && c.candidateName === cand.name);
  if (!conv) {
    const job = state.jobs.find((j) => j.id === cand.jobId);
    const co = job ? getCompany(job.companyId) : state.companies[0];
    conv = {
      id: `conv-${Date.now()}`,
      jobId: cand.jobId,
      employerName: state.profile.name,
      employerTitle: `Hiring Lead • ${co.name}`,
      companyName: co.name,
      companyInitials: co.initials,
      companyGradient: co.gradient,
      candidateName: cand.name,
      candidateInitials: cand.initials || getInitials(cand.name),
      roleTitle: cand.role,
      online: true,
      unreadCandidate: 0,
      unreadRecruiter: 0,
      messages: [],
    };
    state.conversations.unshift(conv);
  }
  ui.activeConvId = conv.id;
  markConversationRead(conv.id);
  persist();
  navigate('messages');
}

function sendChatMessage(text) {
  const clean = text.trim();
  if (!clean) return;
  const conv = (state.conversations || []).find((c) => c.id === ui.activeConvId);
  if (!conv) return;

  const senderRole = state.mode === 'recruiter' ? 'recruiter' : 'candidate';
  const msg = {
    id: `m-${Date.now()}`,
    sender: senderRole,
    text: clean,
    time: formatNowTime(),
    read: false,
  };

  conv.messages.push(msg);
  if (senderRole === 'recruiter') conv.unreadCandidate = (conv.unreadCandidate || 0) + 1;
  else conv.unreadRecruiter = (conv.unreadRecruiter || 0) + 1;

  // Move active thread to top
  state.conversations = [conv, ...state.conversations.filter((c) => c.id !== conv.id)];
  persist();

  // Broadcast immediately to other open JOBORA tabs for true real-time sync
  try {
    chatChannel?.postMessage({ type: 'new_message', convId: conv.id, message: msg, senderRole });
  } catch {
    // Ignore if unavailable
  }

  renderMain();
  scrollChatToBottom();

  // Simulated thoughtful reply when chatting solo (so live demo feels responsive!)
  clearTimeout(autoReplyTimerId);
  ui.typingConvId = conv.id;
  setTimeout(() => {
    if (state.view === 'messages' && ui.activeConvId === conv.id && ui.typingConvId === conv.id) {
      renderMain();
      scrollChatToBottom();
    }
  }, 450);

  autoReplyTimerId = setTimeout(() => {
    ui.typingConvId = null;
    const replyText =
      senderRole === 'recruiter'
        ? `Thanks for the update! Looking forward to connecting about the ${conv.roleTitle} role.`
        : `Got your message — thank you! Our hiring team has noted this for the ${conv.roleTitle} role and will follow up shortly.`;
    const reply = {
      id: `m-${Date.now()}`,
      sender: senderRole === 'recruiter' ? 'candidate' : 'recruiter',
      text: replyText,
      time: formatNowTime(),
      read: true,
    };
    msg.read = true;
    const liveConv = (state.conversations || []).find((c) => c.id === conv.id);
    if (liveConv) {
      liveConv.messages.push(reply);
      if (state.view !== 'messages' || ui.activeConvId !== conv.id) {
        if (senderRole === 'recruiter') liveConv.unreadRecruiter = (liveConv.unreadRecruiter || 0) + 1;
        else liveConv.unreadCandidate = (liveConv.unreadCandidate || 0) + 1;
      }
      persist();
      renderMain();
      scrollChatToBottom();
    }
  }, 1900);
}

function scrollChatToBottom() {
  const stream = document.getElementById('chatStream');
  if (stream) stream.scrollTop = stream.scrollHeight;
}

if (chatChannel) {
  chatChannel.addEventListener('message', (evt) => {
    if (evt.data?.type === 'new_message') {
      try {
        const fresh = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        if (Array.isArray(fresh.conversations)) {
          state.conversations = fresh.conversations;
          clearTimeout(autoReplyTimerId);
          ui.typingConvId = null;
          if (state.view === 'messages' && ui.activeConvId === evt.data.convId) {
            markConversationRead(evt.data.convId);
            persist();
          }
          renderMain();
          scrollChatToBottom();
          showToast('New message received');
        }
      } catch {
        // Ignore parse error
      }
    }
  });
}

window.addEventListener('storage', (evt) => {
  if (evt.key === STORAGE_KEY && evt.newValue) {
    try {
      const fresh = JSON.parse(evt.newValue);
      if (Array.isArray(fresh.conversations)) {
        state.conversations = fresh.conversations;
        if (state.view === 'messages') {
          renderMain();
          scrollChatToBottom();
        } else {
          renderShell();
        }
      }
    } catch {
      // Ignore
    }
  }
});

function renderMessagesView() {
  const convs = state.conversations || [];
  const q = ui.msgSearch.trim().toLowerCase();
  const isRec = state.mode === 'recruiter';

  const filtered = convs.filter((c) => {
    const unread = isRec ? c.unreadRecruiter || 0 : c.unreadCandidate || 0;
    if (ui.msgFilter === 'unread' && unread === 0) return false;
    if (q) {
      const partner = getConversationPartner(c);
      const hay = `${partner.name} ${c.companyName} ${c.roleTitle} ${(c.messages || []).map((m) => m.text).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  let active = convs.find((c) => c.id === ui.activeConvId) || filtered[0] || convs[0] || null;
  if (active) {
    ui.activeConvId = active.id;
    markConversationRead(active.id);
  }

  const quickReplies = isRec
    ? ['We’d love to schedule an interview!', 'Could you share your portfolio link?', 'Thanks for applying — reviewing now.']
    : ['Thank you for reaching out!', 'I’m available for an interview tomorrow.', 'I’ve attached my latest resume.'];

  const activePartner = active ? getConversationPartner(active) : null;
  const senderRole = isRec ? 'recruiter' : 'candidate';

  return `
    <div class="page-header" style="padding:22px 0 18px;margin-bottom:18px;">
      <div class="container page-header-inner">
        <div>
          <div class="page-eyebrow">${icon('messageCircle', 12)} Real-Time Chat</div>
          <h1>Messages</h1>
          <p>${isRec ? 'Connect directly with shortlisted candidates in real time.' : 'Message employers, coordinate interviews, and stay updated instantly.'}</p>
        </div>
        <span class="pill emerald">${icon('checkCircle', 13)} Live Sync Active</span>
      </div>
    </div>

    <section class="container">
      <div class="chat-shell">
        <!-- Left Conversations List -->
        <aside class="chat-sidebar">
          <div class="chat-sidebar-head">
            <div class="saved-search-wrap" style="padding:7px 11px;">
              ${icon('search', 15)}
              <input type="text" id="msgSearchInput" placeholder="Search conversations…" value="${esc(ui.msgSearch)}" autocomplete="off" />
            </div>
            <div class="chat-filter-pills">
              <button type="button" class="tab-btn ${ui.msgFilter === 'all' ? 'active' : ''}" data-msg-filter="all" style="padding:5px 12px;font-size:12px;">All</button>
              <button type="button" class="tab-btn ${ui.msgFilter === 'unread' ? 'active' : ''}" data-msg-filter="unread" style="padding:5px 12px;font-size:12px;">Unread</button>
            </div>
          </div>

          <div class="chat-conv-list">
            ${
              filtered.length > 0
                ? filtered
                    .map((c) => {
                      const p = getConversationPartner(c);
                      const last = (c.messages || [])[c.messages.length - 1];
                      const unread = isRec ? c.unreadRecruiter || 0 : c.unreadCandidate || 0;
                      return `
                        <button type="button" class="chat-conv-item ${active?.id === c.id ? 'active' : ''}" data-select-conv="${esc(c.id)}">
                          <span class="chat-av-wrap">
                            <span class="company-logo" style="width:42px;height:42px;font-size:13px;border-radius:12px;background:${p.gradient}">${esc(p.initials)}</span>
                            ${c.online ? `<span class="chat-online-dot"></span>` : ''}
                          </span>
                          <span class="chat-conv-copy">
                            <span class="chat-conv-top">
                              <strong>${esc(p.name)}</strong>
                              <span class="chat-time">${esc(last?.time || '')}</span>
                            </span>
                            <span class="chat-conv-role">${esc(c.roleTitle)}</span>
                            <span class="chat-conv-preview">
                              <span>${esc(last?.text || 'No messages yet')}</span>
                              ${unread > 0 ? `<span class="nav-badge">${unread}</span>` : ''}
                            </span>
                          </span>
                        </button>
                      `;
                    })
                    .join('')
                : `<div style="padding:26px 16px;text-align:center;color:#64748B;font-size:13px;">No conversations found.</div>`
            }
          </div>
        </aside>

        <!-- Right Active Chat Window -->
        <div class="chat-main">
          ${
            active && activePartner
              ? `
                <div class="chat-header">
                  <div class="cand-cell">
                    <span class="chat-av-wrap">
                      <span class="company-logo" style="width:42px;height:42px;font-size:13px;border-radius:12px;background:${activePartner.gradient}">${esc(activePartner.initials)}</span>
                      ${active.online ? `<span class="chat-online-dot"></span>` : ''}
                    </span>
                    <div>
                      <strong>${esc(activePartner.name)}</strong>
                      <div class="cand-sub">${active.online ? '<span style="color:#059669;font-weight:600;">Online</span> &bull; ' : ''}${esc(activePartner.subtitle)}</div>
                    </div>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    ${active.jobId ? `<button type="button" class="btn btn-sm btn-outline" data-open-job="${esc(active.jobId)}">View Job</button>` : ''}
                    ${isRec ? `<button type="button" class="btn btn-sm btn-secondary" id="chatScheduleBtn">${icon('calendar', 14)} Interview</button>` : ''}
                  </div>
                </div>

                <div class="chat-stream" id="chatStream">
                  <div class="chat-date-divider"><span>Today • Encrypted Conversation</span></div>
                  ${(active.messages || [])
                    .map((m) => {
                      const isMine = m.sender === senderRole;
                      return `
                        <div class="chat-bubble-row ${isMine ? 'mine' : 'theirs'}">
                          <div class="chat-bubble ${isMine ? 'mine' : 'theirs'}">
                            <p>${esc(m.text)}</p>
                            <div class="chat-bubble-meta">
                              <span>${esc(m.time)}</span>
                              ${isMine ? `<span class="chat-read ${m.read ? 'read' : ''}">${icon(m.read ? 'checkDouble' : 'check', 13)}</span>` : ''}
                            </div>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                  ${
                    ui.typingConvId === active.id
                      ? `
                        <div class="chat-bubble-row theirs">
                          <div class="chat-bubble theirs typing">
                            <span class="typing-dots"><i></i><i></i><i></i></span>
                          </div>
                        </div>
                      `
                      : ''
                  }
                </div>

                <div class="chat-quick-row">
                  ${quickReplies
                    .map((qText) => `<button type="button" class="quick-chip" data-quick-reply="${esc(qText)}">${esc(qText)}</button>`)
                    .join('')}
                </div>

                <form class="chat-composer" id="chatComposerForm">
                  <button type="button" class="icon-btn" id="chatAttachResumeBtn" title="Attach your resume filename">
                    ${icon('paperclip', 17)}
                  </button>
                  <input type="text" id="chatMessageInput" class="text-input" placeholder="Write a message… (press Enter to send)" autocomplete="off" />
                  <button type="submit" class="btn btn-primary chat-send-btn">
                    ${icon('send', 16)} <span>Send</span>
                  </button>
                </form>
              `
              : `
                <div class="empty-state" style="margin:auto;border:none;background:transparent;">
                  <div class="empty-icon">${icon('messageCircle', 28)}</div>
                  <h3>Select a conversation</h3>
                  <p>Choose a chat from the left or click Message on any application or candidate card.</p>
                </div>
              `
          }
        </div>
      </div>
    </section>
  `;
}

// ============================================================================
// Admin Dashboard (Manage Users, Employers, Jobs & Reports)
// ============================================================================

function exportAdminReport() {
  const payload = {
    generatedAt: new Date().toISOString(),
    summary: {
      totalUsers: (state.adminUsers || []).length,
      activeUsers: (state.adminUsers || []).filter((u) => u.status === 'Active').length,
      totalEmployers: state.companies.length,
      verifiedEmployers: state.companies.filter((c) => c.verified).length,
      totalJobs: state.jobs.length,
      pausedJobs: state.jobs.filter((j) => j.paused).length,
      totalApplications: state.applications.length,
      openReports: (state.reports || []).filter((r) => r.status === 'Open').length,
    },
    users: state.adminUsers,
    employers: state.companies.map(({ id, name, industry, location, verified, rating }) => ({ id, name, industry, location, verified, rating })),
    reports: state.reports,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `JOBORA_Admin_Report_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Exported Admin Report (.json)');
}

function renderAdminView() {
  const users = state.adminUsers || [];
  const companies = state.companies || [];
  const jobs = state.jobs || [];
  const reports = state.reports || [];

  const openReports = reports.filter((r) => r.status === 'Open').length;
  const activeUsers = users.filter((u) => u.status === 'Active').length;
  const verifiedEmployers = companies.filter((c) => c.verified).length;
  const pausedJobs = jobs.filter((j) => j.paused).length;

  const q = ui.adminSearch.trim().toLowerCase();
  const filteredUsers = users.filter((u) => !q || `${u.name} ${u.email} ${u.role} ${u.location} ${u.status}`.toLowerCase().includes(q));
  const filteredCompanies = companies.filter((c) => !q || `${c.name} ${c.industry} ${c.location}`.toLowerCase().includes(q));
  const filteredJobs = jobs.filter((j) => {
    if (!q) return true;
    const co = getCompany(j.companyId);
    return `${j.title} ${co.name} ${j.category} ${j.location}`.toLowerCase().includes(q);
  });
  const filteredReports = reports.filter((r) => !q || `${r.title} ${r.target} ${r.reporter} ${r.category} ${r.status}`.toLowerCase().includes(q));

  const tabs = [
    { id: 'users', label: 'Users', icon: 'users', count: users.length },
    { id: 'employers', label: 'Employers', icon: 'building', count: companies.length },
    { id: 'jobs', label: 'Jobs', icon: 'briefcase', count: jobs.length },
    { id: 'reports', label: 'Reports', icon: 'alertTriangle', count: openReports },
  ];

  let tableHtml = '';

  if (ui.adminTab === 'users') {
    tableHtml = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Role</th>
              <th>Location</th>
              <th>Joined</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredUsers.length > 0
                ? filteredUsers
                    .map(
                      (u) => `
                        <tr class="${u.status === 'Suspended' ? 'job-row-paused' : ''}">
                          <td>
                            <div class="cand-cell">
                              <span class="avatar-circle soft">${esc(u.initials || getInitials(u.name))}</span>
                              <div>
                                <strong>${esc(u.name)} ${u.verified ? `<span class="verified-dot">${icon('shield', 13)}</span>` : ''}</strong>
                                <div class="cand-sub">${esc(u.email)}</div>
                              </div>
                            </div>
                          </td>
                          <td><span class="pill ${u.role === 'Employer' ? 'indigo' : 'blue'}">${esc(u.role)}</span></td>
                          <td>${esc(u.location)}</td>
                          <td>${esc(u.joined)}</td>
                          <td><span class="pill ${u.status === 'Active' ? 'emerald' : 'rose'}">${esc(u.status)}</span></td>
                          <td>
                            <div style="display:flex;gap:6px;flex-wrap:nowrap;">
                              <button type="button" class="btn btn-sm ${u.status === 'Active' ? 'btn-outline' : 'btn-secondary'}" data-admin-toggle-user="${esc(u.id)}">
                                ${u.status === 'Active' ? 'Suspend' : 'Activate'}
                              </button>
                              <button type="button" class="btn btn-sm btn-danger-ghost" data-admin-delete-user="${esc(u.id)}" aria-label="Delete ${esc(u.name)}">${icon('trash', 14)}</button>
                            </div>
                          </td>
                        </tr>
                      `
                    )
                    .join('')
                : `<tr><td colspan="6" style="text-align:center;color:#64748B;padding:30px;">No users matched your search.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;
  } else if (ui.adminTab === 'employers') {
    tableHtml = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Employer</th>
              <th>Industry</th>
              <th>Location</th>
              <th>Open Jobs</th>
              <th>Verification</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredCompanies.length > 0
                ? filteredCompanies
                    .map((c) => {
                      const openCount = jobs.filter((j) => j.companyId === c.id && !j.paused).length;
                      return `
                        <tr>
                          <td>
                            <div class="cand-cell">
                              <span class="company-logo" style="width:38px;height:38px;font-size:12px;border-radius:10px;background:${c.gradient}">${esc(c.initials)}</span>
                              <div>
                                <strong>${esc(c.name)}</strong>
                                <div class="cand-sub">${esc(c.size)} &bull; ${c.rating} ★</div>
                              </div>
                            </div>
                          </td>
                          <td>${esc(c.industry)}</td>
                          <td>${esc(c.location)}</td>
                          <td><span class="pill blue">${openCount} open</span></td>
                          <td><span class="pill ${c.verified ? 'emerald' : 'amber'}">${c.verified ? 'Verified' : 'Pending'}</span></td>
                          <td>
                            <div style="display:flex;gap:6px;flex-wrap:nowrap;">
                              <button type="button" class="btn btn-sm ${c.verified ? 'btn-outline' : 'btn-primary'}" data-admin-verify-co="${esc(c.id)}">
                                ${c.verified ? 'Unverify' : 'Verify'}
                              </button>
                              <button type="button" class="btn btn-sm btn-outline" data-open-company="${esc(c.id)}">Profile</button>
                              <button type="button" class="btn btn-sm btn-danger-ghost" data-admin-delete-co="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">${icon('trash', 14)}</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
                : `<tr><td colspan="6" style="text-align:center;color:#64748B;padding:30px;">No employers matched your search.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;
  } else if (ui.adminTab === 'jobs') {
    tableHtml = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Job Posting</th>
              <th>Company</th>
              <th>Category</th>
              <th>Salary</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredJobs.length > 0
                ? filteredJobs
                    .map((j) => {
                      const co = getCompany(j.companyId);
                      return `
                        <tr class="${j.paused ? 'job-row-paused' : ''}">
                          <td><strong>${esc(j.title)}</strong><div class="cand-sub">${esc(j.location)} &bull; ${esc(j.workMode)}</div></td>
                          <td>${esc(co.name)}</td>
                          <td><span class="pill blue">${esc(j.category)}</span></td>
                          <td>${esc(j.salaryLabel)}</td>
                          <td><span class="pill ${j.paused ? 'amber' : 'emerald'}">${j.paused ? 'Paused' : 'Live'}</span></td>
                          <td>
                            <div style="display:flex;gap:6px;flex-wrap:nowrap;">
                              <button type="button" class="btn btn-sm btn-outline" data-toggle-job-pause="${esc(j.id)}">${j.paused ? 'Reopen' : 'Pause'}</button>
                              <button type="button" class="btn btn-sm btn-outline" data-open-job="${esc(j.id)}">Preview</button>
                              <button type="button" class="btn btn-sm btn-danger-ghost" data-delete-job="${esc(j.id)}" aria-label="Delete ${esc(j.title)}">${icon('trash', 14)}</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
                : `<tr><td colspan="6" style="text-align:center;color:#64748B;padding:30px;">No job postings matched your search.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;
  } else {
    tableHtml = `
      <div class="admin-reports-list">
        ${
          filteredReports.length > 0
            ? filteredReports
                .map((r) => {
                  const sevCls = r.severity === 'High' ? 'rose' : r.severity === 'Medium' ? 'amber' : 'blue';
                  const stCls = r.status === 'Resolved' ? 'emerald' : r.status === 'Dismissed' ? '' : 'amber';
                  return `
                    <article class="admin-report-card ${r.status === 'Open' ? 'is-open' : ''}">
                      <div class="admin-report-body">
                        <div class="admin-report-tags">
                          <span class="pill ${sevCls}">${esc(r.severity)} Severity</span>
                          <span class="pill blue">${esc(r.category)}</span>
                          <span class="pill ${stCls}">${esc(r.status)}</span>
                        </div>
                        <h3>${esc(r.title)}</h3>
                        <div class="cand-sub"><strong>Target:</strong> ${esc(r.target)} &bull; <strong>Reported by:</strong> ${esc(r.reporter)} &bull; ${esc(r.date)}</div>
                        <p>${esc(r.description)}</p>
                      </div>
                      <div class="admin-report-actions">
                        ${r.status !== 'Resolved' ? `<button type="button" class="btn btn-sm btn-primary" data-admin-report-status="${esc(r.id)}" data-new-status="Resolved">${icon('check', 13)} Resolve</button>` : ''}
                        ${r.status === 'Open' ? `<button type="button" class="btn btn-sm btn-outline" data-admin-report-status="${esc(r.id)}" data-new-status="Dismissed">Dismiss</button>` : ''}
                        <button type="button" class="btn btn-sm btn-danger-ghost" data-admin-delete-report="${esc(r.id)}" aria-label="Delete report">${icon('trash', 14)}</button>
                      </div>
                    </article>
                  `;
                })
                .join('')
            : `<div style="padding:32px;text-align:center;color:#64748B;">No moderation reports found.</div>`
        }
      </div>
    `;
  }

  return `
    <div class="page-header">
      <div class="container page-header-inner">
        <div>
          <div class="page-eyebrow">${icon('shield', 12)} Platform Governance</div>
          <h1>Admin Dashboard</h1>
          <p>Manage registered users, verify employers, moderate job postings, and resolve platform reports.</p>
        </div>
        <button type="button" class="btn btn-primary" id="adminExportBtn">
          ${icon('download', 16)} Export Report (.json)
        </button>
      </div>
    </div>

    <section class="container">
      <!-- 4 Live Admin KPI Cards -->
      <div class="dash-kpi-grid" style="margin-bottom:22px;">
        <button type="button" class="dash-kpi-card status-kpi-card ${ui.adminTab === 'users' ? 'active-blue' : ''}" data-admin-tab="users">
          <span class="dash-kpi-icon blue">${icon('users', 19)}</span>
          <div class="dash-kpi-copy">
            <strong>${users.length}</strong>
            <span>Users (${activeUsers} active)</span>
          </div>
        </button>

        <button type="button" class="dash-kpi-card status-kpi-card ${ui.adminTab === 'employers' ? 'active-emerald' : ''}" data-admin-tab="employers">
          <span class="dash-kpi-icon emerald">${icon('building', 19)}</span>
          <div class="dash-kpi-copy">
            <strong>${companies.length}</strong>
            <span>Employers (${verifiedEmployers} verified)</span>
          </div>
        </button>

        <button type="button" class="dash-kpi-card status-kpi-card ${ui.adminTab === 'jobs' ? 'active-amber' : ''}" data-admin-tab="jobs">
          <span class="dash-kpi-icon sky">${icon('briefcase', 19)}</span>
          <div class="dash-kpi-copy">
            <strong>${jobs.length}</strong>
            <span>Jobs (${pausedJobs} paused)</span>
          </div>
        </button>

        <button type="button" class="dash-kpi-card status-kpi-card ${ui.adminTab === 'reports' ? 'active-rose' : ''}" data-admin-tab="reports">
          <span class="dash-kpi-icon rose-kpi">${icon('alertTriangle', 19)}</span>
          <div class="dash-kpi-copy">
            <strong>${openReports}</strong>
            <span>Open Reports (${reports.length} total)</span>
          </div>
        </button>
      </div>

      <!-- Main Admin Console Panel -->
      <div class="panel-card">
        <div class="panel-header">
          <div class="tabs-bar" style="margin-bottom:0;">
            ${tabs
              .map(
                (t) => `
                  <button type="button" class="tab-btn ${ui.adminTab === t.id ? 'active' : ''}" data-admin-tab="${esc(t.id)}">
                    ${icon(t.icon, 14)}
                    <span>${esc(t.label)}</span>
                    <span class="tab-count">${t.count}</span>
                  </button>
                `
              )
              .join('')}
          </div>
          <div class="saved-search-wrap" style="min-width:240px;max-width:300px;padding:7px 12px;">
            ${icon('search', 15)}
            <input type="text" id="adminSearchInput" placeholder="Search ${esc(ui.adminTab)}…" value="${esc(ui.adminSearch)}" autocomplete="off" />
          </div>
        </div>
        ${tableHtml}
      </div>
    </section>
  `;
}

function renderMain() {
  renderShell();
  const main = document.getElementById('mainContent');
  if (!main) return;

  switch (state.view) {
    case 'admin':
      main.innerHTML = renderAdminView();
      break;
    case 'notifications':
      main.innerHTML = renderNotificationsView();
      break;
    case 'messages':
      main.innerHTML = renderMessagesView();
      setTimeout(scrollChatToBottom, 20);
      break;
    case 'job-detail':
      main.innerHTML = renderJobDetailView();
      break;
    case 'search':
      main.innerHTML = renderSearchView();
      break;
    case 'saved':
      main.innerHTML = renderSavedView();
      break;
    case 'applications':
      main.innerHTML = renderApplicationsView();
      break;
    case 'companies':
      main.innerHTML = renderCompaniesView();
      break;
    case 'company-detail':
      main.innerHTML = renderCompanyDetailView();
      break;
    case 'recruiter':
      main.innerHTML = renderRecruiterView();
      break;
    case 'profile':
      main.innerHTML = renderProfileView();
      break;
    case 'discover':
    default:
      main.innerHTML = renderDiscoverView();
      break;
  }

  attachViewListeners();
}

// ============================================================================
// Job Detail Drawer
// ============================================================================

function openJobDrawer(jobId) {
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job) return;
  ui.drawerJobId = jobId;

  const company = getCompany(job.companyId);
  const saved = isJobSaved(job.id);
  const application = getApplication(job.id);
  const match = computeMatch(job);
  const userSkills = (state.profile.skills || []).map((s) => s.toLowerCase());

  const drawerContent = document.getElementById('jobDrawerContent');
  drawerContent.innerHTML = `
    <div class="drawer-header">
      <div class="job-identity">
        <div class="company-logo lg" style="background:${company.gradient}">${esc(company.initials)}</div>
        <div>
          <h2 id="drawerJobTitle" style="font-size:21px;font-weight:800;">${esc(job.title)}</h2>
          <div class="job-company-line" style="margin-top:5px;">
            <strong>${esc(company.name)}</strong>
            ${company.verified ? `<span class="verified-dot">${icon('shield', 14)}</span>` : ''}
            <span>&bull;</span>
            <span>${esc(job.location)}</span>
          </div>
          <div class="job-meta-tags" style="margin-top:10px;">
            <span class="pill salary">${esc(job.salaryLabel)}</span>
            <span class="pill blue">${esc(job.workMode)}</span>
            <span class="pill">${esc(job.type)}</span>
          </div>
        </div>
      </div>
      <button type="button" class="icon-btn" id="closeDrawerBtn" aria-label="Close job details">${icon('x', 18)}</button>
    </div>

    <div class="drawer-body">
      <div class="match-card">
        <div class="match-card-top">
          <strong>${icon('sparkles', 14)} Your Profile Match</strong>
          <span class="match-badge ${match >= 85 ? 'high' : ''}">${match}% fit</span>
        </div>
        <div class="match-bar"><div class="match-bar-fill" style="width:${match}%"></div></div>
        <div class="job-skills">
          ${(job.skills || [])
            .map((s) => {
              const matched = userSkills.some((u) => u === s.toLowerCase() || s.toLowerCase().includes(u) || u.includes(s.toLowerCase()));
              return `<span class="skill-chip ${matched ? 'matched' : ''}">${matched ? '✓ ' : ''}${esc(s)}</span>`;
            })
            .join('')}
        </div>
      </div>

      <div class="drawer-facts">
        <div class="fact-box"><span>Experience</span><strong>${esc(job.experience)}</strong></div>
        <div class="fact-box"><span>Category</span><strong>${esc(job.category)}</strong></div>
        <div class="fact-box"><span>Applicants</span><strong>${job.applicantsCount} applied</strong></div>
        <div class="fact-box"><span>Posted</span><strong>${esc(formatDaysAgo(job.postedDaysAgo))}</strong></div>
      </div>

      <div class="drawer-section">
        <h3>About the Role</h3>
        <p>${esc(job.summary)}</p>
      </div>

      <div class="drawer-section">
        <h3>What You’ll Do</h3>
        <ul class="drawer-bullets">
          ${(job.responsibilities || []).map((r) => `<li><span class="bullet-icon">${icon('checkCircle', 16)}</span><span>${esc(r)}</span></li>`).join('')}
        </ul>
      </div>

      <div class="drawer-section">
        <h3>What We’re Looking For</h3>
        <ul class="drawer-bullets">
          ${(job.requirements || []).map((r) => `<li><span class="bullet-icon">${icon('chevronRight', 16)}</span><span>${esc(r)}</span></li>`).join('')}
        </ul>
      </div>

      <div class="drawer-section">
        <h3>Benefits &amp; Perks</h3>
        <div class="job-skills">
          ${(job.benefits || []).map((b) => `<span class="pill blue">${esc(b)}</span>`).join('')}
        </div>
      </div>

      <div class="drawer-section" style="padding:16px;border-radius:14px;background:#F8FAFC;border:1px solid #E2E8F0;">
        <h3>About ${esc(company.name)}</h3>
        <p style="font-size:13.5px;">${esc(company.about)}</p>
        <div style="margin-top:10px;display:flex;gap:12px;font-size:12.5px;color:#64748B;">
          <span>${esc(company.size)}</span>
          <span>&bull;</span>
          <span>Founded ${esc(company.founded)}</span>
          <span>&bull;</span>
          <span>${company.rating} ★ rating</span>
        </div>
      </div>
    </div>

    <div class="drawer-footer">
      <button type="button" class="btn btn-outline" id="drawerSaveBtn" data-toggle-save="${esc(job.id)}">
        ${icon(saved ? 'bookmarkFilled' : 'bookmark', 17)} ${saved ? 'Saved' : 'Save'}
      </button>
      ${
        application
          ? `<button type="button" class="btn btn-applied" id="drawerAppliedBtn">${icon('checkCircle', 17)} Applied (${esc(application.status)})</button>`
          : `<button type="button" class="btn btn-primary" data-quick-apply="${esc(job.id)}">${icon('send', 16)} Apply Now</button>`
      }
    </div>
  `;

  document.getElementById('drawerOverlay').classList.remove('hidden');
  document.getElementById('jobDrawer').classList.remove('hidden');
  document.body.classList.add('no-scroll');

  document.getElementById('closeDrawerBtn')?.addEventListener('click', closeDrawer);
  document.getElementById('drawerAppliedBtn')?.addEventListener('click', () => {
    closeDrawer();
    navigate('applications');
  });
}

function closeDrawer() {
  ui.drawerJobId = null;
  document.getElementById('drawerOverlay')?.classList.add('hidden');
  document.getElementById('jobDrawer')?.classList.add('hidden');
  if (document.getElementById('appModal')?.classList.contains('hidden')) {
    document.body.classList.remove('no-scroll');
  }
}

// ============================================================================
// Modals (Apply Flow & Post a Job)
// ============================================================================

function openModal(html) {
  document.getElementById('appModalContent').innerHTML = html;
  document.getElementById('modalOverlay').classList.remove('hidden');
  document.getElementById('appModal').classList.remove('hidden');
  document.body.classList.add('no-scroll');
}

function closeModal() {
  document.getElementById('modalOverlay')?.classList.add('hidden');
  document.getElementById('appModal')?.classList.add('hidden');
  document.getElementById('appModal')?.classList.remove('modal-wide');
  const welcomeVisible = !document.getElementById('welcomeScreen')?.classList.contains('hidden');
  const loginVisible = !document.getElementById('loginPage')?.classList.contains('hidden');
  const registerVisible = !document.getElementById('registerPage')?.classList.contains('hidden');
  const otpVisible = !document.getElementById('otpPage')?.classList.contains('hidden');
  if (!ui.drawerJobId && !welcomeVisible && !loginVisible && !registerVisible && !otpVisible) {
    document.body.classList.remove('no-scroll');
  }
}

function openApplyModal(jobId) {
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job) return;
  const company = getCompany(job.companyId);

  openModal(`
    <form id="applyForm">
      <div class="modal-header">
        <div>
          <h2 id="modalTitle">Apply for ${esc(job.title)}</h2>
          <p>${esc(company.name)} &bull; ${esc(job.location)} &bull; ${esc(job.salaryLabel)}</p>
        </div>
        <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="form-field">
            <label for="applyName">Full Name</label>
            <input type="text" id="applyName" class="text-input" value="${esc(state.profile.name)}" required />
          </div>
          <div class="form-field">
            <label for="applyEmail">Email</label>
            <input type="email" id="applyEmail" class="text-input" value="${esc(state.profile.email)}" required />
          </div>
          <div class="form-field full">
            <label>Resume</label>
            <div class="resume-box">
              <div class="resume-box-info">
                <span class="resume-icon">${icon('fileText', 19)}</span>
                <div>
                  <strong id="applyResumeLabel" style="font-size:13.5px;">${esc(state.profile.resumeName)}</strong>
                  <div style="font-size:12px;color:#64748B;">Attached from your JOBORA profile</div>
                </div>
              </div>
              <label class="btn btn-sm btn-outline" style="cursor:pointer;">
                ${icon('upload', 14)} Change
                <input type="file" id="applyResumeInput" accept=".pdf,.doc,.docx" class="hidden" />
              </label>
            </div>
          </div>
          <div class="form-field full">
            <label for="applyNote">Cover Note (optional)</label>
            <textarea id="applyNote" class="textarea-input" placeholder="Share a quick highlight about why you’re excited about this role..."></textarea>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
        <button type="submit" class="btn btn-primary">${icon('send', 15)} Submit Application</button>
      </div>
    </form>
  `);

  let selectedResume = state.profile.resumeName;
  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('applyResumeInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) {
      selectedResume = file.name;
      document.getElementById('applyResumeLabel').textContent = selectedResume;
    }
  });

  document.getElementById('applyForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const today = new Date().toISOString().slice(0, 10);
    const applicantName = document.getElementById('applyName').value.trim();
    const applicantEmail = document.getElementById('applyEmail').value.trim();
    const note = document.getElementById('applyNote').value.trim();

    state.applications.unshift({
      id: `app-${Date.now()}`,
      jobId: job.id,
      status: 'Applied',
      appliedDate: today,
      updatedDate: today,
      note: note || 'Application submitted via JOBORA One-Click Apply.',
      interviewSlot: null,
      resumeName: selectedResume,
    });

    job.applicantsCount += 1;

    // Also reflect full profile, resume, and cover note in Recruiter Studio pipeline
    state.recruiterApplicants.unshift({
      id: `cand-${Date.now()}`,
      name: applicantName,
      initials: getInitials(applicantName),
      headline: state.profile.headline,
      photoUrl: state.profile.photoUrl || '',
      role: job.title,
      jobId: job.id,
      location: state.profile.location,
      experience: state.profile.experience,
      expectedSalary: state.profile.expectedSalary,
      match: computeMatch(job),
      status: 'Applied',
      appliedAgo: 'Just now',
      appliedDate: today,
      skills: [...(state.profile.skills || [])],
      bio: state.profile.bio,
      workHistory: structuredClone(state.profile.workHistory || []),
      education: structuredClone(state.profile.education || []),
      resumeName: selectedResume,
      resume: state.profile.resume || null,
      coverNote: note || 'Application submitted via JOBORA One-Click Apply.',
      email: applicantEmail,
    });

    addNotification(`Application sent to ${company.name} for ${job.title}`, 'applied');
    persist();
    closeModal();
    if (ui.drawerJobId === job.id) {
      openJobDrawer(job.id);
    }
    renderMain();
    showToast(`Applied to ${job.title} at ${company.name}!`);
  });
}

function openPostJobModal() {
  const uniqueLocations = Array.from(new Set(['Remote', ...state.jobs.map((j) => j.location)])).sort();

  openModal(`
    <form id="postJobForm">
      <div class="modal-header">
        <div>
          <h2 id="modalTitle">Post a New Job</h2>
          <p>Publish roles with salary, skills, location, and detailed requirements straight to JOBORA.</p>
        </div>
        <button type="button" class="icon-btn" id="closeModalBtn" aria-label="Close modal">${icon('x', 18)}</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="form-field full">
            <label for="postTitle">Role Title *</label>
            <input type="text" id="postTitle" class="text-input" placeholder="e.g. Staff Product Engineer" required />
          </div>
          <div class="form-field">
            <label for="postCompany">Company *</label>
            <select id="postCompany" class="select-input" style="width:100%;">
              ${state.companies.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="postCategory">Category *</label>
            <select id="postCategory" class="select-input" style="width:100%;">
              ${CATEGORIES.filter((c) => c !== 'All').map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
            </select>
          </div>

          <div class="form-field">
            <label for="postLocation">Location *</label>
            <input type="text" id="postLocation" list="postLocationSuggestions" class="text-input" placeholder="e.g. Bengaluru, IN or Remote" required />
            <datalist id="postLocationSuggestions">
              ${uniqueLocations.map((loc) => `<option value="${esc(loc)}"></option>`).join('')}
            </datalist>
          </div>
          <div class="form-field">
            <label for="postWorkMode">Work Mode *</label>
            <select id="postWorkMode" class="select-input" style="width:100%;">
              <option value="Remote">Remote</option>
              <option value="Hybrid">Hybrid</option>
              <option value="On-site">On-site</option>
            </select>
          </div>

          <div class="form-field">
            <label for="postExperience">Experience Level *</label>
            <select id="postExperience" class="select-input" style="width:100%;">
              <option value="Entry">Entry</option>
              <option value="Mid-Level" selected>Mid-Level</option>
              <option value="Senior">Senior</option>
              <option value="Lead">Lead</option>
            </select>
          </div>
          <div class="form-field">
            <label for="postType">Employment Type *</label>
            <select id="postType" class="select-input" style="width:100%;">
              <option value="Full-time">Full-time</option>
              <option value="Contract">Contract</option>
              <option value="Internship">Internship</option>
            </select>
          </div>

          <!-- Salary Range with Live Preview -->
          <div class="form-field">
            <label for="postSalMin">Min Salary ($k / yr) *</label>
            <input type="number" id="postSalMin" class="text-input" value="95" min="10" max="500" required />
          </div>
          <div class="form-field">
            <label for="postSalMax">Max Salary ($k / yr) *</label>
            <input type="number" id="postSalMax" class="text-input" value="135" min="15" max="600" required />
          </div>
          <div class="form-field full">
            <div class="post-live-preview">
              <span>Salary preview:</span>
              <span class="pill salary" id="postSalaryPreview">${icon('dollar', 12)} $95k – $135k / year</span>
            </div>
          </div>

          <!-- Skills with Live Chip Preview -->
          <div class="form-field full">
            <label for="postSkills">Required Skills (comma-separated) *</label>
            <input type="text" id="postSkills" class="text-input" placeholder="React, TypeScript, Node.js, AWS" required />
            <div class="job-skills post-skills-preview" id="postSkillsPreview">
              <span style="font-size:12px;color:#94A3B8;">Skill chips will appear here as you type…</span>
            </div>
          </div>

          <div class="form-field full">
            <label for="postSummary">Role Summary *</label>
            <textarea id="postSummary" class="textarea-input" style="min-height:76px;" placeholder="Briefly describe what this role builds and why it matters..." required></textarea>
          </div>

          <!-- Detailed Requirements & Responsibilities -->
          <div class="form-field full">
            <label for="postRequirements">Requirements &amp; Qualifications (one per line) *</label>
            <textarea id="postRequirements" class="textarea-input" style="min-height:92px;" placeholder="3+ years experience building production web apps&#10;Strong proficiency in TypeScript & REST APIs&#10;Clear communication and teamwork skills" required></textarea>
          </div>

          <div class="form-field full">
            <label for="postResponsibilities">Key Responsibilities (one per line, optional)</label>
            <textarea id="postResponsibilities" class="textarea-input" style="min-height:80px;" placeholder="Design scalable frontend and API features&#10;Partner with product designers on user flows"></textarea>
          </div>

          <div class="form-field full">
            <label for="postBenefits">Benefits &amp; Perks (comma-separated, optional)</label>
            <input type="text" id="postBenefits" class="text-input" placeholder="Flexible Hybrid Policy, Health Cover, Learning Stipend, Bonus" />
          </div>

          <div class="form-field full">
            <div class="post-toggle-pair">
              <label class="checkbox-label">
                <input type="checkbox" id="postFeatured" checked />
                <span>Mark as <strong>Featured Role</strong></span>
              </label>
              <label class="checkbox-label">
                <input type="checkbox" id="postUrgent" />
                <span>Mark as <strong>Actively Hiring / Urgent</strong></span>
              </label>
            </div>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
        <button type="submit" class="btn btn-primary">${icon('plus', 15)} Publish Job</button>
      </div>
    </form>
  `);

  document.getElementById('appModal')?.classList.add('modal-wide');
  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);

  const updateSalaryPreview = () => {
    const min = Number(document.getElementById('postSalMin').value) || 0;
    const rawMax = Number(document.getElementById('postSalMax').value) || 0;
    const max = Math.max(min, rawMax);
    const el = document.getElementById('postSalaryPreview');
    if (el) el.innerHTML = `${icon('dollar', 12)} $${min}k – $${max}k / year`;
  };
  document.getElementById('postSalMin')?.addEventListener('input', updateSalaryPreview);
  document.getElementById('postSalMax')?.addEventListener('input', updateSalaryPreview);

  document.getElementById('postSkills')?.addEventListener('input', (e) => {
    const skills = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
    const host = document.getElementById('postSkillsPreview');
    if (!host) return;
    host.innerHTML = skills.length
      ? skills.map((s) => `<span class="skill-chip matched">${esc(s)}</span>`).join('')
      : '<span style="font-size:12px;color:#94A3B8;">Skill chips will appear here as you type…</span>';
  });

  document.getElementById('postJobForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const min = Math.max(1, Number(document.getElementById('postSalMin').value));
    const max = Math.max(min + 5, Number(document.getElementById('postSalMax').value));
    const skills = document.getElementById('postSkills').value.split(',').map((s) => s.trim()).filter(Boolean);
    const requirements = document.getElementById('postRequirements').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const responsibilities = document.getElementById('postResponsibilities').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const benefits = document.getElementById('postBenefits').value.split(',').map((b) => b.trim()).filter(Boolean);

    const newJob = {
      id: `job-${Date.now()}`,
      title: document.getElementById('postTitle').value.trim(),
      companyId: document.getElementById('postCompany').value,
      location: document.getElementById('postLocation').value.trim(),
      workMode: document.getElementById('postWorkMode').value,
      type: document.getElementById('postType').value,
      category: document.getElementById('postCategory').value,
      experience: document.getElementById('postExperience').value,
      salaryMin: min,
      salaryMax: max,
      salaryLabel: `$${min}k – $${max}k`,
      postedDaysAgo: 0,
      featured: document.getElementById('postFeatured').checked,
      urgent: document.getElementById('postUrgent').checked,
      applicantsCount: 0,
      skills: skills.length ? skills : ['Communication', 'Problem Solving'],
      summary: document.getElementById('postSummary').value.trim(),
      responsibilities: responsibilities.length
        ? responsibilities
        : [
            'Own high-impact initiatives from concept through production launch.',
            'Collaborate closely with cross-functional product, design, and engineering partners.',
            'Champion quality, reliability, and clear communication.',
          ],
      requirements: requirements.length
        ? requirements
        : [
            'Proven track record delivering results in a fast-moving environment.',
            'Strong collaboration skills and user-focused mindset.',
          ],
      benefits: benefits.length
        ? benefits
        : ['Flexible Work Options', 'Health & Wellness Cover', 'Learning Stipend', 'Performance Bonus'],
    };

    state.jobs.unshift(newJob);
    const company = getCompany(newJob.companyId);
    addNotification(`New role published: ${newJob.title} at ${company.name}`, 'posted');
    persist();
    closeModal();
    renderMain();
    showToast(`Published "${newJob.title}" to the live board!`);
  });
}

// ============================================================================
// Navigation & Actions
// ============================================================================

function navigate(view) {
  state.view = view;
  persist();
  renderMain();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchMode(mode) {
  state.mode = mode;
  state.view = mode === 'admin' ? 'admin' : mode === 'recruiter' ? 'recruiter' : 'discover';
  persist();
  renderMain();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  showToast(
    mode === 'admin'
      ? 'Switched to Admin Dashboard'
      : mode === 'recruiter'
        ? 'Switched to Employer Dashboard'
        : 'Switched to Candidate Mode'
  );
}

function toggleSave(jobId) {
  const idx = state.savedIds.indexOf(jobId);
  if (idx >= 0) {
    state.savedIds.splice(idx, 1);
    showToast('Removed from saved jobs');
  } else {
    state.savedIds.push(jobId);
    showToast('Saved to your shortlist');
  }
  persist();
  renderMain();
  if (ui.drawerJobId === jobId) {
    openJobDrawer(jobId);
  }
}

function resetFilters() {
  ui.search = '';
  ui.location = '';
  ui.category = 'All';
  ui.workMode = 'All';
  ui.experience = 'All';
  ui.jobType = 'All';
  ui.minSalary = 0;
  ui.sort = 'relevant';
  ui.companyFilter = null;
  renderMain();
}

// ============================================================================
// Event Listeners
// ============================================================================

function resetAdvancedSearch() {
  ui.advKeyword = '';
  ui.advCompany = '';
  ui.advLocation = '';
  ui.advCategory = 'All';
  ui.advWorkMode = 'All';
  ui.advExperience = 'All';
  ui.advJobType = 'All';
  ui.advMinSalary = 0;
  ui.advSort = 'relevant';
  ui.kbdIndex = -1;
  renderMain();
}

function attachViewListeners() {
  // Dedicated Job Search Page listeners
  const advForm = document.getElementById('advSearchForm');
  if (advForm) {
    const kwEl = document.getElementById('advKeywordInput');
    const coEl = document.getElementById('advCompanyInput');
    const locEl = document.getElementById('advLocationInput');

    let advTimer;
    const scheduleAdvRender = (focusId) => {
      clearTimeout(advTimer);
      advTimer = setTimeout(() => {
        const active = document.getElementById(focusId);
        const caret = active?.selectionStart ?? null;
        ui.kbdIndex = -1;
        renderMain();
        const next = document.getElementById(focusId);
        if (next) {
          next.focus();
          if (caret !== null) next.setSelectionRange(caret, caret);
        }
      }, 240);
    };

    kwEl?.addEventListener('input', (e) => {
      ui.advKeyword = e.target.value;
      scheduleAdvRender('advKeywordInput');
    });
    coEl?.addEventListener('input', (e) => {
      ui.advCompany = e.target.value;
      scheduleAdvRender('advCompanyInput');
    });
    locEl?.addEventListener('input', (e) => {
      ui.advLocation = e.target.value;
      scheduleAdvRender('advLocationInput');
    });

    advForm.addEventListener('submit', (e) => {
      e.preventDefault();
      ui.advKeyword = kwEl?.value || '';
      ui.advCompany = coEl?.value || '';
      ui.advLocation = locEl?.value || '';
      ui.kbdIndex = 0;
      recordRecentSearch();
      renderMain();
    });

    document.getElementById('advCategorySel')?.addEventListener('change', (e) => {
      ui.advCategory = e.target.value;
      ui.kbdIndex = -1;
      renderMain();
    });
    document.getElementById('advWorkModeSel')?.addEventListener('change', (e) => {
      ui.advWorkMode = e.target.value;
      ui.kbdIndex = -1;
      renderMain();
    });
    document.getElementById('advExpSel')?.addEventListener('change', (e) => {
      ui.advExperience = e.target.value;
      ui.kbdIndex = -1;
      renderMain();
    });
    document.getElementById('advTypeSel')?.addEventListener('change', (e) => {
      ui.advJobType = e.target.value;
      ui.kbdIndex = -1;
      renderMain();
    });
    document.getElementById('advSalarySel')?.addEventListener('change', (e) => {
      ui.advMinSalary = Number(e.target.value);
      ui.kbdIndex = -1;
      renderMain();
    });
    document.getElementById('advSortSel')?.addEventListener('change', (e) => {
      ui.advSort = e.target.value;
      ui.kbdIndex = -1;
      renderMain();
    });
    document.getElementById('advResetAllBtn')?.addEventListener('click', resetAdvancedSearch);
    document.getElementById('advEmptyResetBtn')?.addEventListener('click', resetAdvancedSearch);
    document.getElementById('clearRecentSearchesBtn')?.addEventListener('click', () => {
      state.recentSearches = [];
      persist();
      renderMain();
    });
  }

  // Dashboard KPI & Recommended shortcuts
  const savedSearchInput = document.getElementById('savedSearchInput');
  if (savedSearchInput) {
    let savedTimer;
    savedSearchInput.addEventListener('input', (e) => {
      ui.savedSearch = e.target.value;
      clearTimeout(savedTimer);
      savedTimer = setTimeout(() => {
        const caret = e.target.selectionStart;
        renderMain();
        const next = document.getElementById('savedSearchInput');
        if (next) {
          next.focus();
          next.setSelectionRange(caret, caret);
        }
      }, 240);
    });
  }
  document.getElementById('savedSortSel')?.addEventListener('change', (e) => {
    ui.savedSort = e.target.value;
    renderMain();
  });
  document.getElementById('clearAllSavedBtn')?.addEventListener('click', openClearSavedModal);
  document.getElementById('resetSavedFilterBtn')?.addEventListener('click', () => {
    ui.savedSearch = '';
    ui.savedCategory = 'All';
    renderMain();
  });

  const scrollToAllMatches = () => {
    ui.sort = 'relevant';
    const anchor = document.getElementById('allOpportunitiesAnchor');
    if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  document.getElementById('kpiMatchesBtn')?.addEventListener('click', scrollToAllMatches);
  document.getElementById('seeAllMatchesBtn')?.addEventListener('click', scrollToAllMatches);
  document.getElementById('kpiInterviewsBtn')?.addEventListener('click', () => {
    ui.appStageFilter = 'Shortlisted';
    navigate('applications');
  });

  // Hero search form
  document.getElementById('heroSearchForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    ui.search = document.getElementById('searchInput')?.value || '';
    ui.location = document.getElementById('locationInput')?.value || '';
    renderMain();
  });

  // Live typing sync (with lightweight debounce)
  let searchTimer;
  const searchInput = document.getElementById('searchInput');
  searchInput?.addEventListener('input', (e) => {
    ui.search = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const caret = e.target.selectionStart;
      renderMain();
      const next = document.getElementById('searchInput');
      if (next) {
        next.focus();
        next.setSelectionRange(caret, caret);
      }
    }, 280);
  });

  // Keep location input synced so clicking filters never clears it
  document.getElementById('locationInput')?.addEventListener('input', (e) => {
    ui.location = e.target.value;
  });

  // Filters
  document.getElementById('resetFiltersBtn')?.addEventListener('click', resetFilters);
  document.getElementById('dashInlineResetBtn')?.addEventListener('click', resetFilters);
  document.getElementById('emptyResetBtn')?.addEventListener('click', resetFilters);
  document.getElementById('sidebarLocationSel')?.addEventListener('change', (e) => {
    ui.location = e.target.value;
    renderMain();
  });
  document.getElementById('clearCompanyFilterBtn')?.addEventListener('click', () => {
    ui.companyFilter = null;
    renderMain();
  });

  document.getElementById('mobileFilterToggle')?.addEventListener('click', () => {
    ui.mobileFiltersOpen = !ui.mobileFiltersOpen;
    document.getElementById('filtersSidebar')?.classList.toggle('open', ui.mobileFiltersOpen);
  });

  document.getElementById('sortSelect')?.addEventListener('change', (e) => {
    ui.sort = e.target.value;
    renderMain();
  });

  document.getElementById('salaryRange')?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    const label = document.getElementById('salaryValueLabel');
    if (label) label.textContent = val > 0 ? `$${val}k+` : 'Any';
  });
  document.getElementById('salaryRange')?.addEventListener('change', (e) => {
    ui.minSalary = Number(e.target.value);
    renderMain();
  });

  // Admin dashboard search & export
  const adminSearch = document.getElementById('adminSearchInput');
  if (adminSearch) {
    let at;
    adminSearch.addEventListener('input', (e) => {
      ui.adminSearch = e.target.value;
      clearTimeout(at);
      at = setTimeout(() => {
        const caret = e.target.selectionStart;
        renderMain();
        const next = document.getElementById('adminSearchInput');
        if (next) {
          next.focus();
          next.setSelectionRange(caret, caret);
        }
      }, 220);
    });
  }
  document.getElementById('adminExportBtn')?.addEventListener('click', exportAdminReport);

  // Companies directory listeners
  const compSearch = document.getElementById('compSearchInput');
  if (compSearch) {
    let ct;
    compSearch.addEventListener('input', (e) => {
      ui.compSearch = e.target.value;
      clearTimeout(ct);
      ct = setTimeout(() => {
        const caret = e.target.selectionStart;
        renderMain();
        const next = document.getElementById('compSearchInput');
        if (next) {
          next.focus();
          next.setSelectionRange(caret, caret);
        }
      }, 220);
    });
  }
  document.getElementById('resetCompFilterBtn')?.addEventListener('click', () => {
    ui.compSearch = '';
    ui.compIndustry = 'All';
    renderMain();
  });
  document.getElementById('cpPostJobBtn')?.addEventListener('click', openPostJobModal);
  document.getElementById('clearCompSearchBtn')?.addEventListener('click', () => {
    ui.compSearch = '';
    renderMain();
    document.getElementById('compSearchInput')?.focus();
  });
  document.getElementById('locateMeBtn')?.addEventListener('click', requestUserLiveLocation);
  document.getElementById('sortDistanceBtn')?.addEventListener('click', () => {
    ui.compSortByDistance = !ui.compSortByDistance;
    renderMain();
  });
  document.getElementById('locateMeBtnDetail')?.addEventListener('click', requestUserLiveLocation);
  document.getElementById('cpMapZoomInBtn')?.addEventListener('click', () => {
    ui.cpMapDelta = Math.max(0.003, ui.cpMapDelta / 2);
    renderMain();
  });
  document.getElementById('cpMapZoomOutBtn')?.addEventListener('click', () => {
    ui.cpMapDelta = Math.min(0.12, ui.cpMapDelta * 2);
    renderMain();
  });

  // Notification center listeners
  document.getElementById('pageMarkAllReadBtn')?.addEventListener('click', () => {
    state.notifications.forEach((n) => (n.unread = false));
    persist();
    renderMain();
    showToast('All notifications marked read');
  });
  document.getElementById('clearReadNotifsBtn')?.addEventListener('click', () => {
    state.notifications = state.notifications.filter((n) => n.unread);
    persist();
    renderMain();
    showToast('Cleared read notifications');
  });
  document.querySelectorAll('[data-notif-pref]').forEach((chk) => {
    chk.addEventListener('change', (e) => {
      if (!state.notifPrefs) state.notifPrefs = { job: true, application: true, interview: true, status: true };
      const key = e.target.dataset.notifPref;
      state.notifPrefs[key] = e.target.checked;
      persist();
      showToast(`${e.target.checked ? 'Enabled' : 'Paused'} ${key} notifications`);
    });
  });

  // Messages view listeners
  const msgSearch = document.getElementById('msgSearchInput');
  if (msgSearch) {
    let mt;
    msgSearch.addEventListener('input', (e) => {
      ui.msgSearch = e.target.value;
      clearTimeout(mt);
      mt = setTimeout(() => {
        const caret = e.target.selectionStart;
        renderMain();
        const next = document.getElementById('msgSearchInput');
        if (next) {
          next.focus();
          next.setSelectionRange(caret, caret);
        }
      }, 200);
    });
  }

  document.getElementById('chatComposerForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('chatMessageInput');
    if (!input) return;
    const text = input.value;
    input.value = '';
    sendChatMessage(text);
  });

  document.getElementById('chatAttachResumeBtn')?.addEventListener('click', () => {
    sendChatMessage(`📎 Attached Resume: ${state.profile.resumeName}`);
  });

  document.getElementById('chatScheduleBtn')?.addEventListener('click', () => {
    const conv = (state.conversations || []).find((c) => c.id === ui.activeConvId);
    const cand = conv ? state.recruiterApplicants.find((a) => a.jobId === conv.jobId || a.name === conv.candidateName) : null;
    openScheduleInterviewModal(cand?.id || null);
  });

  // Recruiter Studio / Employer Dashboard
  document.getElementById('openPostJobBtn')?.addEventListener('click', openPostJobModal);
  document.getElementById('openPostJobBtnSecondary')?.addEventListener('click', openPostJobModal);
  document.getElementById('empNewInterviewBtn')?.addEventListener('click', () => openScheduleInterviewModal());

  const empCandSearch = document.getElementById('empCandSearch');
  if (empCandSearch) {
    let t;
    empCandSearch.addEventListener('input', (e) => {
      ui.empCandSearch = e.target.value;
      clearTimeout(t);
      t = setTimeout(() => {
        const caret = e.target.selectionStart;
        renderMain();
        const next = document.getElementById('empCandSearch');
        if (next) {
          next.focus();
          next.setSelectionRange(caret, caret);
        }
      }, 220);
    });
  }

  const empJobSearch = document.getElementById('empJobSearch');
  if (empJobSearch) {
    let t;
    empJobSearch.addEventListener('input', (e) => {
      ui.empJobSearch = e.target.value;
      clearTimeout(t);
      t = setTimeout(() => {
        const caret = e.target.selectionStart;
        renderMain();
        const next = document.getElementById('empJobSearch');
        if (next) {
          next.focus();
          next.setSelectionRange(caret, caret);
        }
      }, 220);
    });
  }

  document.getElementById('empJobFilterSel')?.addEventListener('change', (e) => {
    ui.empJobFilter = e.target.value;
    renderMain();
  });

  document.getElementById('empClearCandFilterBtn')?.addEventListener('click', () => {
    ui.empJobFilter = 'All';
    ui.empCandSearch = '';
    renderMain();
  });

  document.querySelectorAll('[data-cand-status]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const candId = e.target.dataset.candStatus;
      const cand = state.recruiterApplicants.find((c) => c.id === candId);
      if (cand) {
        cand.status = e.target.value;
        syncApplicantToCandidate(cand);
        persist();
        showToast(`${cand.name} moved to ${cand.status}`);
        renderMain();
      }
    });
  });

  // Profile form
  document.getElementById('addSkillBtn')?.addEventListener('click', () => {
    const input = document.getElementById('newSkillInput');
    const skill = input?.value.trim();
    if (!skill) return;
    if (!state.profile.skills.some((s) => s.toLowerCase() === skill.toLowerCase())) {
      state.profile.skills.push(skill);
      persist();
      renderMain();
      showToast(`Added skill: ${skill}`);
    }
  });

  document.getElementById('newSkillInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.getElementById('addSkillBtn')?.click();
    }
  });

  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please select a PNG, JPG, or WebP image.', 'error');
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      showToast('Please choose an image smaller than 1.5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.profile.photoUrl = String(reader.result || '');
      persist();
      renderMain();
      showToast('Profile photo updated!');
    };
    reader.readAsDataURL(file);
  };
  document.getElementById('profilePhotoInput')?.addEventListener('change', handlePhotoUpload);
  document.getElementById('profilePhotoInputBtn')?.addEventListener('change', handlePhotoUpload);
  document.getElementById('removePhotoBtn')?.addEventListener('click', () => {
    state.profile.photoUrl = '';
    persist();
    renderMain();
    showToast('Profile photo removed');
  });
  document.getElementById('addExperienceBtn')?.addEventListener('click', openAddExperienceModal);
  document.getElementById('addEducationBtn')?.addEventListener('click', openAddEducationModal);
  document.getElementById('addAchievementBtn')?.addEventListener('click', openAddAchievementModal);

  document.getElementById('profileResumeInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) saveUploadedResumeFile(file);
  });

  document.getElementById('previewResumeBtn')?.addEventListener('click', openResumePreviewModal);
  document.getElementById('downloadResumeBtn')?.addEventListener('click', downloadActiveResume);
  document.getElementById('removeResumeBtn')?.addEventListener('click', () => {
    state.profile.resume = null;
    state.profile.resumeName = `${(state.profile.name || 'Candidate').replace(/\s+/g, '_')}_Resume_2026.pdf`;
    persist();
    renderMain();
    showToast('Uploaded resume removed — reverted to profile resume');
  });

  // Drag & Drop Resume Upload / Replacement
  const dropzone = document.getElementById('resumeDropzone');
  if (dropzone) {
    ['dragenter', 'dragover'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
      });
    });
    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) saveUploadedResumeFile(file);
    });
  }

  document.getElementById('profileForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('profName').value.trim();
    state.profile = {
      ...state.profile,
      name,
      initials: getInitials(name),
      email: document.getElementById('profEmail').value.trim(),
      headline: document.getElementById('profHeadline').value.trim(),
      location: document.getElementById('profLocation').value.trim(),
      experience: document.getElementById('profExperience').value.trim(),
      expectedSalary: document.getElementById('profSalary').value.trim(),
      bio: document.getElementById('profBio').value.trim(),
      openToWork: document.getElementById('profOpenToWork').checked,
    };
    persist();
    renderMain();
    showToast('Profile saved — match scores updated!');
  });
}

// Global click delegation
document.addEventListener('click', (e) => {
  const target = e.target;

  // Close notification popover if clicking outside
  const popover = document.getElementById('notifPopover');
  const notifBtn = document.getElementById('notifBtn');
  if (popover && !popover.classList.contains('hidden')) {
    if (!popover.contains(target) && !notifBtn?.contains(target)) {
      popover.classList.add('hidden');
    }
  }

  // Save / bookmark toggle
  const saveEl = target.closest('[data-toggle-save]');
  if (saveEl) {
    e.stopPropagation();
    toggleSave(saveEl.dataset.toggleSave);
    return;
  }

  // Saved Jobs category filter
  const savedCatEl = target.closest('[data-saved-cat]');
  if (savedCatEl) {
    ui.savedCategory = savedCatEl.dataset.savedCat;
    renderMain();
    return;
  }

  // Saved Job personal note editor
  const savedNoteEl = target.closest('[data-edit-saved-note]');
  if (savedNoteEl) {
    e.stopPropagation();
    openSavedNoteModal(savedNoteEl.dataset.editSavedNote);
    return;
  }

  // Quick apply
  const applyEl = target.closest('[data-quick-apply]');
  if (applyEl) {
    e.stopPropagation();
    openApplyModal(applyEl.dataset.quickApply);
    return;
  }

  // Withdraw application
  const withdrawEl = target.closest('[data-withdraw-app]');
  if (withdrawEl) {
    e.stopPropagation();
    const appId = withdrawEl.dataset.withdrawApp;
    state.applications = state.applications.filter((a) => a.id !== appId);
    persist();
    renderMain();
    showToast('Application withdrawn');
    return;
  }

  // Notification actions
  const notifFilterEl = target.closest('[data-notif-filter]');
  if (notifFilterEl) {
    ui.notifFilter = notifFilterEl.dataset.notifFilter;
    renderMain();
    return;
  }

  const openNotifEl = target.closest('[data-open-notif]');
  if (openNotifEl) {
    const n = state.notifications.find((item) => item.id === openNotifEl.dataset.openNotif);
    if (n) {
      n.unread = false;
      persist();
      document.getElementById('notifPopover')?.classList.add('hidden');
      if (n.targetView === 'job-detail' && n.jobId) {
        openJobDetailPage(n.jobId);
      } else {
        navigate(n.targetView || 'applications');
      }
    }
    return;
  }

  const toggleNotifReadEl = target.closest('[data-toggle-notif-read]');
  if (toggleNotifReadEl) {
    e.stopPropagation();
    const n = state.notifications.find((item) => item.id === toggleNotifReadEl.dataset.toggleNotifRead);
    if (n) {
      n.unread = !n.unread;
      persist();
      renderMain();
    }
    return;
  }

  const delNotifEl = target.closest('[data-delete-notif]');
  if (delNotifEl) {
    e.stopPropagation();
    state.notifications = state.notifications.filter((item) => item.id !== delNotifEl.dataset.deleteNotif);
    persist();
    renderMain();
    return;
  }

  // Messaging actions
  const selectConvEl = target.closest('[data-select-conv]');
  if (selectConvEl) {
    ui.activeConvId = selectConvEl.dataset.selectConv;
    markConversationRead(ui.activeConvId);
    persist();
    renderMain();
    scrollChatToBottom();
    return;
  }

  const msgFilterEl = target.closest('[data-msg-filter]');
  if (msgFilterEl) {
    ui.msgFilter = msgFilterEl.dataset.msgFilter;
    renderMain();
    return;
  }

  const quickReplyEl = target.closest('[data-quick-reply]');
  if (quickReplyEl) {
    sendChatMessage(quickReplyEl.dataset.quickReply);
    return;
  }

  const msgJobEl = target.closest('[data-message-job]');
  if (msgJobEl) {
    e.stopPropagation();
    openConversationForJob(msgJobEl.dataset.messageJob);
    return;
  }

  // Interview scheduling actions
  const schedCandEl = target.closest('[data-schedule-cand]');
  if (schedCandEl) {
    openScheduleInterviewModal(schedCandEl.dataset.scheduleCand);
    return;
  }

  const reschedEl = target.closest('[data-reschedule-iv]');
  if (reschedEl) {
    openScheduleInterviewModal(null, reschedEl.dataset.rescheduleIv);
    return;
  }

  const cancelIvEl = target.closest('[data-cancel-iv]');
  if (cancelIvEl) {
    const ivId = cancelIvEl.dataset.cancelIv;
    const iv = (state.interviews || []).find((i) => i.id === ivId);
    state.interviews = (state.interviews || []).filter((i) => i.id !== ivId);
    if (iv) {
      const appMatch = state.applications.find((a) => a.jobId === iv.jobId);
      if (appMatch) appMatch.interviewSlot = null;
      showToast(`Cancelled interview with ${iv.candidateName}`);
    }
    persist();
    renderMain();
    return;
  }

  const copyAddrEl = target.closest('[data-copy-address]');
  if (copyAddrEl) {
    const val = copyAddrEl.dataset.copyAddress;
    navigator.clipboard?.writeText(val).catch(() => {});
    showToast('Office address copied!');
    return;
  }

  const copyIvEl = target.closest('[data-copy-iv-link]');
  if (copyIvEl) {
    const val = copyIvEl.dataset.copyIvLink;
    navigator.clipboard?.writeText(val).catch(() => {});
    showToast('Meeting details copied!');
    return;
  }

  const icsEl = target.closest('[data-download-ics]');
  if (icsEl) {
    const iv = (state.interviews || []).find((i) => i.id === icsEl.dataset.downloadIcs);
    if (iv) downloadInterviewIcs(iv);
    return;
  }

  // Employer Dashboard: review applicant modal (supports direct tab)
  const reviewCandEl = target.closest('[data-review-cand]');
  if (reviewCandEl) {
    openApplicantModal(reviewCandEl.dataset.reviewCand, reviewCandEl.dataset.openTab || 'application');
    return;
  }

  // Employer Dashboard: edit job posting
  const editJobEl = target.closest('[data-edit-job]');
  if (editJobEl) {
    e.stopPropagation();
    openEditJobModal(editJobEl.dataset.editJob);
    return;
  }

  // Employer Dashboard: pause / reopen job posting
  const pauseJobEl = target.closest('[data-toggle-job-pause]');
  if (pauseJobEl) {
    e.stopPropagation();
    const job = state.jobs.find((j) => j.id === pauseJobEl.dataset.toggleJobPause);
    if (job) {
      job.paused = !job.paused;
      persist();
      renderMain();
      showToast(job.paused ? `Paused "${job.title}"` : `Reopened "${job.title}"`);
    }
    return;
  }

  // Employer Dashboard: filter applicant table by clicked job
  const filterEmpJobEl = target.closest('[data-filter-emp-job]');
  if (filterEmpJobEl) {
    ui.empJobFilter = filterEmpJobEl.dataset.filterEmpJob;
    ui.recruiterStageFilter = 'All';
    renderMain();
    document.getElementById('empApplicantsPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  // Delete job (Recruiter Studio)
  const delJobEl = target.closest('[data-delete-job]');
  if (delJobEl) {
    e.stopPropagation();
    const jobId = delJobEl.dataset.deleteJob;
    const job = state.jobs.find((j) => j.id === jobId);
    state.jobs = state.jobs.filter((j) => j.id !== jobId);
    state.savedIds = state.savedIds.filter((id) => id !== jobId);
    persist();
    renderMain();
    if (job) showToast(`Removed "${job.title}"`);
    return;
  }

  // Remove skill
  const remSkillEl = target.closest('[data-remove-skill]');
  if (remSkillEl) {
    const skill = remSkillEl.dataset.removeSkill;
    state.profile.skills = state.profile.skills.filter((s) => s !== skill);
    persist();
    renderMain();
    return;
  }

  // Quick add suggested skill
  const sugSkillEl = target.closest('[data-suggest-skill]');
  if (sugSkillEl) {
    const skill = sugSkillEl.dataset.suggestSkill;
    if (!state.profile.skills.some((s) => s.toLowerCase() === skill.toLowerCase())) {
      state.profile.skills.push(skill);
      persist();
      renderMain();
      showToast(`Added skill: ${skill}`);
    }
    return;
  }

  // Delete work experience entry
  const delExpEl = target.closest('[data-delete-exp]');
  if (delExpEl) {
    state.profile.workHistory = (state.profile.workHistory || []).filter((x) => x.id !== delExpEl.dataset.deleteExp);
    persist();
    renderMain();
    showToast('Experience removed');
    return;
  }

  // Delete achievement entry
  const delAchEl = target.closest('[data-delete-ach]');
  if (delAchEl) {
    state.profile.achievements = (state.profile.achievements || []).filter((x) => x.id !== delAchEl.dataset.deleteAch);
    persist();
    renderMain();
    showToast('Achievement removed');
    return;
  }

  // Delete education entry
  const delEduEl = target.closest('[data-delete-edu]');
  if (delEduEl) {
    state.profile.education = (state.profile.education || []).filter((x) => x.id !== delEduEl.dataset.deleteEdu);
    persist();
    renderMain();
    showToast('Education removed');
    return;
  }

  // Quick search chip
  const chipEl = target.closest('[data-quick-term]');
  if (chipEl) {
    const term = chipEl.dataset.quickTerm;
    if (term === 'Remote') {
      ui.workMode = 'Remote';
      ui.search = '';
    } else {
      ui.search = term;
    }
    renderMain();
    return;
  }

  // Category filter
  const catEl = target.closest('[data-category]');
  if (catEl) {
    ui.category = catEl.dataset.category;
    renderMain();
    return;
  }

  // Work mode filter
  const modeEl = target.closest('[data-work-mode]');
  if (modeEl) {
    ui.workMode = modeEl.dataset.workMode;
    renderMain();
    return;
  }

  // Experience filter
  const expEl = target.closest('[data-experience]');
  if (expEl) {
    ui.experience = expEl.dataset.experience;
    renderMain();
    return;
  }

  // Application stage tab
  const appStageEl = target.closest('[data-app-stage]');
  if (appStageEl) {
    ui.appStageFilter = appStageEl.dataset.appStage;
    renderMain();
    return;
  }

  // Recruiter stage tab
  const recStageEl = target.closest('[data-recruiter-stage]');
  if (recStageEl) {
    ui.recruiterStageFilter = recStageEl.dataset.recruiterStage;
    renderMain();
    return;
  }

  // Admin Dashboard Actions
  const adminTabEl = target.closest('[data-admin-tab]');
  if (adminTabEl) {
    ui.adminTab = adminTabEl.dataset.adminTab;
    ui.adminSearch = '';
    renderMain();
    return;
  }

  const toggleUserEl = target.closest('[data-admin-toggle-user]');
  if (toggleUserEl) {
    const u = (state.adminUsers || []).find((x) => x.id === toggleUserEl.dataset.adminToggleUser);
    if (u) {
      u.status = u.status === 'Active' ? 'Suspended' : 'Active';
      persist();
      renderMain();
      showToast(`${u.name} is now ${u.status}`);
    }
    return;
  }

  const delUserEl = target.closest('[data-admin-delete-user]');
  if (delUserEl) {
    const id = delUserEl.dataset.adminDeleteUser;
    const u = (state.adminUsers || []).find((x) => x.id === id);
    state.adminUsers = (state.adminUsers || []).filter((x) => x.id !== id);
    persist();
    renderMain();
    if (u) showToast(`Removed user ${u.name}`);
    return;
  }

  const verifyCoEl = target.closest('[data-admin-verify-co]');
  if (verifyCoEl) {
    const co = state.companies.find((c) => c.id === verifyCoEl.dataset.adminVerifyCo);
    if (co) {
      co.verified = !co.verified;
      persist();
      renderMain();
      showToast(`${co.name} ${co.verified ? 'verified' : 'set to pending verification'}`);
    }
    return;
  }

  const delCoEl = target.closest('[data-admin-delete-co]');
  if (delCoEl) {
    const id = delCoEl.dataset.adminDeleteCo;
    const co = state.companies.find((c) => c.id === id);
    if (state.companies.length <= 1) {
      showToast('At least one employer must remain.', 'error');
      return;
    }
    state.companies = state.companies.filter((c) => c.id !== id);
    persist();
    renderMain();
    if (co) showToast(`Removed employer ${co.name}`);
    return;
  }

  const repStatusEl = target.closest('[data-admin-report-status]');
  if (repStatusEl) {
    const r = (state.reports || []).find((x) => x.id === repStatusEl.dataset.adminReportStatus);
    if (r) {
      r.status = repStatusEl.dataset.newStatus;
      persist();
      renderMain();
      showToast(`Report marked ${r.status}`);
    }
    return;
  }

  const delRepEl = target.closest('[data-admin-delete-report]');
  if (delRepEl) {
    state.reports = (state.reports || []).filter((x) => x.id !== delRepEl.dataset.adminDeleteReport);
    persist();
    renderMain();
    showToast('Report deleted');
    return;
  }

  // Company directory & full profile actions
  const followCoEl = target.closest('[data-follow-company]');
  if (followCoEl) {
    e.stopPropagation();
    toggleFollowCompany(followCoEl.dataset.followCompany);
    return;
  }

  const compIndEl = target.closest('[data-comp-industry]');
  if (compIndEl) {
    ui.compIndustry = compIndEl.dataset.compIndustry;
    renderMain();
    return;
  }

  const compViewEl = target.closest('[data-comp-view]');
  if (compViewEl) {
    ui.compViewMode = compViewEl.dataset.compView;
    renderMain();
    return;
  }

  const mapSelEl = target.closest('[data-map-select-co]');
  if (mapSelEl) {
    ui.mapSelectedCoId = mapSelEl.dataset.mapSelectCo;
    renderMain();
    return;
  }

  const jumpMapEl = target.closest('[data-jump-map]');
  if (jumpMapEl) {
    e.stopPropagation();
    ui.mapSelectedCoId = jumpMapEl.dataset.jumpMap;
    ui.compViewMode = 'map';
    renderMain();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  const openCoEl = target.closest('[data-open-company]');
  if (openCoEl) {
    openCompanyProfile(openCoEl.dataset.openCompany);
    return;
  }

  // Company -> open rich Company Profile page
  const compJobsEl = target.closest('[data-view-company-jobs]');
  if (compJobsEl) {
    openCompanyProfile(compJobsEl.dataset.viewCompanyJobs);
    return;
  }

  // Nav button
  const navEl = target.closest('[data-nav]');
  if (navEl) {
    navigate(navEl.dataset.nav);
    return;
  }

  // Switch mode button
  const swEl = target.closest('[data-switch-mode]');
  if (swEl) {
    switchMode(swEl.dataset.switchMode);
    return;
  }

  // Job type filter (Dashboard sidebar)
  const typeEl = target.closest('[data-job-type]');
  if (typeEl) {
    ui.jobType = typeEl.dataset.jobType;
    renderMain();
    return;
  }

  // Salary preset pill (Dashboard sidebar)
  const salPresetEl = target.closest('[data-salary-preset]');
  if (salPresetEl) {
    ui.minSalary = Number(salPresetEl.dataset.salaryPreset);
    renderMain();
    return;
  }

  // Remove active dashboard chip
  const clearDashEl = target.closest('[data-clear-dash]');
  if (clearDashEl) {
    const k = clearDashEl.dataset.clearDash;
    if (k === 'location') ui.location = '';
    else if (k === 'minSalary') ui.minSalary = 0;
    else ui[k] = 'All';
    renderMain();
    return;
  }

  // Remove active chip on Job Search Page
  const clearAdvEl = target.closest('[data-clear-adv]');
  if (clearAdvEl) {
    const k = clearAdvEl.dataset.clearAdv;
    if (k === 'advMinSalary') {
      ui.advMinSalary = 0;
    } else if (k === 'advCategory' || k === 'advWorkMode' || k === 'advExperience' || k === 'advJobType') {
      ui[k] = 'All';
    } else {
      ui[k] = '';
    }
    ui.kbdIndex = -1;
    renderMain();
    return;
  }

  // Quick company chip on Job Search Page
  const pickCoEl = target.closest('[data-pick-company]');
  if (pickCoEl) {
    const coName = pickCoEl.dataset.pickCompany;
    ui.advCompany = ui.advCompany.toLowerCase() === coName.toLowerCase() ? '' : coName;
    ui.kbdIndex = -1;
    recordRecentSearch();
    renderMain();
    return;
  }

  // Recent search pill on Job Search Page
  const recentEl = target.closest('[data-apply-recent]');
  if (recentEl) {
    const rs = (state.recentSearches || [])[Number(recentEl.dataset.applyRecent)];
    if (rs) {
      ui.advKeyword = rs.keyword || '';
      ui.advCompany = rs.company || '';
      ui.advLocation = rs.location || '';
      ui.kbdIndex = 0;
      renderMain();
    }
    return;
  }

  // Share job button on Job Information Page
  const shareEl = target.closest('[data-share-job]');
  if (shareEl) {
    const title = shareEl.dataset.shareJob;
    navigator.clipboard?.writeText(window.location.href).catch(() => {});
    showToast(`Link copied for "${title}"`);
    return;
  }

  // Back button on Job Information Page
  const jdBackEl = target.closest('[data-jd-back]');
  if (jdBackEl) {
    navigate(jdBackEl.dataset.jdBack || 'discover');
    return;
  }

  // Breadcrumb category link on Job Information Page
  const jdCatEl = target.closest('[data-jd-cat]');
  if (jdCatEl) {
    ui.category = jdCatEl.dataset.jdCat;
    navigate('discover');
    return;
  }

  // Open full-page Job Information view
  const openJobEl = target.closest('[data-open-job]');
  if (openJobEl) {
    openJobDetailPage(openJobEl.dataset.openJob);
    return;
  }
});

// Topbar static bindings
document.getElementById('brandHome')?.addEventListener('click', (e) => {
  e.preventDefault();
  ui.companyFilter = null;
  navigate(state.mode === 'recruiter' ? 'recruiter' : 'discover');
});

document.getElementById('modeCandidateBtn')?.addEventListener('click', () => switchMode('candidate'));
document.getElementById('modeRecruiterBtn')?.addEventListener('click', () => switchMode('recruiter'));
document.getElementById('modeAdminBtn')?.addEventListener('click', () => switchMode('admin'));
document.getElementById('profileQuickBtn')?.addEventListener('click', () => {
  state.mode = 'candidate';
  navigate('profile');
});

document.getElementById('notifBtn')?.addEventListener('click', (e) => {
  e.stopPropagation();
  document.getElementById('notifPopover')?.classList.toggle('hidden');
});

document.getElementById('markAllReadBtn')?.addEventListener('click', () => {
  state.notifications.forEach((n) => (n.unread = false));
  persist();
  renderNotifications();
  showToast('All notifications marked read');
});

document.getElementById('viewAllNotifsBtn')?.addEventListener('click', () => {
  document.getElementById('notifPopover')?.classList.add('hidden');
  navigate('notifications');
});

document.getElementById('drawerOverlay')?.addEventListener('click', closeDrawer);
document.getElementById('modalOverlay')?.addEventListener('click', closeModal);

// Keyboard accessibility & Search Page Keyboard Navigation
document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  const overlayOpen =
    !document.getElementById('appModal')?.classList.contains('hidden') ||
    !document.getElementById('otpPage')?.classList.contains('hidden') ||
    !document.getElementById('registerPage')?.classList.contains('hidden') ||
    !document.getElementById('loginPage')?.classList.contains('hidden') ||
    !document.getElementById('welcomeScreen')?.classList.contains('hidden') ||
    !document.getElementById('splashScreen')?.classList.contains('is-hidden');

  if (e.key === 'Escape') {
    const splashEl = document.getElementById('splashScreen');
    const loginEl = document.getElementById('loginPage');
    const regEl = document.getElementById('registerPage');
    const otpEl = document.getElementById('otpPage');
    if (splashEl && !splashEl.classList.contains('is-hidden') && !splashEl.classList.contains('is-leaving')) {
      dismissSplash();
    } else if (!document.getElementById('appModal')?.classList.contains('hidden')) {
      closeModal();
    } else if (otpEl && !otpEl.classList.contains('hidden')) {
      closeOtpPage();
    } else if (regEl && !regEl.classList.contains('hidden')) {
      closeRegisterPage();
    } else if (loginEl && !loginEl.classList.contains('hidden')) {
      closeLoginPage();
    } else if (ui.drawerJobId) {
      closeDrawer();
    } else if (state.view === 'search' && ui.kbdIndex >= 0) {
      ui.kbdIndex = -1;
      document.querySelectorAll('#searchResultsList .kbd-selected').forEach((el) => el.classList.remove('kbd-selected'));
    } else {
      document.getElementById('notifPopover')?.classList.add('hidden');
    }
    return;
  }

  // Ctrl+K / Cmd+K or / focuses active search keyword input
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !isTyping)) {
    if (overlayOpen) return;
    const targetInput = document.getElementById('advKeywordInput') || document.getElementById('searchInput');
    if (targetInput) {
      e.preventDefault();
      targetInput.focus();
      targetInput.select?.();
    }
    return;
  }

  // Arrow / Enter / S keyboard navigation on dedicated Job Search page
  if (!overlayOpen && !ui.drawerJobId && state.view === 'search' && !isTyping) {
    const cards = Array.from(document.querySelectorAll('#searchResultsList .job-card'));
    if (e.key === 'ArrowDown' && cards.length > 0) {
      e.preventDefault();
      ui.kbdIndex = Math.min(cards.length - 1, ui.kbdIndex + 1);
      cards.forEach((c, idx) => c.classList.toggle('kbd-selected', idx === ui.kbdIndex));
      cards[ui.kbdIndex]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (e.key === 'ArrowUp' && cards.length > 0) {
      e.preventDefault();
      ui.kbdIndex = Math.max(0, ui.kbdIndex - 1);
      cards.forEach((c, idx) => c.classList.toggle('kbd-selected', idx === ui.kbdIndex));
      cards[ui.kbdIndex]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (e.key === 'Enter' && ui.kbdIndex >= 0 && cards[ui.kbdIndex]) {
      e.preventDefault();
      openJobDetailPage(cards[ui.kbdIndex].dataset.openJob);
    } else if (e.key.toLowerCase() === 's' && ui.kbdIndex >= 0 && cards[ui.kbdIndex]) {
      e.preventDefault();
      toggleSave(cards[ui.kbdIndex].dataset.openJob);
    }
    return;
  }

  if (e.key === '?' && !isTyping && !overlayOpen) {
    e.preventDefault();
    openShortcutsModal();
    return;
  }

  if (e.key === 'Enter' && document.activeElement?.dataset?.openJob) {
    openJobDetailPage(document.activeElement.dataset.openJob);
  }
});

function openShortcutsModal() {
  openModal(`
    <div class="modal-header">
      <div>
        <div class="page-eyebrow">${icon('sparkles', 12)} Power Navigation</div>
        <h2 id="modalTitle">Keyboard Shortcuts</h2>
      </div>
      <button type="button" class="icon-btn" data-close-modal aria-label="Close shortcuts">${icon('x', 18)}</button>
    </div>
    <div class="modal-body" style="display:grid;gap:10px;">
      <div class="shortcut-row"><span>Focus job search</span><kbd>/</kbd></div>
      <div class="shortcut-row"><span>Quick search palette</span><kbd>Ctrl + K</kbd></div>
      <div class="shortcut-row"><span>Move through search results</span><kbd>&uarr; / &darr;</kbd></div>
      <div class="shortcut-row"><span>Open highlighted job</span><kbd>Enter</kbd></div>
      <div class="shortcut-row"><span>Bookmark highlighted job</span><kbd>S</kbd></div>
      <div class="shortcut-row"><span>Open this shortcuts guide</span><kbd>?</kbd></div>
      <div class="shortcut-row"><span>Close modal, drawer, or overlay</span><kbd>Esc</kbd></div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-primary btn-sm" data-close-modal>Got it</button>
    </div>
  `);
}

// ============================================================================
// Splash Screen Controller
// ============================================================================

let splashTimers = [];

function clearSplashTimers() {
  splashTimers.forEach((id) => clearTimeout(id));
  splashTimers = [];
}

function dismissSplash() {
  const splash = document.getElementById('splashScreen');
  if (!splash || splash.classList.contains('is-leaving') || splash.classList.contains('is-hidden')) return;

  clearSplashTimers();
  const bar = document.getElementById('splashBar');
  if (bar) bar.style.width = '100%';

  // Ensure welcome screen sits cleanly beneath splash before fade-out
  if (!state.hasEntered) {
    showWelcomeScreen(false);
  }

  splash.classList.add('is-leaving');
  if (state.hasEntered) {
    document.body.classList.remove('no-scroll');
  }

  const hideTimer = setTimeout(() => {
    splash.classList.add('is-hidden');
  }, 660);
  splashTimers.push(hideTimer);
}

function playSplashScreen() {
  const splash = document.getElementById('splashScreen');
  if (!splash) return;

  clearSplashTimers();

  // Reset animations cleanly for replay
  splash.classList.remove('is-hidden', 'is-leaving');
  document.body.classList.add('no-scroll');

  // Trigger CSS entrance animation restart on replay
  const content = splash.querySelector('.splash-content');
  if (content) {
    const clone = content.cloneNode(true);
    content.replaceWith(clone);
  }

  const freshLogo = document.getElementById('splashLogo');
  const freshBar = document.getElementById('splashBar');
  const freshStatus = document.getElementById('splashStatus');
  if (freshLogo) freshLogo.innerHTML = brandLogoSvg(62);
  if (freshBar) freshBar.style.width = '0%';
  if (freshStatus) freshStatus.textContent = 'Preparing curated roles…';

  const updateStep = (pct, text, delay) => {
    splashTimers.push(
      setTimeout(() => {
        const b = document.getElementById('splashBar');
        const s = document.getElementById('splashStatus');
        if (b) b.style.width = `${pct}%`;
        if (s && text) {
          s.style.opacity = '0';
          const swapTimer = setTimeout(() => {
            s.textContent = text;
            s.style.opacity = '1';
          }, 140);
          splashTimers.push(swapTimer);
        }
      }, delay)
    );
  };

  const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) {
    updateStep(100, 'Welcome to JOBORA', 150);
    splashTimers.push(setTimeout(dismissSplash, 900));
    return;
  }

  updateStep(38, 'Preparing curated roles…', 220);
  updateStep(74, 'Matching your profile skills…', 1050);
  updateStep(100, 'Welcome to JOBORA', 1850);
  splashTimers.push(setTimeout(dismissSplash, 2600));
}

// ============================================================================
// Welcome Screen & Auth Modals (Log In / Sign Up / Get Started)
// ============================================================================

function populateWelcomeAssets() {
  const welcomeLogo = document.getElementById('welcomeLogo');
  const arrowHost = document.getElementById('welcomeArrowIcon');
  const loginIconHost = document.getElementById('welcomeLoginIcon');
  const signupIconHost = document.getElementById('welcomeSignupIcon');
  if (welcomeLogo) welcomeLogo.innerHTML = brandLogoSvg(36);
  if (arrowHost) arrowHost.innerHTML = icon('arrowRight', 18);
  if (loginIconHost) loginIconHost.innerHTML = icon('logIn', 17);
  if (signupIconHost) signupIconHost.innerHTML = icon('userPlus', 17);
}

function showWelcomeScreen(scrollReset = true) {
  populateWelcomeAssets();
  const welcome = document.getElementById('welcomeScreen');
  if (!welcome) return;
  welcome.classList.remove('hidden', 'is-leaving');
  if (scrollReset) welcome.scrollTop = 0;
  document.body.classList.add('no-scroll');
}

function enterApp(toastMessage = null) {
  state.hasEntered = true;
  persist();
  renderMain();

  const welcome = document.getElementById('welcomeScreen');
  if (welcome && !welcome.classList.contains('hidden')) {
    welcome.classList.add('is-leaving');
    setTimeout(() => {
      welcome.classList.add('hidden');
      welcome.classList.remove('is-leaving');
      document.body.classList.remove('no-scroll');
    }, 430);
  } else {
    document.body.classList.remove('no-scroll');
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (toastMessage) showToast(toastMessage);
}

// ============================================================================
// Secure Hashing & Dedicated Login Page (Email, Password, Forgot Password)
// ============================================================================

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 30;

let failedAttempts = 0;
let lockoutUntil = 0;
let lockoutTimerId = null;
let resendTimerId = null;

async function hashPassword(plain) {
  try {
    if (window.crypto?.subtle) {
      const data = new TextEncoder().encode(`jobora_salt_v1:${plain}`);
      const buf = await window.crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below if subtle crypto unavailable (e.g. insecure context)
  }
  let h = 2166136261;
  const s = `jobora_salt_v1:${plain}`;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}`;
}

function populateLoginPageAssets() {
  const set = (id, html) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  };
  set('loginPageLogo', brandLogoSvg(36));
  set('loginBackIcon', icon('arrowLeft', 15));
  set('loginShieldIcon', icon('shield', 15));
  set('secIcon1', icon('lock', 17));
  set('secIcon2', icon('alertTriangle', 17));
  set('secIcon3', icon('key', 17));
  set('lockoutIcon', icon('alertTriangle', 17));
  set('lpEmailIcon', icon('mail', 16));
  set('lpLockIcon', icon('lock', 16));
  set('lpTogglePwBtn', icon('eye', 16));
  set('lpCapsWarning', `${icon('alertTriangle', 13)} Caps Lock is ON`);
  set('lpTrustNote', `${icon('shield', 14)} Credentials are hashed locally and never stored in plain text.`);
  set('forgotBackIcon', icon('arrowLeft', 14));
  set('forgotKeyIcon', icon('key', 22));
  set('fpEmailIcon', icon('mail', 16));
  set('forgotSuccessIcon', icon('checkCircle', 24));
}

function clearLockoutTimer() {
  if (lockoutTimerId) {
    clearInterval(lockoutTimerId);
    lockoutTimerId = null;
  }
}

function clearResendTimer() {
  if (resendTimerId) {
    clearInterval(resendTimerId);
    resendTimerId = null;
  }
}

function updateLockoutUI() {
  const banner = document.getElementById('loginLockoutBanner');
  const text = document.getElementById('lockoutText');
  const submitBtn = document.getElementById('lpSubmitBtn');
  const remaining = Math.ceil((lockoutUntil - Date.now()) / 1000);

  if (remaining > 0) {
    banner?.classList.remove('hidden');
    if (text) text.textContent = `Please wait ${remaining}s before trying again.`;
    if (submitBtn) submitBtn.disabled = true;
    return true;
  }

  clearLockoutTimer();
  banner?.classList.add('hidden');
  if (submitBtn) submitBtn.disabled = false;
  if (failedAttempts >= MAX_LOGIN_ATTEMPTS) {
    failedAttempts = 0;
    const hint = document.getElementById('lpAttemptHint');
    if (hint) hint.textContent = '';
  }
  return false;
}

function startLockout() {
  lockoutUntil = Date.now() + LOCKOUT_SECONDS * 1000;
  clearLockoutTimer();
  updateLockoutUI();
  lockoutTimerId = setInterval(updateLockoutUI, 1000);
}

function showForgotPasswordPanel() {
  document.getElementById('loginViewPanel')?.classList.add('hidden');
  document.getElementById('forgotViewPanel')?.classList.remove('hidden');
  document.getElementById('forgotFormWrap')?.classList.remove('hidden');
  document.getElementById('forgotSuccessWrap')?.classList.add('hidden');
  document.getElementById('forgotError')?.classList.add('hidden');

  const emailVal = document.getElementById('lpEmail')?.value.trim() || state.authUser?.email || '';
  const fpEmail = document.getElementById('fpEmail');
  if (fpEmail) {
    fpEmail.value = emailVal;
    fpEmail.focus();
  }
}

function showSignInPanel() {
  clearResendTimer();
  document.getElementById('forgotViewPanel')?.classList.add('hidden');
  document.getElementById('loginViewPanel')?.classList.remove('hidden');
  document.getElementById('lpEmail')?.focus();
}

function openLoginPage(startOnForgot = false) {
  populateLoginPageAssets();
  const page = document.getElementById('loginPage');
  if (!page) return;

  // Hide welcome screen smoothly behind login page
  page.classList.remove('hidden');
  page.scrollTop = 0;
  document.body.classList.add('no-scroll');

  // Clear stale errors
  document.getElementById('loginPageAlert')?.classList.add('hidden');
  document.getElementById('lpEmailError')?.classList.add('hidden');
  document.getElementById('lpPasswordError')?.classList.add('hidden');
  document.getElementById('lpEmail')?.classList.remove('is-invalid');
  document.getElementById('lpPassword')?.classList.remove('is-invalid');

  const lpEmail = document.getElementById('lpEmail');
  if (lpEmail && !lpEmail.value && state.authUser?.email) {
    lpEmail.value = state.authUser.email;
  }

  const backLabel = document.querySelector('#loginBackBtn span:last-child');
  if (backLabel) {
    backLabel.textContent = state.hasEntered ? 'Back to JOBORA' : 'Back to Welcome';
  }

  updateLockoutUI();

  if (startOnForgot) {
    showForgotPasswordPanel();
  } else {
    showSignInPanel();
  }
}

function closeLoginPage() {
  clearResendTimer();
  document.getElementById('loginPage')?.classList.add('hidden');
  const welcomeVisible = !document.getElementById('welcomeScreen')?.classList.contains('hidden');
  if (!welcomeVisible && !ui.drawerJobId) {
    document.body.classList.remove('no-scroll');
  }
}

function openLoginModal() {
  openLoginPage(false);
}

// Login Page Event Wiring
document.getElementById('loginBackBtn')?.addEventListener('click', closeLoginPage);
document.getElementById('lpForgotBtn')?.addEventListener('click', showForgotPasswordPanel);
document.getElementById('forgotBackBtn')?.addEventListener('click', showSignInPanel);
document.getElementById('fpReturnLoginBtn')?.addEventListener('click', showSignInPanel);

document.getElementById('lpGoSignupBtn')?.addEventListener('click', () => {
  openSignupModal();
});

document.getElementById('lpTogglePwBtn')?.addEventListener('click', (e) => {
  const input = document.getElementById('lpPassword');
  if (!input) return;
  const isHidden = input.type === 'password';
  input.type = isHidden ? 'text' : 'password';
  e.currentTarget.innerHTML = icon(isHidden ? 'eyeOff' : 'eye', 16);
});

// Live Caps Lock warning
const lpPasswordInput = document.getElementById('lpPassword');
const updateCapsWarning = (e) => {
  const warning = document.getElementById('lpCapsWarning');
  if (!warning || !e.getModifierState) return;
  warning.classList.toggle('hidden', !e.getModifierState('CapsLock'));
};
lpPasswordInput?.addEventListener('keydown', updateCapsWarning);
lpPasswordInput?.addEventListener('keyup', updateCapsWarning);
lpPasswordInput?.addEventListener('blur', () => {
  document.getElementById('lpCapsWarning')?.classList.add('hidden');
});

// Clear field errors while typing
document.getElementById('lpEmail')?.addEventListener('input', (e) => {
  e.target.classList.remove('is-invalid');
  document.getElementById('lpEmailError')?.classList.add('hidden');
  document.getElementById('loginPageAlert')?.classList.add('hidden');
});
lpPasswordInput?.addEventListener('input', (e) => {
  e.target.classList.remove('is-invalid');
  document.getElementById('lpPasswordError')?.classList.add('hidden');
  document.getElementById('loginPageAlert')?.classList.add('hidden');
});

// Secure Login Submit Handler
document.getElementById('loginPageForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (updateLockoutUI()) return;

  const emailEl = document.getElementById('lpEmail');
  const pwEl = document.getElementById('lpPassword');
  const emailErr = document.getElementById('lpEmailError');
  const pwErr = document.getElementById('lpPasswordError');
  const alertBox = document.getElementById('loginPageAlert');
  const hint = document.getElementById('lpAttemptHint');
  const submitBtn = document.getElementById('lpSubmitBtn');
  const submitLabel = document.getElementById('lpSubmitLabel');
  const spinner = document.getElementById('lpSpinner');

  const email = emailEl.value.trim();
  const password = pwEl.value;
  let valid = true;

  if (!EMAIL_RE.test(email)) {
    emailEl.classList.add('is-invalid');
    emailErr.textContent = 'Enter a valid email address (e.g. name@domain.com).';
    emailErr.classList.remove('hidden');
    valid = false;
  }

  if (!password || password.length < 6) {
    pwEl.classList.add('is-invalid');
    pwErr.textContent = 'Password must be at least 6 characters.';
    pwErr.classList.remove('hidden');
    valid = false;
  }

  if (!valid) return;

  // Loading state
  submitBtn.disabled = true;
  spinner?.classList.remove('hidden');
  submitLabel.textContent = 'Verifying…';

  const submittedHash = await hashPassword(password);
  await new Promise((r) => setTimeout(r, 420));

  spinner?.classList.add('hidden');
  submitLabel.textContent = 'Sign In Securely';
  submitBtn.disabled = false;

  // Verify against stored hashed password if this exact account was signed up
  const matchesStoredAccount =
    state.authUser &&
    state.authUser.email.toLowerCase() === email.toLowerCase() &&
    state.authUser.passwordHash;

  if (matchesStoredAccount && state.authUser.passwordHash !== submittedHash) {
    failedAttempts += 1;
    const left = MAX_LOGIN_ATTEMPTS - failedAttempts;
    alertBox.textContent = 'Incorrect password for this account. Please try again or use Forgot password.';
    alertBox.classList.remove('hidden');
    pwEl.classList.add('is-invalid');
    pwEl.value = '';
    pwEl.focus();

    if (left <= 0) {
      if (hint) hint.textContent = '';
      startLockout();
    } else if (hint) {
      hint.textContent = `${left} ${left === 1 ? 'attempt' : 'attempts'} left`;
    }
    return;
  }

  // Success
  failedAttempts = 0;
  if (hint) hint.textContent = '';

  const displayName =
    state.authUser && state.authUser.email.toLowerCase() === email.toLowerCase()
      ? state.authUser.name
      : email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const activeRole =
    state.authUser && state.authUser.email.toLowerCase() === email.toLowerCase()
      ? state.authUser.role
      : state.mode;

  state.authUser = {
    name: displayName,
    email,
    role: activeRole,
    passwordHash: submittedHash,
  };
  state.profile = {
    ...state.profile,
    name: displayName,
    initials: getInitials(displayName),
    email,
  };
  state.mode = activeRole;
  state.view = activeRole === 'admin' ? 'admin' : activeRole === 'recruiter' ? 'recruiter' : 'discover';
  registerUserInAdminList({ name: displayName, email, role: activeRole, location: state.profile.location, verified: Boolean(state.authUser?.verified) });
  await createSessionToken(state.authUser);
  pwEl.value = '';

  closeLoginPage();
  enterApp(`Signed in securely as ${displayName}`);
});

// Forgot Password Submit Handler
function startResendCountdown() {
  const btn = document.getElementById('fpResendBtn');
  if (!btn) return;
  let sec = 30;
  btn.disabled = true;
  btn.textContent = `Resend link (${sec}s)`;
  clearResendTimer();
  resendTimerId = setInterval(() => {
    sec -= 1;
    if (sec <= 0) {
      clearResendTimer();
      btn.disabled = false;
      btn.textContent = 'Resend recovery link';
    } else {
      btn.textContent = `Resend link (${sec}s)`;
    }
  }, 1000);
}

document.getElementById('forgotForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const email = document.getElementById('fpEmail').value.trim();
  const err = document.getElementById('forgotError');

  if (!EMAIL_RE.test(email)) {
    err.textContent = 'Please enter a valid email address to receive your reset link.';
    err.classList.remove('hidden');
    return;
  }

  err.classList.add('hidden');
  document.getElementById('fpSentEmail').textContent = email;
  document.getElementById('forgotFormWrap')?.classList.add('hidden');
  document.getElementById('forgotSuccessWrap')?.classList.remove('hidden');
  startResendCountdown();
  showToast('Password recovery link sent');
});

document.getElementById('fpResendBtn')?.addEventListener('click', () => {
  startResendCountdown();
  showToast('Recovery link resent!');
});

// ============================================================================
// Dedicated Registration Page (Separate Job Seeker & Employer Forms)
// ============================================================================

let selectedSeekerResume = '';

function evaluatePasswordStrength(pw = '') {
  if (!pw) return { cls: '', label: 'Enter password' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;

  if (score <= 2) return { cls: 'weak', label: 'Weak' };
  if (score <= 3) return { cls: 'fair', label: 'Fair' };
  return { cls: 'strong', label: 'Strong' };
}

function bindPasswordStrength(inputId, fillId, labelId) {
  document.getElementById(inputId)?.addEventListener('input', (e) => {
    const { cls, label } = evaluatePasswordStrength(e.target.value);
    const fill = document.getElementById(fillId);
    const txt = document.getElementById(labelId);
    if (fill) fill.className = `pw-strength-fill ${cls}`.trim();
    if (txt) txt.textContent = label;
  });
}

function populateRegisterAssets() {
  const set = (id, html) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  };
  set('regPageLogo', brandLogoSvg(36));
  set('regBackIcon', icon('arrowLeft', 15));
  set('tabSeekerIcon', icon('user', 19));
  set('tabEmployerIcon', icon('building', 19));
  set('seekerBannerIcon', icon('sparkles', 16));
  set('employerBannerIcon', icon('briefcase', 16));
  set('skLockIcon', icon('lock', 16));
  set('emLockIcon', icon('lock', 16));
  set('skFileIcon', icon('fileText', 17));
  document.querySelectorAll('[data-reg-toggle]').forEach((btn) => {
    btn.innerHTML = icon('eye', 16);
  });
}

function switchRegisterTab(tab) {
  const isSeeker = tab === 'seeker';
  document.getElementById('tabSeekerBtn')?.classList.toggle('active', isSeeker);
  document.getElementById('tabSeekerBtn')?.setAttribute('aria-selected', String(isSeeker));
  document.getElementById('tabEmployerBtn')?.classList.toggle('active', !isSeeker);
  document.getElementById('tabEmployerBtn')?.setAttribute('aria-selected', String(!isSeeker));

  document.getElementById('seekerRegisterForm')?.classList.toggle('hidden', !isSeeker);
  document.getElementById('employerRegisterForm')?.classList.toggle('hidden', isSeeker);

  const badgeIcon = document.getElementById('regBadgeIcon');
  const badgeText = document.getElementById('regBadgeText');
  const headline = document.getElementById('regPanelHeadline');
  const desc = document.getElementById('regPanelDesc');
  const list = document.getElementById('regBenefitsList');

  if (isSeeker) {
    if (badgeIcon) badgeIcon.innerHTML = icon('user', 14);
    if (badgeText) badgeText.textContent = 'Job Seeker Onboarding';
    if (headline) headline.textContent = 'Launch your dream career faster';
    if (desc) desc.textContent = 'Build your talent profile once, unlock real-time skill match scores, and apply to verified companies in one click.';
    if (list) {
      list.innerHTML = `
        <li>
          <span class="auth-sec-icon">${icon('sparkles', 17)}</span>
          <div><strong>Personalized Match Scores</strong><span>Your skills automatically rank the best-fitting roles first.</span></div>
        </li>
        <li>
          <span class="auth-sec-icon">${icon('send', 17)}</span>
          <div><strong>One-Click Applications</strong><span>Save your resume once and apply in seconds.</span></div>
        </li>
        <li>
          <span class="auth-sec-icon">${icon('trendingUp', 17)}</span>
          <div><strong>Live Stage Tracking</strong><span>Follow every interview and offer update in one place.</span></div>
        </li>
      `;
    }
  } else {
    if (badgeIcon) badgeIcon.innerHTML = icon('building', 14);
    if (badgeText) badgeText.textContent = 'Employer Onboarding';
    if (headline) headline.textContent = 'Hire standout talent with confidence';
    if (desc) desc.textContent = 'Create your verified company page, publish open positions instantly, and manage candidates in Recruiter Studio.';
    if (list) {
      list.innerHTML = `
        <li>
          <span class="auth-sec-icon">${icon('shield', 17)}</span>
          <div><strong>Instant Company Listing</strong><span>Your brand appears immediately in the JOBORA directory.</span></div>
        </li>
        <li>
          <span class="auth-sec-icon">${icon('plus', 17)}</span>
          <div><strong>Live Job Publishing</strong><span>Post open roles that reach matching candidates right away.</span></div>
        </li>
        <li>
          <span class="auth-sec-icon">${icon('users', 17)}</span>
          <div><strong>Smart Pipeline Studio</strong><span>Review applicants and update hiring stages effortlessly.</span></div>
        </li>
      `;
    }
  }
}

function openRegisterPage(initialTab = 'seeker') {
  populateRegisterAssets();
  const page = document.getElementById('registerPage');
  if (!page) return;

  // Hide login page behind if transitioning from Login
  document.getElementById('loginPage')?.classList.add('hidden');
  document.getElementById('seekerError')?.classList.add('hidden');
  document.getElementById('employerError')?.classList.add('hidden');

  const backLabel = document.querySelector('#registerBackBtn span:last-child');
  if (backLabel) {
    backLabel.textContent = state.hasEntered ? 'Back to JOBORA' : 'Back to Welcome';
  }

  switchRegisterTab(initialTab);
  page.classList.remove('hidden');
  page.scrollTop = 0;
  document.body.classList.add('no-scroll');
}

function closeRegisterPage() {
  document.getElementById('registerPage')?.classList.add('hidden');
  const welcomeVisible = !document.getElementById('welcomeScreen')?.classList.contains('hidden');
  const loginVisible = !document.getElementById('loginPage')?.classList.contains('hidden');
  if (!welcomeVisible && !loginVisible && !ui.drawerJobId) {
    document.body.classList.remove('no-scroll');
  }
}

function openSignupModal() {
  openRegisterPage(state.mode === 'recruiter' ? 'employer' : 'seeker');
}

// Password strength meters
bindPasswordStrength('skPassword', 'skStrengthFill', 'skStrengthLabel');
bindPasswordStrength('emPassword', 'emStrengthFill', 'emStrengthLabel');

// Password visibility toggles inside registration forms
document.querySelectorAll('[data-reg-toggle]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.regToggle);
    if (!input) return;
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    btn.innerHTML = icon(isHidden ? 'eyeOff' : 'eye', 16);
  });
});

// Tab switchers
document.getElementById('tabSeekerBtn')?.addEventListener('click', () => switchRegisterTab('seeker'));
document.getElementById('tabEmployerBtn')?.addEventListener('click', () => switchRegisterTab('employer'));
document.getElementById('registerBackBtn')?.addEventListener('click', closeRegisterPage);
document.getElementById('regGoLoginBtn')?.addEventListener('click', () => {
  closeRegisterPage();
  openLoginPage(false);
});

// Seeker Resume File Picker
document.getElementById('skResumeInput')?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) {
    selectedSeekerResume = file.name;
    const label = document.getElementById('skResumeName');
    if (label) label.textContent = selectedSeekerResume;
  }
});

// Job Seeker Registration Submit
document.getElementById('seekerRegisterForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errBox = document.getElementById('seekerError');
  const showErr = (msg) => {
    errBox.textContent = msg;
    errBox.classList.remove('hidden');
    errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const name = document.getElementById('skName').value.trim();
  const email = document.getElementById('skEmail').value.trim();
  const password = document.getElementById('skPassword').value;
  const confirmPw = document.getElementById('skConfirmPw').value;
  const headline = document.getElementById('skHeadline').value.trim();
  const location = document.getElementById('skLocation').value.trim();
  const workPref = document.getElementById('skWorkPref').value;
  const experience = document.getElementById('skExperience').value;
  const expectedSalary = document.getElementById('skSalary').value.trim() || '$70k – $95k';
  const skills = document
    .getElementById('skSkills')
    .value.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const terms = document.getElementById('skTerms').checked;

  if (name.length < 2) return showErr('Please enter your full name.');
  if (!EMAIL_RE.test(email)) return showErr('Please enter a valid email address.');
  if (password.length < 6) return showErr('Password must be at least 6 characters long.');
  if (password !== confirmPw) return showErr('Passwords do not match. Please re-enter.');
  if (!headline) return showErr('Please enter your target job title or headline.');
  if (!location) return showErr('Please enter your city or preferred location.');
  if (skills.length === 0) return showErr('Please add at least one key skill (comma-separated).');
  if (!terms) return showErr('Please accept the Terms of Service & Privacy Policy.');

  errBox.classList.add('hidden');
  const passwordHash = await hashPassword(password);

  state.authUser = { name, email, role: 'candidate', passwordHash, verified: false };
  state.profile = {
    ...state.profile,
    name,
    initials: getInitials(name),
    email,
    headline: `${headline} • ${workPref}`,
    location,
    experience,
    expectedSalary,
    skills,
    resumeName: selectedSeekerResume || state.profile.resumeName,
    openToWork: true,
  };
  state.mode = 'candidate';
  state.view = 'discover';
  registerUserInAdminList({ name, email, role: 'candidate', location, verified: false });
  await createSessionToken(state.authUser);
  persist();

  addNotification(`Welcome to JOBORA, ${name}! Job match scores are calibrated to your ${skills.length} skills.`, 'match');
  closeRegisterPage();
  openOtpPage({
    channel: 'email',
    prefillEmail: email,
    contextText: `Verify your new Job Seeker account via email or mobile number.`,
    successToast: `Verified! Welcome to JOBORA, ${name}.`,
    enterOnSuccess: true,
  });
});

// Employer Registration Submit
document.getElementById('employerRegisterForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errBox = document.getElementById('employerError');
  const showErr = (msg) => {
    errBox.textContent = msg;
    errBox.classList.remove('hidden');
    errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const name = document.getElementById('emName').value.trim();
  const email = document.getElementById('emEmail').value.trim();
  const password = document.getElementById('emPassword').value;
  const confirmPw = document.getElementById('emConfirmPw').value;
  const companyName = document.getElementById('emCompany').value.trim();
  const industry = document.getElementById('emIndustry').value;
  const size = document.getElementById('emSize').value;
  const location = document.getElementById('emLocation').value.trim();
  const website = document.getElementById('emWebsite').value.trim();
  const about = document.getElementById('emAbout').value.trim();
  const terms = document.getElementById('emTerms').checked;

  if (name.length < 2) return showErr('Please enter your full name.');
  if (!EMAIL_RE.test(email)) return showErr('Please enter a valid work email address.');
  if (password.length < 6) return showErr('Password must be at least 6 characters long.');
  if (password !== confirmPw) return showErr('Passwords do not match. Please re-enter.');
  if (companyName.length < 2) return showErr('Please enter your company name.');
  if (!location) return showErr('Please enter your company headquarters or city.');
  if (about.length < 10) return showErr('Please add a brief description about your company.');
  if (!terms) return showErr('Please confirm employer authorization & terms.');

  errBox.classList.add('hidden');
  const passwordHash = await hashPassword(password);

  // Add the newly registered company live into JOBORA directory
  const slug = companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `company-${Date.now()}`;
  const companyId = state.companies.some((c) => c.id === slug) ? `${slug}-${Date.now().toString().slice(-4)}` : slug;
  state.companies.unshift({
    id: companyId,
    name: companyName,
    initials: getInitials(companyName),
    gradient: 'linear-gradient(135deg, #1E40AF 0%, #0EA5E9 100%)',
    industry,
    location,
    size,
    rating: 5.0,
    verified: true,
    founded: String(new Date().getFullYear()),
    about,
    website: website || `${slug}.example`,
  });

  state.authUser = { name, email, role: 'recruiter', companyId, companyName, passwordHash, verified: false };
  state.profile = {
    ...state.profile,
    name,
    initials: getInitials(name),
    email,
    headline: `Hiring Lead at ${companyName}`,
    location,
  };
  state.mode = 'recruiter';
  state.view = 'recruiter';
  registerUserInAdminList({ name, email, role: 'recruiter', location, verified: false });
  await createSessionToken(state.authUser);
  persist();

  addNotification(`${companyName} is now live on JOBORA! Post your first role from Recruiter Studio.`, 'posted');
  closeRegisterPage();
  openOtpPage({
    channel: 'email',
    prefillEmail: email,
    contextText: `Verify your Employer account for ${companyName} via work email or mobile number.`,
    successToast: `${companyName} verified — welcome to Recruiter Studio!`,
    enterOnSuccess: true,
  });
});

// ============================================================================
// Dedicated OTP Verification Page (Email or Mobile Number)
// ============================================================================

const OTP_EXPIRY_SECONDS = 300;
const OTP_RESEND_SECONDS = 60;
const OTP_MAX_ATTEMPTS = 5;

const otpState = {
  channel: 'email', // 'email' | 'mobile'
  target: '',
  code: '',
  expiresAt: 0,
  attempts: 0,
  expiryTimerId: null,
  resendTimerId: null,
  autoAdvanceTimerId: null,
  successToast: 'Account verified successfully!',
  enterOnSuccess: true,
};

function generateSixDigitOtp() {
  try {
    if (window.crypto?.getRandomValues) {
      const arr = new Uint32Array(1);
      window.crypto.getRandomValues(arr);
      return String(arr[0] % 1000000).padStart(6, '0');
    }
  } catch {
    // Fallback below
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

function maskEmail(email = '') {
  const [user, domain] = email.split('@');
  if (!domain) return email;
  const shown = user.length <= 2 ? user[0] : user.slice(0, 2);
  return `${shown}${'*'.repeat(Math.max(2, Math.min(5, user.length - shown.length)))}@${domain}`;
}

function maskPhone(cc, digits) {
  const clean = digits.replace(/\D/g, '');
  const tail = clean.slice(-4);
  return `${cc} ${'•'.repeat(Math.max(4, clean.length - 4))}${tail}`;
}

function clearOtpTimers() {
  if (otpState.expiryTimerId) {
    clearInterval(otpState.expiryTimerId);
    otpState.expiryTimerId = null;
  }
  if (otpState.resendTimerId) {
    clearInterval(otpState.resendTimerId);
    otpState.resendTimerId = null;
  }
  if (otpState.autoAdvanceTimerId) {
    clearTimeout(otpState.autoAdvanceTimerId);
    otpState.autoAdvanceTimerId = null;
  }
}

function populateOtpAssets() {
  const set = (id, html) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  };
  set('otpPageLogo', brandLogoSvg(36));
  set('otpBackIcon', icon('arrowLeft', 15));
  set('otpShieldIcon', icon('shield', 15));
  set('otpSec1', icon('mail', 17));
  set('otpSec2', icon('clock', 17));
  set('otpSec3', icon('checkCircle', 17));
  set('otpHeroIcon', icon('shield', 24));
  set('otpChanEmailIcon', icon('mail', 16));
  set('otpChanMobileIcon', icon('smartphone', 16));
  set('otpEmailLeadIcon', icon('mail', 16));
  set('otpSendNote', `${icon('lock', 13)} Simulated local OTP for instant testing — never leaves your browser.`);
  set('otpChangeIcon', icon('arrowLeft', 14));
  set('otpSuccessIcon', icon('checkCircle', 32));
  set('lpOtpIcon', icon('smartphone', 16));
}

function setOtpChannel(channel) {
  otpState.channel = channel;
  const isEmail = channel === 'email';
  document.getElementById('otpChanEmailBtn')?.classList.toggle('active', isEmail);
  document.getElementById('otpChanEmailBtn')?.setAttribute('aria-selected', String(isEmail));
  document.getElementById('otpChanMobileBtn')?.classList.toggle('active', !isEmail);
  document.getElementById('otpChanMobileBtn')?.setAttribute('aria-selected', String(!isEmail));

  document.getElementById('otpEmailGroup')?.classList.toggle('hidden', !isEmail);
  document.getElementById('otpMobileGroup')?.classList.toggle('hidden', isEmail);
  document.getElementById('otpSendError')?.classList.add('hidden');
}

function getOtpInputs() {
  return Array.from(document.querySelectorAll('#otpDigitGrid .otp-digit'));
}

function clearOtpDigits() {
  getOtpInputs().forEach((inp) => {
    inp.value = '';
    inp.classList.remove('filled', 'is-invalid');
  });
}

function fillOtpDigits(code) {
  const digits = String(code).replace(/\D/g, '').slice(0, 6).split('');
  const inputs = getOtpInputs();
  inputs.forEach((inp, idx) => {
    inp.value = digits[idx] || '';
    inp.classList.toggle('filled', Boolean(digits[idx]));
    inp.classList.remove('is-invalid');
  });
  const focusIdx = Math.min(digits.length, 5);
  inputs[focusIdx]?.focus();
}

function startOtpCountdowns() {
  if (otpState.expiryTimerId) clearInterval(otpState.expiryTimerId);
  if (otpState.resendTimerId) clearInterval(otpState.resendTimerId);

  const expiryEl = document.getElementById('otpExpiryText');
  const resendBtn = document.getElementById('otpResendBtn');

  const tickExpiry = () => {
    const secs = Math.max(0, Math.ceil((otpState.expiresAt - Date.now()) / 1000));
    const m = String(Math.floor(secs / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    if (expiryEl) {
      if (secs > 0) {
        expiryEl.textContent = `Code expires in ${m}:${s}`;
        expiryEl.classList.remove('expired');
      } else {
        expiryEl.textContent = 'Code expired — please resend';
        expiryEl.classList.add('expired');
        clearInterval(otpState.expiryTimerId);
        otpState.expiryTimerId = null;
      }
    }
  };
  tickExpiry();
  otpState.expiryTimerId = setInterval(tickExpiry, 1000);

  let resendLeft = OTP_RESEND_SECONDS;
  if (resendBtn) {
    resendBtn.disabled = true;
    resendBtn.textContent = `Resend in ${resendLeft}s`;
  }
  otpState.resendTimerId = setInterval(() => {
    resendLeft -= 1;
    if (resendLeft <= 0) {
      clearInterval(otpState.resendTimerId);
      otpState.resendTimerId = null;
      if (resendBtn) {
        resendBtn.disabled = false;
        resendBtn.innerHTML = `${icon('refresh', 13)} Resend OTP`;
      }
    } else if (resendBtn) {
      resendBtn.textContent = `Resend in ${resendLeft}s`;
    }
  }, 1000);
}

function issueNewOtp(targetMasked) {
  otpState.code = generateSixDigitOtp();
  otpState.expiresAt = Date.now() + OTP_EXPIRY_SECONDS * 1000;
  otpState.attempts = 0;

  document.getElementById('otpMaskedTarget').textContent = targetMasked;
  document.getElementById('otpDemoCode').textContent = otpState.code;
  document.getElementById('otpVerifyError')?.classList.add('hidden');
  document.getElementById('otpAttemptsLeft').textContent = '';
  document.getElementById('otpVerifyBtn').disabled = false;
  clearOtpDigits();

  document.getElementById('otpStepSend')?.classList.add('hidden');
  document.getElementById('otpStepSuccess')?.classList.add('hidden');
  document.getElementById('otpStepVerify')?.classList.remove('hidden');

  startOtpCountdowns();
  setTimeout(() => getOtpInputs()[0]?.focus(), 80);
  showToast(`Demo OTP sent to ${targetMasked}: ${otpState.code}`);
}

function openOtpPage(options = {}) {
  populateOtpAssets();
  clearOtpTimers();

  const page = document.getElementById('otpPage');
  if (!page) return;

  otpState.successToast = options.successToast || 'Identity verified successfully!';
  otpState.enterOnSuccess = options.enterOnSuccess !== false;

  const subtitle = document.getElementById('otpSubtitle');
  if (subtitle) {
    subtitle.textContent = options.contextText || 'Select whether to receive your 6-digit code via email or mobile number.';
  }

  const prefillEmail = options.prefillEmail || state.authUser?.email || state.profile?.email || '';
  const emailInput = document.getElementById('otpEmailInput');
  if (emailInput) emailInput.value = prefillEmail;

  setOtpChannel(options.channel === 'mobile' ? 'mobile' : 'email');

  document.getElementById('otpStepVerify')?.classList.add('hidden');
  document.getElementById('otpStepSuccess')?.classList.add('hidden');
  document.getElementById('otpStepSend')?.classList.remove('hidden');
  document.getElementById('otpSendError')?.classList.add('hidden');

  // Hide underlying login page so back button returns cleanly
  document.getElementById('loginPage')?.classList.add('hidden');
  page.classList.remove('hidden');
  page.scrollTop = 0;
  document.body.classList.add('no-scroll');
}

function closeOtpPage() {
  clearOtpTimers();
  document.getElementById('otpPage')?.classList.add('hidden');
  const welcomeVisible = !document.getElementById('welcomeScreen')?.classList.contains('hidden');
  const loginVisible = !document.getElementById('loginPage')?.classList.contains('hidden');
  const regVisible = !document.getElementById('registerPage')?.classList.contains('hidden');
  if (!welcomeVisible && !loginVisible && !regVisible && !ui.drawerJobId) {
    document.body.classList.remove('no-scroll');
  }
}

function finishOtpFlow() {
  clearOtpTimers();
  closeOtpPage();
  if (otpState.enterOnSuccess) {
    enterApp(otpState.successToast);
  } else {
    renderMain();
    showToast(otpState.successToast);
  }
}

// OTP Page Events
document.getElementById('otpBackBtn')?.addEventListener('click', closeOtpPage);
document.getElementById('otpChanEmailBtn')?.addEventListener('click', () => setOtpChannel('email'));
document.getElementById('otpChanMobileBtn')?.addEventListener('click', () => setOtpChannel('mobile'));

document.getElementById('otpChangeTargetBtn')?.addEventListener('click', () => {
  clearOtpTimers();
  document.getElementById('otpStepVerify')?.classList.add('hidden');
  document.getElementById('otpStepSend')?.classList.remove('hidden');
});

document.getElementById('otpAutofillBtn')?.addEventListener('click', () => {
  fillOtpDigits(otpState.code);
  document.getElementById('otpVerifyError')?.classList.add('hidden');
});

document.getElementById('otpResendBtn')?.addEventListener('click', () => {
  if (!otpState.target) return;
  issueNewOtp(otpState.target);
});

document.getElementById('otpContinueBtn')?.addEventListener('click', finishOtpFlow);

// Send OTP Form Submit
document.getElementById('otpSendForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errBox = document.getElementById('otpSendError');
  const btn = document.getElementById('otpSendBtn');
  const spinner = document.getElementById('otpSendSpinner');
  const label = document.getElementById('otpSendLabel');

  let masked = '';
  if (otpState.channel === 'email') {
    const email = document.getElementById('otpEmailInput').value.trim();
    if (!EMAIL_RE.test(email)) {
      errBox.textContent = 'Please enter a valid email address.';
      errBox.classList.remove('hidden');
      return;
    }
    masked = maskEmail(email);
    otpState.rawTarget = email;
  } else {
    const cc = document.getElementById('otpCountryCode').value;
    const rawPhone = document.getElementById('otpMobileInput').value.replace(/\D/g, '');
    if (rawPhone.length < 7 || rawPhone.length > 15) {
      errBox.textContent = 'Please enter a valid mobile number (7–15 digits).';
      errBox.classList.remove('hidden');
      return;
    }
    masked = maskPhone(cc, rawPhone);
    otpState.rawTarget = `${cc} ${rawPhone}`;
  }

  errBox.classList.add('hidden');
  btn.disabled = true;
  spinner?.classList.remove('hidden');
  label.textContent = 'Sending OTP…';

  await new Promise((r) => setTimeout(r, 420));

  btn.disabled = false;
  spinner?.classList.add('hidden');
  label.textContent = 'Send 6-Digit OTP';

  otpState.target = masked;
  issueNewOtp(masked);
});

// 6-Digit OTP Input UX (auto-advance, backspace, arrow nav, paste full code)
getOtpInputs().forEach((input, idx, all) => {
  input.addEventListener('input', (e) => {
    const clean = e.target.value.replace(/\D/g, '');
    if (clean.length > 1) {
      fillOtpDigits(clean);
      return;
    }
    e.target.value = clean;
    e.target.classList.toggle('filled', Boolean(clean));
    e.target.classList.remove('is-invalid');
    document.getElementById('otpVerifyError')?.classList.add('hidden');
    if (clean && idx < all.length - 1) {
      all[idx + 1].focus();
    }
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Backspace' && !input.value && idx > 0) {
      all[idx - 1].value = '';
      all[idx - 1].classList.remove('filled');
      all[idx - 1].focus();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      all[idx - 1].focus();
    } else if (e.key === 'ArrowRight' && idx < all.length - 1) {
      all[idx + 1].focus();
    }
  });

  input.addEventListener('paste', (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (pasted) fillOtpDigits(pasted);
  });
});

// Verify 6-Digit OTP Submit
document.getElementById('otpVerifyForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errBox = document.getElementById('otpVerifyError');
  const attemptsEl = document.getElementById('otpAttemptsLeft');
  const inputs = getOtpInputs();
  const entered = inputs.map((i) => i.value.trim()).join('');

  if (Date.now() > otpState.expiresAt) {
    errBox.textContent = 'This OTP has expired. Please tap Resend OTP for a new code.';
    errBox.classList.remove('hidden');
    return;
  }

  if (entered.length !== 6) {
    errBox.textContent = 'Please enter all 6 digits of your verification code.';
    errBox.classList.remove('hidden');
    inputs.forEach((i) => {
      if (!i.value) i.classList.add('is-invalid');
    });
    return;
  }

  const btn = document.getElementById('otpVerifyBtn');
  const spinner = document.getElementById('otpVerifySpinner');
  const label = document.getElementById('otpVerifyLabel');
  btn.disabled = true;
  spinner?.classList.remove('hidden');
  label.textContent = 'Verifying…';

  await new Promise((r) => setTimeout(r, 380));

  spinner?.classList.add('hidden');
  label.textContent = 'Verify & Continue';
  btn.disabled = false;

  if (entered !== otpState.code) {
    otpState.attempts += 1;
    const left = OTP_MAX_ATTEMPTS - otpState.attempts;
    inputs.forEach((i) => i.classList.add('is-invalid'));

    if (left <= 0) {
      errBox.textContent = 'Maximum invalid attempts reached. Please resend a new OTP code.';
      errBox.classList.remove('hidden');
      attemptsEl.textContent = '';
      btn.disabled = true;
    } else {
      errBox.textContent = 'Invalid verification code. Please double-check and try again.';
      errBox.classList.remove('hidden');
      attemptsEl.textContent = `${left} ${left === 1 ? 'try' : 'tries'} left`;
    }
    return;
  }

  // Verified!
  clearOtpTimers();
  state.authUser = {
    ...(state.authUser || {
      name: state.profile.name,
      email: otpState.channel === 'email' ? otpState.rawTarget : state.profile.email,
      role: state.mode,
    }),
    verified: true,
    verifiedChannel: otpState.channel,
    verifiedTarget: otpState.target,
  };
  persist();

  document.getElementById('otpSuccessMsg').textContent = `Your ${otpState.channel === 'mobile' ? 'mobile number' : 'email'} (${otpState.target}) is now verified. Taking you to JOBORA…`;
  document.getElementById('otpStepVerify')?.classList.add('hidden');
  document.getElementById('otpStepSuccess')?.classList.remove('hidden');
  addNotification(`Identity verified via ${otpState.channel === 'mobile' ? 'SMS' : 'email'} (${otpState.target}).`, 'match');

  otpState.autoAdvanceTimerId = setTimeout(finishOtpFlow, 1500);
});

// Login Page -> OTP Sign-In Button
document.getElementById('lpOtpLoginBtn')?.addEventListener('click', () => {
  const emailVal = document.getElementById('lpEmail')?.value.trim() || '';
  openOtpPage({
    channel: 'email',
    prefillEmail: emailVal,
    contextText: 'Sign in quickly using a one-time 6-digit code sent to your email or mobile number.',
    successToast: 'Signed in securely with OTP!',
    enterOnSuccess: true,
  });
});

// Welcome screen bindings
document.getElementById('welcomeGetStartedBtn')?.addEventListener('click', () => {
  enterApp('Welcome to JOBORA — start exploring roles!');
});
document.getElementById('welcomeLoginBtn')?.addEventListener('click', () => openLoginPage(false));
document.getElementById('welcomeNavLoginBtn')?.addEventListener('click', () => openLoginPage(false));
document.getElementById('welcomeSignupBtn')?.addEventListener('click', () => openRegisterPage('seeker'));
document.getElementById('welcomeNavSignupBtn')?.addEventListener('click', () => openRegisterPage('seeker'));
document.getElementById('openWelcomeBtn')?.addEventListener('click', () => showWelcomeScreen(true));
document.getElementById('openLoginPageBtn')?.addEventListener('click', () => openLoginPage(false));
document.getElementById('openRegisterPageBtn')?.addEventListener('click', () => openRegisterPage('seeker'));
document.getElementById('openSystemStatusBtn')?.addEventListener('click', openSystemStatusModal);
document.getElementById('openShortcutsBtn')?.addEventListener('click', openShortcutsModal);
document.getElementById('logoutBtn')?.addEventListener('click', () => {
  api.auth.logout();
  state.hasEntered = false;
  persist();
  showWelcomeScreen(true);
  showToast('Signed out securely — session token cleared');
});
document.getElementById('openOtpPageBtn')?.addEventListener('click', () => {
  openOtpPage({
    channel: 'email',
    prefillEmail: state.authUser?.email || state.profile?.email || '',
    contextText: 'Verify your JOBORA account with a 6-digit code via email or mobile number.',
    successToast: 'Account verified successfully!',
    enterOnSuccess: !state.hasEntered,
  });
});

// Initialize OTP icon inside Login Page immediately on boot
populateOtpAssets();

document.getElementById('splashSkipBtn')?.addEventListener('click', dismissSplash);
document.getElementById('replaySplashBtn')?.addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: 'smooth' });
  playSplashScreen();
});

// Floating scroll-to-top button
const scrollTopBtn = document.getElementById('scrollTopBtn');
if (scrollTopBtn) {
  window.addEventListener(
    'scroll',
    () => {
      if (window.scrollY > 420) scrollTopBtn.classList.remove('hidden');
      else scrollTopBtn.classList.add('hidden');
    },
    { passive: true }
  );
  scrollTopBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

// Boot & initialize IndexedDB database sync
openDatabase().then(() => {
  api.syncDatabase().catch(() => {});
});
renderMain();
populateWelcomeAssets();
if (!state.hasEntered) {
  showWelcomeScreen(false);
}
playSplashScreen();

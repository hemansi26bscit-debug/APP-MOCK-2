// ============================================================================
// JOBORA Unified API Service Layer
// Routes requests to optional remote REST API or local IndexedDB-backed store
// ============================================================================

import { dbSyncSnapshot, dbGetHealth, dbClear } from './db.js';
import { createSessionToken, getActiveSession, clearSession, sha256 } from './auth.js';

function envelope(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    data,
    timestamp: new Date().toISOString(),
  };
}

export function createJoboraApi({ getState, persist, remoteBaseUrl = '' }) {
  const mode = remoteBaseUrl ? 'remote-rest' : 'local-indexeddb';

  async function remoteFetch(path, options = {}) {
    const session = getActiveSession();
    const res = await fetch(`${remoteBaseUrl}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => null);
    return envelope(data, res.status);
  }

  const api = {
    meta: {
      mode,
      version: '2.0.0',
      endpoints: [
        'POST /api/auth/login',
        'POST /api/auth/register',
        'POST /api/auth/logout',
        'GET  /api/jobs',
        'POST /api/jobs',
        'PUT  /api/jobs/:id',
        'DEL  /api/jobs/:id',
        'GET  /api/companies',
        'POST /api/applications',
        'PATCH /api/applications/:id',
        'GET  /api/interviews',
        'POST /api/interviews',
        'GET  /api/messages',
        'POST /api/messages',
        'GET  /api/notifications',
        'GET  /api/admin/metrics',
        'PATCH /api/admin/reports/:id',
      ],
    },

    health: async () => {
      const db = await dbGetHealth();
      const session = getActiveSession();
      const s = getState();
      return envelope({
        apiMode: mode,
        database: db,
        auth: {
          authenticated: Boolean(session || s.authUser),
          tokenActive: Boolean(session),
          role: session?.role || s.mode,
          expiresAt: session?.expiresAt ? new Date(session.expiresAt).toISOString() : null,
        },
        counts: {
          users: (s.adminUsers || []).length,
          employers: (s.companies || []).length,
          jobs: (s.jobs || []).length,
          applications: (s.applications || []).length,
          interviews: (s.interviews || []).length,
          conversations: (s.conversations || []).length,
          notifications: (s.notifications || []).length,
          reports: (s.reports || []).length,
        },
      });
    },

    syncDatabase: async () => {
      const s = getState();
      const result = await dbSyncSnapshot({
        jobs: s.jobs,
        companies: s.companies,
        applications: s.applications,
        applicants: s.recruiterApplicants,
        interviews: s.interviews,
        conversations: s.conversations,
        notifications: s.notifications,
        adminUsers: s.adminUsers,
        reports: s.reports,
        profile: s.profile,
      });
      return envelope(result);
    },

    resetDatabase: async () => {
      await dbClear();
      return envelope({ reset: true });
    },

    auth: {
      hashPassword: sha256,
      getSession: () => envelope(getActiveSession()),
      issueSession: async (user) => {
        if (remoteBaseUrl) return remoteFetch('/auth/session', { method: 'POST', body: JSON.stringify(user) });
        const token = await createSessionToken(user);
        return envelope({ token, user: { name: user.name, email: user.email, role: user.role } });
      },
      logout: () => {
        clearSession();
        return envelope({ loggedOut: true });
      },
    },

    jobs: {
      list: () => (remoteBaseUrl ? remoteFetch('/jobs') : Promise.resolve(envelope(getState().jobs))),
      get: (id) => Promise.resolve(envelope(getState().jobs.find((j) => j.id === id) || null)),
      create: async (job) => {
        if (remoteBaseUrl) return remoteFetch('/jobs', { method: 'POST', body: JSON.stringify(job) });
        getState().jobs.unshift(job);
        persist();
        return envelope(job, 201);
      },
      remove: async (id) => {
        if (remoteBaseUrl) return remoteFetch(`/jobs/${id}`, { method: 'DELETE' });
        const s = getState();
        s.jobs = s.jobs.filter((j) => j.id !== id);
        persist();
        return envelope({ deleted: id });
      },
    },

    companies: {
      list: () => (remoteBaseUrl ? remoteFetch('/companies') : Promise.resolve(envelope(getState().companies))),
      get: (id) => Promise.resolve(envelope(getState().companies.find((c) => c.id === id) || null)),
    },

    applications: {
      list: () => Promise.resolve(envelope(getState().applications)),
    },

    interviews: {
      list: () => Promise.resolve(envelope(getState().interviews)),
    },

    messages: {
      list: () => Promise.resolve(envelope(getState().conversations)),
    },

    notifications: {
      list: () => Promise.resolve(envelope(getState().notifications)),
    },

    admin: {
      getMetrics: () => {
        const s = getState();
        return Promise.resolve(
          envelope({
            users: (s.adminUsers || []).length,
            employers: s.companies.length,
            jobs: s.jobs.length,
            openReports: (s.reports || []).filter((r) => r.status === 'Open').length,
          })
        );
      },
    },
  };

  return api;
}

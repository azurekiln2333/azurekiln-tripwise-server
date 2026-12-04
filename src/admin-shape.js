'use strict';

const SUBRESOURCES = ['activities', 'todos', 'packing', 'expenses', 'bookings', 'journal', 'members'];

function toAdminUser(user, tripCount = 0) {
  return {
    id: user.id, account: user.account, nickname: user.nickname, source: user.source,
    role: user.role || 'user', disabled: user.disabled === true, email: user.email || null,
    createdAt: user.createdAt, updatedAt: user.updatedAt, lastLoginAt: user.lastLoginAt || null, tripCount,
  };
}

function toOwner(user) {
  return user ? { id: user.id, account: user.account, nickname: user.nickname } : null;
}

function toAdminTrip(trip, user) {
  return {
    id: trip.id, title: trip.title, destination: trip.destination,
    startDate: trip.startDate, endDate: trip.endDate, budget: trip.budget,
    owner: toOwner(user),
    counts: Object.fromEntries(SUBRESOURCES.map((key) => [key, Array.isArray(trip[key]) ? trip[key].length : 0])),
    updatedAt: trip.updatedAt,
  };
}

function tripStatus(trip, today = new Date().toISOString().slice(0, 10)) {
  if (String(trip.endDate).slice(0, 10) < today) return 'past';
  return String(trip.startDate).slice(0, 10) > today ? 'upcoming' : 'ongoing';
}

function sanitizedSso(sso, configured) {
  return {
    enabled: sso.enabled === true, providerName: sso.providerName, issuer: sso.issuer,
    clientId: sso.clientId, hasClientSecret: Boolean(sso.clientSecretEnc), scope: sso.scope,
    callbackUrl: sso.callbackUrl, autoCreateUsers: sso.autoCreateUsers,
    allowedEmailDomains: sso.allowedEmailDomains, adminSubjects: sso.adminSubjects,
    adminEmails: sso.adminEmails, configured,
  };
}

module.exports = { toAdminUser, toAdminTrip, toOwner, tripStatus, sanitizedSso };

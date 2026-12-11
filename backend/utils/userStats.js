// Numbers for the admin dashboard charts (GET /api/admin/users/stats).
// The database does the counting in one query; the helpers below only build
// that query and fill in zeros, so they can be tested without a database.

const ROLES = ['student', 'teacher', 'parent', 'admin'];
const STATS_MONTHS = 6;

// Months follow Sri Lanka time, so an account made just after midnight
// on the 1st is counted in the new month, as the admin would expect.
const STATS_TIMEZONE = '+05:30';
const OFFSET_MINUTES = 5 * 60 + 30;

const zeros = () => Object.fromEntries(ROLES.map(role => [role, 0]));

// The last `count` months as "YYYY-MM" (oldest first, this month last),
// and the moment the oldest of them started.
function recentMonths(now = new Date(), count = STATS_MONTHS) {
  const local = new Date(now.getTime() + OFFSET_MINUTES * 60000);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const months = [];

  for (let back = count - 1; back >= 0; back -= 1) {
    const d = new Date(Date.UTC(year, month - back, 1));
    months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }

  const since = new Date(Date.UTC(year, month - (count - 1), 1) - OFFSET_MINUTES * 60000);
  return { months, since };
}

// One aggregate with three parts: users per role, inactive users,
// and new users since `since` grouped by month and role.
function statsPipeline(since) {
  return [{
    $facet: {
      byRole: [{ $group: { _id: '$role', count: { $sum: 1 } } }],
      inactive: [{ $match: { isActive: false } }, { $count: 'count' }],
      recent: [
        { $match: { createdAt: { $gte: since } } },
        {
          $group: {
            _id: {
              month: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: STATS_TIMEZONE } },
              role: '$role'
            },
            count: { $sum: 1 }
          }
        }
      ]
    }
  }];
}

// Turns the aggregate result into the API response. Every role and every
// month is always present, with 0 when there were no accounts.
function buildUserStats(facet = {}, months = recentMonths().months) {
  const byRole = zeros();
  for (const row of facet.byRole || []) {
    if (row._id in byRole) byRole[row._id] = row.count;
  }

  const total = ROLES.reduce((sum, role) => sum + byRole[role], 0);
  const inactive = (facet.inactive && facet.inactive[0] && facet.inactive[0].count) || 0;

  const perMonth = months.map(month => ({ month, ...zeros(), total: 0 }));
  for (const row of facet.recent || []) {
    const entry = perMonth.find(item => item.month === row._id.month);
    if (entry && row._id.role in byRole) {
      entry[row._id.role] += row.count;
      entry.total += row.count;
    }
  }

  return {
    total,
    byRole,
    // "Active" also covers older accounts saved before isActive existed
    active: total - inactive,
    inactive,
    months: perMonth
  };
}

module.exports = { ROLES, STATS_MONTHS, STATS_TIMEZONE, recentMonths, statsPipeline, buildUserStats };

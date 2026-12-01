'use strict';

// YouTube Data API daily quota: 10,000 units by default, reset at midnight Pacific Time.
// Costs from developers.google.com/youtube/v3/determine_quota_cost: list calls 1, liveChatMessages.list 5.
const LIMIT = 10000;
const KEY = 'youtube-quota';
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });

const quotaDay = time => pacific.format(time);

function createYoutubeQuota({ read, write, limit = LIMIT, now = Date.now }) {
  const saved = read(KEY)?.data;
  let state = saved && typeof saved.day === 'string' && Number.isFinite(saved.used) ? saved : { day: quotaDay(now()), used: 0 };

  function current() {
    const day = quotaDay(now());
    if (state.day !== day) state = { day, used: 0 };
    return state;
  }

  function spend(units) {
    const today = current();
    state = { day: today.day, used: today.used + units };
    write(KEY, JSON.stringify(state));
  }

  // reserve keeps units back so cheap discovery calls still fit after chat polling stops.
  const allows = (units, reserve = 0) => current().used + units + reserve <= limit;
  const snapshot = () => ({ ...current(), limit, remaining: Math.max(0, limit - current().used) });

  return { spend, allows, snapshot };
}

module.exports = { createYoutubeQuota, quotaDay };

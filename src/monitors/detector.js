(function (root) {
  'use strict';

  const MIN_HISTORY = 4;
  const MIN_MESSAGES = 8;
  const MIN_CHATTERS = 4;
  const MIN_REACTIONS = 10;
  const MIN_REACTORS = 8;
  const MIN_SHARE = 0.3;

  const median = values => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = sorted.length / 2;
    return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  const asWindow = value => typeof value === 'number' ? { count: value } : value ?? { count: 0 };
  const known = (windows, key) => windows.every(window => Number.isFinite(window[key]));
  const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

  // Compares a 10 s window with up to eight before it. Accepts plain counts or
  // { count, chatters, reactions, laughs, reactors }. Two ways to fire:
  //  - volume: the chat grew threshold times, spread over many people;
  //  - laughter/reaction wave: many different people reacting at once, even when total volume barely moves.
  function detectPeak(current, previousWindows, threshold) {
    if (previousWindows.length < MIN_HISTORY) return null;
    const now = asWindow(current);
    const history = previousWindows.slice(-8).map(asWindow);
    if (now.count < MIN_MESSAGES) return null;
    const ratio = now.count / Math.max(1, median(history.map(window => window.count)));
    const share = Number.isFinite(now.reactions) && now.count ? now.reactions / now.count : 0;
    const laughShare = Number.isFinite(now.laughs) && now.count ? now.laughs / now.count : 0;
    const hasPeople = Number.isFinite(now.chatters) && known(history, 'chatters');

    let breadth;
    if (hasPeople) breadth = now.chatters / Math.max(1, median(history.map(window => window.chatters)));
    const volume = ratio >= threshold && (!hasPeople || (now.chatters >= MIN_CHATTERS && breadth >= threshold * 0.6));

    let reactionRatio;
    if (Number.isFinite(now.reactions) && known(history, 'reactions')) {
      reactionRatio = now.reactions / Math.max(2, median(history.map(window => window.reactions)));
    }
    const wave = reactionRatio !== undefined && now.reactions >= MIN_REACTIONS && share >= MIN_SHARE &&
      reactionRatio >= threshold * 0.8 && (!Number.isFinite(now.reactors) || now.reactors >= MIN_REACTORS);
    if (!volume && !wave) return null;

    const strength = Math.max(breadth === undefined ? ratio : Math.sqrt(ratio * breadth), reactionRatio ?? 0);
    const score = Math.min(100, Math.round(strength * 14 + share * 25 + laughShare * 20));
    const signals = { reactions: round(share, 2), laughs: round(laughShare, 2), trigger: volume ? 'volume' : 'reactions' };
    if (breadth !== undefined) Object.assign(signals, { chatters: now.chatters, breadth: round(breadth, 1) });
    if (reactionRatio !== undefined) signals.reactionRatio = round(reactionRatio, 1);
    if (Number.isFinite(now.reactors)) signals.reactors = now.reactors;
    return { ratio, score, signals };
  }

  if (typeof module === 'object') module.exports = { detectPeak };
  else root.CutClipDetector = { detectPeak };
})(globalThis);

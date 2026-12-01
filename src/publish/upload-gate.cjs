'use strict';

// Hub-wide upload rules (decision D13, docs/specs/hub-de-contas.md section 4). Every account still follows D7 on its
// own; this gate adds the rules for all accounts together, because they share the machine and the Google project:
//   G1 one upload in flight in the whole hub;
//   G2 at least ACROSS minutes between uploads of different accounts;
//   G3 at most HUB_DAILY uploads per day (Brasilia) in the hub, failed ones included;
//   G4 a project quota refusal pauses every account (a channel refusal pauses only that account, in scheduler.cjs).
// The log is written before each upload, so a restart cannot skip the spacing.
const MIN = 60000;
const ACROSS = 10;      // evidence D: no own data yet; experiment E13
const HUB_DAILY = 30;   // below the project's 100 uploads per day
const DOC = 'hub-uploads';
const PAUSE = 'hub-pause';
const brasiliaDay = time => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(time);

function createUploadGate({ read, write, now = Date.now }) {
  let busy = null;
  const log = () => (Array.isArray(read(DOC)?.data) ? read(DOC).data : []);
  const pausedUntil = () => { const until = read(PAUSE)?.data?.until ?? 0; return until > now() ? until : 0; };

  function blocked(accountId, time = now()) {
    if (busy) return 'outro envio do hub em andamento';
    const until = pausedUntil();
    if (until) return `cota do projeto Google esgotada; envios do hub pausados até ${new Date(until).toISOString()}`;
    const entries = log();
    const lastOther = Math.max(0, ...entries.filter(entry => entry.accountId !== accountId).map(entry => entry.at));
    if (time - lastOther < ACROSS * MIN) return `${ACROSS} min entre contas: liberado às ${new Date(lastOther + ACROSS * MIN).toISOString()}`;
    if (entries.filter(entry => brasiliaDay(entry.at) === brasiliaDay(time)).length >= HUB_DAILY) return `limite de ${HUB_DAILY} envios por dia no hub atingido`;
    return '';
  }

  // Call right before the upload; returns a release function for when it ends, ok or not.
  function begin(accountId, time = now()) {
    const reason = blocked(accountId, time);
    if (reason) throw new Error(reason);
    busy = accountId;
    write(DOC, JSON.stringify([...log().filter(entry => time - entry.at < 48 * 60 * MIN), { at: time, accountId }]));
    let released = false;
    return () => { if (!released) { released = true; busy = null; } };
  }

  const pauseProject = until => write(PAUSE, JSON.stringify({ until }));

  return { blocked, begin, pauseProject, pausedUntil };
}

// Gate that lets everything through: used by a lone publisher (tests, or no hub).
const openGate = { blocked: () => '', begin: () => () => {}, pauseProject: () => {}, pausedUntil: () => 0 };

module.exports = { createUploadGate, openGate, ACROSS, HUB_DAILY };

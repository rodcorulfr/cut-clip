'use strict';

const { existsSync } = require('node:fs');
const { videoResource } = require('./youtube-api.cjs');
const { scoped, principalAccount } = require('../brands.cjs');
const { openGate } = require('./upload-gate.cjs');

const MIN = 60000;
const HOUR = 60 * MIN;
const WINDOW = 30;          // minutes between the chat peak and the Short going live
const READY_MARGIN = 3;     // minutes for upload and YouTube processing before the slot
// Reference: .claude/skills/clip-expert/SKILL.md, section 2.7. In 635 Shorts of a clip channel, Shorts posted
// under 30 min apart, several per day or right after a viral one reached as many views as spaced ones.
const FLOOR = 30;           // shortest interval between Shorts (minutes)
const CEIL = 240;           // longest adaptive interval (4 h)
const ADAPT_STEP = 30;      // minutes per adaptive adjustment
const EXCEPTIONAL = 90;     // scores from here may use the shortest interval
const SOON_HOURS = 2;       // horizon of "publish soon"
const ADAPT_EVERY = 10;    // published Shorts between interval adjustments
const DAILY_BASE = 4;       // recommended Shorts per day (the measured channel grew posting about 4 a day)
const CADENCE = 2;          // settings saved before this version get the new interval and daily limit
const WINDOW_BONUS = 0.5;   // audience score added inside a peak window
// Peak windows in minutes of the day, Brasília: 11:30-13:00, 16:30-18:30, 20:00-22:30. 01:00-06:00 is never used.
const PEAK_WINDOWS = [[690, 780], [990, 1110], [1200, 1350]];
const QUIET = [60, 360];
const DEFAULTS = { mode: 'auto', minScore: 70, interval: 60, fixedInterval: null, dailyLimit: DAILY_BASE, test: true, cadence: CADENCE };
// Pause after YouTube refuses uploads for rate or quota reasons: every pending Short waits, the pause grows each time.
const LIMIT_STEPS = [5, 10, 20, 40, 60]; // minutes
const LIMIT_REASONS = ['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded', 'uploadLimitExceeded'];
const isLimit = error => error?.status === 429 || LIMIT_REASONS.includes(error?.reason);
// Daily ceiling of Shorts. The project's quota (checked 2026-11-20) allows 100 uploads a day and counts them apart
// from the 10,000 queries, so this cap is an anti-spam choice (decision D7), not the quota.
const QUOTA_DAILY = 10;
// Upload safety rules: YouTube treats bursts of API uploads as spam (on 2026-11-19 ten Shorts went up about 8 min
// apart and the channel was refused API uploads the next day, while a manual upload in Studio still worked).
const UPLOAD_GAP = 30;      // minutes between any two upload calls, failed or not
const UPLOAD_LEAD = 25;     // a Short is uploaded only when its slot is this close; scheduling many never uploads many
const UPLOAD_DAILY = 10;    // upload calls per day (Brasília), failed ones included
const UPLOAD_LOG = 'youtube-uploads';
const QUOTA_REASONS = ['quotaExceeded', 'uploadLimitExceeded'];
const pacificDay = time => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(time);
// The quota resets at midnight Pacific time (plus a margin).
function nextQuotaReset(time) {
  const day = pacificDay(time);
  let next = time;
  while (pacificDay(next) === day) next += 10 * MIN;
  return next + 5 * MIN;
}
// Cleanup of Shorts that did not work (decision D6). Never before 7 days on air: a Short can stall for 72 h and
// take off between day 3 and 7 (youtube-shorts-expert). Only suggests; the user confirms each one.
const CLEAN_AFTER = 7 * 24 * HOUR;
const CLEAN_MAX_VIEWS = 100;   // under this many views at 7 days...
const CLEAN_RATIO = 0.1;       // ...and under this share of the channel median, once there are enough measured Shorts
const CLEAN_SAMPLE = 5;
const GONE = ['privado', 'excluido']; // cleaned up: kept in the table so their numbers still teach the schedule
const ACTIVE = ['planejado', 'enviando', 'agendado', 'publicado', 'teste'];
const brasiliaHour = time => Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' }).format(time)) % 24;
const brasiliaMinuteOfDay = time => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' })
    .formatToParts(time).map(part => [part.type, Number(part.value)]));
  return (parts.hour % 24) * 60 + parts.minute;
};
const inPeakWindow = time => { const minute = brasiliaMinuteOfDay(time); return PEAK_WINDOWS.some(([from, to]) => minute >= from && minute <= to); };
const inQuietHours = time => { const minute = brasiliaMinuteOfDay(time); return minute >= QUIET[0] && minute < QUIET[1]; };

// How many Shorts fit in one day: every interval from 06:00 to 01:00 (Brasília). Peak windows are preferred, not required.
function dailyCapacity(intervalMinutes) {
  const awake = 24 * 60 - (QUIET[1] - QUIET[0]);
  const count = Math.min(100, Math.floor((awake - 1) / Math.max(1, intervalMinutes)) + 1);
  return { max: count, recommended: Math.min(DAILY_BASE, count), windows: PEAK_WINDOWS.map(([from, to]) => `${String(Math.floor(from / 60)).padStart(2, '0')}:${String(from % 60).padStart(2, '0')} às ${String(Math.floor(to / 60)).padStart(2, '0')}:${String(to % 60).padStart(2, '0')}`) };
}
const brasiliaDay = time => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(time);
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;

// Earliest free minute in the window that keeps the interval from every other Short.
// A clearly better hour (learned from past Shorts) may win over a few minutes of delay.
function planSlot({ readyAt, deadline, taken, interval, score, hourScore = () => 0, now, notBefore = 0, full = () => false }) {
  const gap = (score >= EXCEPTIONAL ? Math.min(interval, FLOOR) : interval) * MIN;
  const earliest = Math.max(readyAt, now, notBefore) + READY_MARGIN * MIN;
  let best;
  for (let time = earliest; time <= deadline; time += MIN) {
    if (inQuietHours(time) || full(time)) continue;
    if (taken.some(other => Math.abs(other - time) < gap)) continue;
    const value = hourScore(time) + (inPeakWindow(time) ? WINDOW_BONUS : 0);
    if (!best || value > best.value + 0.15 + 1e-9) best = { at: time, value };
  }
  return best?.at ?? null;
}

// Views in the first hour, normalized by the channel median, per hour of the day (Brasília).
// Robust against a few outliers: median per hour, enough Shorts before trusting an hour, and a capped weight
// so a lucky pair of Shorts cannot outweigh the peak windows (two 220-view Shorts once pushed every slot to 19h).
const LEARN_TOTAL = 20;     // measured Shorts before the channel's own hours count at all
const LEARN_PER_HOUR = 5;   // measured Shorts in one hour before that hour counts
const LEARN_CAP = 0.5;      // largest bonus or penalty an hour can get, the same size as the peak-window bonus
function learnedHours(history) {
  const usable = history.filter(item => Number.isFinite(item.views1h));
  const byHour = new Map();
  if (usable.length < LEARN_TOTAL) return byHour;
  const middle = Math.max(1, median(usable.map(item => item.views1h)));
  for (const item of usable) {
    const hour = brasiliaHour(item.slot);
    byHour.set(hour, [...(byHour.get(hour) ?? []), item.views1h / middle]);
  }
  for (const [hour, values] of byHour) {
    if (values.length < LEARN_PER_HOUR) byHour.delete(hour);
    else byHour.set(hour, Math.max(-LEARN_CAP, Math.min(LEARN_CAP, median(values) - 1)));
  }
  return byHour;
}
function hourScores(history) {
  const learned = learnedHours(history);
  return time => learned.get(brasiliaHour(time)) ?? 0;
}

// Starting point before the channel has its own numbers: typical Brazilian audience by hour (Brasília),
// low overnight, a lunch bump and the evening peak. Relative values, 0 = an ordinary hour.
const AUDIENCE = [-0.3, -0.6, -0.9, -0.9, -0.9, -0.9, -0.9, -0.5, -0.3, -0.2, -0.1, 0.1,
  0.3, 0.3, 0.1, 0, 0.05, 0.15, 0.3, 0.45, 0.5, 0.45, 0.3, 0];
// The channel's own results replace the starting curve hour by hour as they come in.
function bestHours(history) {
  const learned = learnedHours(history);
  return time => learned.get(brasiliaHour(time)) ?? AUDIENCE[brasiliaHour(time)];
}

// Compares Shorts published close to the previous one with those published further apart.
// No loss: post more often. Loss of reach: spread them out.
function adaptInterval(history, current) {
  const usable = history.filter(item => Number.isFinite(item.views1h) && Number.isFinite(item.gap));
  if (usable.length < ADAPT_EVERY) return { interval: current, reason: `Aguardando ${ADAPT_EVERY} Shorts com métricas para ajustar.` };
  const middle = Math.max(1, median(usable.map(item => item.views1h)));
  const close = usable.filter(item => item.gap <= current + ADAPT_STEP).map(item => item.views1h / middle);
  const apart = usable.filter(item => item.gap > current + ADAPT_STEP).map(item => item.views1h / middle);
  if (close.length < 3 || apart.length < 3) {
    return { interval: Math.max(FLOOR, current - ADAPT_STEP), reason: 'Poucos Shorts espaçados para comparar; testando um intervalo menor.' };
  }
  const ratio = mean(close) / mean(apart);
  if (ratio >= 0.9) return { interval: Math.max(FLOOR, current - ADAPT_STEP), reason: `Shorts próximos renderam ${Math.round(ratio * 100)}% dos espaçados; intervalo reduzido.` };
  if (ratio <= 0.8) return { interval: Math.min(CEIL, current + ADAPT_STEP), reason: `Shorts próximos renderam só ${Math.round(ratio * 100)}% dos espaçados; intervalo aumentado.` };
  return { interval: current, reason: `Shorts próximos renderam ${Math.round(ratio * 100)}% dos espaçados; intervalo mantido.` };
}

// Publications table, one row per clip and publishing account (decision D13). Tables made before D13 had clip_id as
// the only key: they are rebuilt once, every old row going to the Principal YouTube account, inside a transaction.
const PRINCIPAL_YOUTUBE = principalAccount('youtube');
function publicationsTable(database) {
  const columns = `clip_id INTEGER NOT NULL, account_id TEXT NOT NULL DEFAULT '${PRINCIPAL_YOUTUBE}', mode TEXT NOT NULL,
    status TEXT NOT NULL, score REAL, deadline_at INTEGER, slot_at INTEGER, video_id TEXT, attempts INTEGER NOT NULL DEFAULT 0,
    error TEXT, payload TEXT NOT NULL DEFAULT '{}', PRIMARY KEY (clip_id, account_id)`;
  const existing = database.prepare('PRAGMA table_info(publications)').all();
  if (!existing.length) { database.exec(`CREATE TABLE publications (${columns})`); return; }
  if (existing.some(column => column.name === 'account_id')) return;
  database.exec('BEGIN');
  try {
    database.exec(`CREATE TABLE publications_d13 (${columns});
      INSERT INTO publications_d13 (clip_id, account_id, mode, status, score, deadline_at, slot_at, video_id, attempts, error, payload)
        SELECT clip_id, '${PRINCIPAL_YOUTUBE}', mode, status, score, deadline_at, slot_at, video_id, attempts, error, payload FROM publications;
      DROP TABLE publications;
      ALTER TABLE publications_d13 RENAME TO publications;`);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function createPublisher({ database, auth, api, getClips, jobFor, shortFile, longFile = id => shortFile(id).replace(/curto\.mp4$/, 'clipe.mp4'), read: readDoc, write: writeDoc, now = Date.now, report = console.error,
  onConfirmed = () => {}, accountId = PRINCIPAL_YOUTUBE, gate = openGate, owns = () => true, accountState = () => 'ativa', warmup = () => null }) {
  // G5: a paused or disconnected account sends nothing (stats still refresh).
  const halted = () => ['pausada', 'desconectada'].includes(accountState());
  publicationsTable(database);
  // Each account keeps its own D7 log, pause, settings and learned interval; the Principal account keeps the old names.
  const read = name => readDoc(scoped(name, accountId));
  const write = (name, data) => writeDoc(scoped(name, accountId), data);
  const all = database.prepare('SELECT * FROM publications WHERE account_id = ? ORDER BY slot_at DESC, clip_id');
  const oneRow = database.prepare('SELECT * FROM publications WHERE clip_id = ? AND account_id = ?');
  const one = { get: clipId => oneRow.get(clipId, accountId) };
  const upsert = database.prepare(`INSERT INTO publications (clip_id, account_id, mode, status, score, deadline_at, slot_at, video_id, attempts, error, payload)
    VALUES (@clip_id, @account_id, @mode, @status, @score, @deadline_at, @slot_at, @video_id, @attempts, @error, @payload)
    ON CONFLICT(clip_id, account_id) DO UPDATE SET mode=excluded.mode, status=excluded.status, score=excluded.score, deadline_at=excluded.deadline_at,
    slot_at=excluded.slot_at, video_id=excluded.video_id, attempts=excluded.attempts, error=excluded.error, payload=excluded.payload`);
  const rows = () => all.all(accountId).map(row => ({ ...row, payload: JSON.parse(row.payload) }));
  const save = row => upsert.run({ video_id: null, attempts: 0, error: null, score: null, deadline_at: null, slot_at: null,
    ...row, account_id: accountId, payload: JSON.stringify(row.payload ?? {}) });
  let busy;
  let channel;
  let limit; // { until, level }: shared pause after a YouTube rate limit; persisted so a restart does not skip it
  const limitState = () => (limit ??= { until: 0, level: -1, ...(read('youtube-limit')?.data ?? {}) });
  const setLimit = next => { limit = next; write('youtube-limit', JSON.stringify(next)); };
  const limitUntil = () => (limitState().until > now() ? limitState().until : 0);
  // Every upload call is logged before it happens, so a crash or restart cannot skip the spacing.
  const uploadLog = () => (Array.isArray(read(UPLOAD_LOG)?.data) ? read(UPLOAD_LOG).data : []);
  const logUpload = time => write(UPLOAD_LOG, JSON.stringify([...uploadLog().filter(at => time - at < 48 * HOUR), time]));
  function uploadBlocked(time) {
    const log = uploadLog();
    const last = Math.max(0, ...log);
    if (time - last < UPLOAD_GAP * MIN) return `próximo envio liberado às ${new Date(last + UPLOAD_GAP * MIN).toISOString()}`;
    if (log.filter(at => brasiliaDay(at) === brasiliaDay(time)).length >= UPLOAD_DAILY) return `limite de ${UPLOAD_DAILY} envios por dia atingido`;
    return '';
  }

  // Settings saved under the old 4-6 h cadence restart at the new interval; the old default limit of 2 per day goes to the new one.
  const settings = () => {
    const stored = read('youtube-settings')?.data ?? {};
    const migrated = stored.cadence === CADENCE ? {}
      : { interval: DEFAULTS.interval, dailyLimit: stored.dailyLimit === undefined || stored.dailyLimit === 2 ? DAILY_BASE : stored.dailyLimit };
    return { ...DEFAULTS, ...stored, ...migrated, cadence: CADENCE };
  };
  const interval = () => Math.max(FLOOR, settings().fixedInterval ?? settings().interval);
  const capacity = () => dailyCapacity(interval());
  // A warming-up account (D13, spec 4.1) is held to its ramp whatever the panel limit says.
  // The ramp of the day being filled counts, so Shorts can be booked ahead for later days of the warm-up.
  const dayLimit = (time = now()) => Math.min(settings().dailyLimit, capacity().max, QUOTA_DAILY, warmup(time)?.cap ?? Infinity);
  function saveSettings(input) {
    const current = settings();
    const next = { ...current };
    if (input.mode !== undefined) {
      if (!['auto', 'manual'].includes(input.mode)) throw new Error('Modo inválido.');
      next.mode = input.mode;
    }
    for (const [key, min, max] of [['minScore', 0, 100], ['dailyLimit', 1, 100]]) {
      if (input[key] === undefined) continue;
      const value = Number(input[key]);
      if (!Number.isFinite(value) || value < min || value > max) throw new Error('Valor fora do limite.');
      next[key] = Math.round(value);
    }
    if (input.fixedInterval !== undefined) {
      const value = input.fixedInterval === null || input.fixedInterval === '' ? null : Number(input.fixedInterval);
      if (value !== null && (!Number.isFinite(value) || value < FLOOR || value > 720)) throw new Error(`Intervalo entre ${FLOOR} e 720 minutos (30 min a 12 horas).`);
      next.fixedInterval = value === null ? null : Math.round(value);
    }
    if (input.test !== undefined) next.test = Boolean(input.test);
    write('youtube-settings', JSON.stringify(next));
    return next;
  }

  const history = () => rows().filter(row => ['publicado', ...GONE].includes(row.status) && row.slot_at)
    .map(row => ({ slot: row.slot_at, views1h: row.payload.views1h, gap: row.payload.gap }));
  const taken = exclude => rows().filter(row => ACTIVE.includes(row.status) && row.slot_at && row.clip_id !== exclude).map(row => row.slot_at);

  const usedOn = (day, exclude) => rows().filter(row => ['agendado', 'publicado', 'enviando', 'planejado'].includes(row.status) && row.slot_at &&
    brasiliaDay(row.slot_at) === day && row.clip_id !== exclude).length;
  const fullDay = exclude => time => usedOn(brasiliaDay(time), exclude) >= dayLimit(time);

  // Publication text and readiness from the preparation job: the short is ready before the long one.
  // The short version by default; the long one (61 s to 3 min, still a Short on YouTube) when the user picks it.
  function material(clip, version = 'curto') {
    const job = jobFor(clip.id);
    if (version === 'longo') {
      const publication = job?.status === 'ready' ? job.publication : null;
      const readyAt = Date.parse(job?.preparedAt);
      if (!publication?.youtube || !Number.isFinite(publication.duration) || !Number.isFinite(readyAt)) return null;
      return { publication, readyAt, file: longFile(clip.id), version };
    }
    const publication = job?.status === 'ready' ? job.publication : job?.early;
    const readyAt = Date.parse(job?.status === 'ready' ? job.shortReadyAt ?? job.preparedAt : job?.shortReadyAt);
    if (!publication?.youtube || !Number.isFinite(publication.short?.duration) || !Number.isFinite(readyAt)) return null;
    return { publication, readyAt, file: shortFile(clip.id), version: 'curto' };
  }

  // Manual slot without saving: 'best' looks 24 hours ahead for the best audience hour,
  // 'soon' stays within the next 2 hours (launch weeks, when speed matters more than the hour).
  function proposal(clip, horizon = 'best') {
    const current = now();
    const deadline = current + (horizon === 'soon' ? SOON_HOURS * HOUR - MIN : 24 * HOUR);
    return planSlot({ readyAt: current, deadline, taken: taken(clip.id), interval: interval(), score: clip.score,
      hourScore: bestHours(history()), now: current, full: fullDay(clip.id) });
  }

  function schedule(clip, { mode, at, version = 'curto', horizon = 'best' }) {
    const found = material(clip, version);
    if (!found || !existsSync(found.file)) throw new Error(version === 'longo' ? 'A versão longa deste corte ainda não está pronta.' : 'A versão curta deste corte ainda não está pronta.');
    if (version === 'longo' && found.publication.duration > 180) throw new Error('A versão longa passa de 3 minutos e não pode ser um Short.');
    const current = now();
    const full = fullDay(clip.id);
    if (at !== undefined && full(at)) throw new Error(`O limite diário de ${dayLimit(at)} Shorts foi atingido.`);
    // Automatic: within 30 minutes of the peak. Manual: the next free slot that keeps the interval, up to 24 hours ahead.
    const deadline = mode === 'auto' ? Date.parse(clip.detectedAt) + WINDOW * MIN : (at ?? current) + 24 * HOUR;
    // A chosen hour still keeps the interval from the other Shorts: the next free minute after it is used instead.
    const gapMs = (clip.score >= EXCEPTIONAL ? Math.min(interval(), FLOOR) : interval()) * MIN;
    const chosen = at === undefined ? undefined
      : taken(clip.id).some(other => Math.abs(other - at) < gapMs)
        ? planSlot({ readyAt: at, deadline, taken: taken(clip.id), interval: interval(), score: clip.score, now: current, notBefore: at, full })
        : at;
    const slot = chosen ?? (at !== undefined ? null : mode === 'auto'
      ? planSlot({ readyAt: found.readyAt, deadline, taken: taken(clip.id), interval: interval(), score: clip.score,
        hourScore: hourScores(history()), now: current, full })
      : proposal(clip, horizon));
    if (!slot) {
      throw new Error(mode === 'auto' ? 'Não há horário livre dentro de 30 minutos do pico (intervalo, limite diário ou madrugada).'
        : horizon === 'soon' ? `Não há horário livre nas próximas ${SOON_HOURS} horas.` : 'Não há horário livre nas próximas 24 horas.');
    }
    const previous = taken(clip.id).filter(time => time < slot).sort((a, b) => b - a)[0];
    save({ clip_id: clip.id, mode, status: 'planejado', score: clip.score, deadline_at: deadline, slot_at: slot,
      payload: { title: found.publication.youtube.title, channel: clip.channel, version: found.version,
        gap: previous ? Math.round((slot - previous) / MIN) : null } });
    return one.get(clip.id);
  }

  function eligible(clip, found) {
    const config = settings();
    return config.mode === 'auto' && !warmup()?.manual && clip.status !== 'rejected' && clip.score >= config.minScore &&
      Boolean(found.publication.hook) && existsSync(found.file);
  }

  async function upload(row, clip) {
    const found = material(clip, row.payload.version);
    if (!found) return;
    save({ ...row, status: 'enviando', error: null });
    try {
      const { youtube } = found.publication;
      const video = await api.upload({ file: found.file, resource: videoResource({ ...youtube, publishAt: row.slot_at, test: settings().test }) });
      save({ ...row, status: settings().test ? 'teste' : 'agendado', video_id: video.id, error: null,
        payload: { ...row.payload, uploadedAt: now(), test: settings().test } });
      // YouTube now holds the video: the local copies can go.
      if (!settings().test) onConfirmed(row.clip_id);
      if (limitState().level >= 0) setLimit({ until: 0, level: -1 });
      return 'ok';
    } catch (error) {
      // Safety rule (decision D-envio): never retry on its own. Repeated refused uploads look like spam to YouTube;
      // the Short goes to 'falhou' with the error and the user decides whether to send it again.
      const limited = isLimit(error);
      if (limited) setLimit({ until: nextQuotaReset(now()), level: LIMIT_STEPS.length - 1 });
      // G4: the project's quota is shared by every account, so its refusal pauses the whole hub.
      if (error?.reason === 'quotaExceeded') gate.pauseProject(nextQuotaReset(now()));
      save({ ...row, status: 'falhou', attempts: row.attempts + 1, error: error.message });
      return limited ? 'limit' : 'error';
    }
  }

  async function refreshStats() {
    const current = now();
    // Views shown on the board refresh every 10 minutes during a Short's first 48 hours.
    const due = rows().filter(row => row.video_id && ['agendado', 'publicado'].includes(row.status) &&
      ((row.status === 'agendado' && current >= row.slot_at) ||
       (row.status === 'publicado' && current - row.slot_at < 48 * HOUR && current - (row.payload.viewsAt ?? 0) >= 10 * MIN) ||
       (current >= row.slot_at + HOUR && row.payload.views1h === undefined) ||
       (current >= row.slot_at + 24 * HOUR && row.payload.views24h === undefined) ||
       (current >= row.slot_at + CLEAN_AFTER && row.payload.views7d === undefined)));
    if (!due.length) return;
    const found = new Map((await api.videos(due.map(row => row.video_id))).map(item => [item.id, item]));
    let published = 0;
    for (const row of due) {
      const item = found.get(row.video_id);
      if (!item) {
        save({ ...row, status: 'cancelado', error: 'O vídeo não existe mais no YouTube.' });
        continue;
      }
      const payload = { ...row.payload };
      const views = Number(item.statistics?.viewCount ?? 0);
      Object.assign(payload, { views, likes: Number(item.statistics?.likeCount ?? 0) || undefined, viewsAt: current });
      if (current >= row.slot_at + HOUR && payload.views1h === undefined) payload.views1h = views;
      if (current >= row.slot_at + 24 * HOUR && payload.views24h === undefined) payload.views24h = views;
      if (current >= row.slot_at + CLEAN_AFTER && payload.views7d === undefined) payload.views7d = views;
      let { status, error } = row;
      // YouTube refused the file after the upload (duplicate, copyright, terms...): keep the reason it gives.
      const uploadState = item.status?.uploadStatus;
      if (['rejected', 'failed', 'deleted'].includes(uploadState)) {
        const why = item.status?.rejectionReason ?? item.status?.failureReason ?? uploadState;
        save({ ...row, status: 'falhou', error: `O YouTube recusou o vídeo (${uploadState}: ${why}).`, payload });
        continue;
      }
      if (row.status === 'agendado') {
        if (item.status?.privacyStatus === 'public') { status = 'publicado'; published++; }
        else if (current >= row.slot_at + 10 * MIN) {
          status = 'travado';
          error = 'O YouTube manteve o vídeo privado. Projetos do Google sem auditoria só publicam vídeos privados.';
        }
      }
      save({ ...row, status, error, payload });
    }
    const done = history().filter(item => Number.isFinite(item.views1h)).length;
    if (published || (done && done % ADAPT_EVERY === 0)) {
      const config = settings();
      const last = read('youtube-interval')?.data ?? {};
      if (config.fixedInterval === null && done >= ADAPT_EVERY && done !== last.at) {
        const next = adaptInterval(history().slice(0, 30), config.interval);
        write('youtube-settings', JSON.stringify({ ...config, interval: next.interval }));
        write('youtube-interval', JSON.stringify({ at: done, reason: next.reason, changedAt: now() }));
      }
    }
  }

  // Full check of the board against YouTube: every record with a video is compared with what the channel holds,
  // and pending Shorts are re-planned so they keep the interval and leave the pause behind. Returns a report.
  async function validate() {
    if (!(await auth.connected())) throw new Error('Conecte o canal do YouTube primeiro.');
    const current = now();
    const report = [];
    const note = (row, text) => report.push({ clip_id: row.clip_id, title: row.payload?.title, status: one.get(row.clip_id)?.status, note: text });
    const checked = rows().filter(row => row.video_id && ['agendado', 'publicado', 'teste', 'travado'].includes(row.status));
    const found = new Map();
    for (let index = 0; index < checked.length; index += 50) {
      for (const item of await api.videos(checked.slice(index, index + 50).map(row => row.video_id))) found.set(item.id, item);
    }
    for (const row of checked) {
      const item = found.get(row.video_id);
      const payload = { ...row.payload };
      if (!item) {
        save({ ...row, status: 'cancelado', error: 'O vídeo não existe mais no YouTube (removido pelo YouTube ou apagado no Studio).' });
        note(row, 'sumiu do YouTube');
        continue;
      }
      const state = item.status?.uploadStatus;
      const privacy = item.status?.privacyStatus;
      Object.assign(payload, { views: Number(item.statistics?.viewCount ?? 0), viewsAt: current });
      if (['rejected', 'failed', 'deleted'].includes(state)) {
        save({ ...row, status: 'falhou', error: `O YouTube recusou o vídeo (${state}: ${item.status?.rejectionReason ?? item.status?.failureReason ?? state}).`, payload });
        note(row, `recusado: ${item.status?.rejectionReason ?? item.status?.failureReason ?? state}`);
      } else if (row.status === 'publicado' && privacy !== 'public') {
        save({ ...row, status: 'falhou', error: `O vídeo deixou de ser público no YouTube (${privacy}).`, payload });
        note(row, `não está público (${privacy})`);
      } else if (row.status === 'agendado' && privacy === 'public') {
        save({ ...row, status: 'publicado', error: null, payload });
        note(row, 'já está público');
      } else if (row.status === 'agendado' && current >= row.slot_at + 10 * MIN) {
        save({ ...row, status: 'travado', error: 'O YouTube manteve o vídeo privado. Projetos do Google sem auditoria só publicam vídeos privados.', payload });
        note(row, 'privado depois do horário');
      } else {
        save({ ...row, payload });
        note(row, row.status === 'teste' ? 'envio de teste (privado)' : `ok (${privacy}, ${payload.views} views)`);
      }
    }
    // Pending Shorts, earliest first: files still there, then a slot that keeps the interval, the daily limit and the pause.
    const clips = new Map(getClips().map(clip => [clip.id, clip]));
    const fixed = id => rows().filter(row => ACTIVE.includes(row.status) && row.status !== 'planejado' && row.slot_at && row.clip_id !== id).map(row => row.slot_at);
    const pending = rows().filter(row => row.status === 'planejado').sort((a, b) => a.slot_at - b.slot_at);
    const placed = [];
    const dayCount = day => rows().filter(row => ['agendado', 'publicado', 'enviando'].includes(row.status) && row.slot_at && brasiliaDay(row.slot_at) === day).length +
      placed.filter(time => brasiliaDay(time) === day).length;
    for (const row of pending) {
      const clip = clips.get(row.clip_id);
      const found2 = clip && material(clip, row.payload.version);
      if (!clip || clip.status === 'rejected') { await veto(row.clip_id).catch(() => {}); note(row, 'corte rejeitado: reserva cancelada'); continue; }
      if (!found2 || !existsSync(found2.file)) {
        save({ ...row, status: 'falhou', error: 'O arquivo do corte não está pronto ou não existe mais.' });
        note(row, 'arquivo ausente');
        continue;
      }
      const notBefore = Math.max(row.slot_at, limitUntil());
      const slot = planSlot({ readyAt: notBefore, deadline: notBefore + 48 * HOUR, taken: [...fixed(row.clip_id), ...placed], interval: interval(), score: 0,
        hourScore: bestHours(history()), now: current, notBefore, full: time => dayCount(brasiliaDay(time)) >= dayLimit(time) });
      if (!slot) { save({ ...row, status: 'falhou', error: 'Não há horário livre nas próximas 48 horas.' }); note(row, 'sem horário livre'); continue; }
      placed.push(slot);
      const previous = [...fixed(row.clip_id), ...placed.slice(0, -1)].filter(time => time < slot).sort((a, b) => b - a)[0];
      save({ ...row, slot_at: slot, deadline_at: row.mode === 'auto' ? slot + WINDOW * MIN : slot + 24 * HOUR,
        payload: { ...row.payload, gap: previous ? Math.round((slot - previous) / MIN) : null, retryAt: undefined }, error: null, attempts: 0 });
      note(row, slot === row.slot_at ? 'horário mantido' : `reagendado para ${new Date(slot).toISOString()}`);
    }
    void tick();
    return report;
  }

  async function step() {
    if (!(await auth.connected())) return;
    const current = now();
    const clips = new Map(getClips().map(clip => [clip.id, clip]));
    for (const row of rows()) {
      const clip = clips.get(row.clip_id);
      if (clip?.status === 'rejected' && ['planejado', 'agendado', 'teste'].includes(row.status)) await veto(row.clip_id).catch(report);
    }
    // Manual mode never schedules on its own: approving only moves the clip to the approved pile,
    // and the user schedules from there (publisher.approve through the Publish and Schedule buttons).
    for (const clip of [...clips.values()].sort((a, b) => b.score - a.score)) {
      // Clips from an imported VOD are reviewed by the user first; they never go out on their own.
      if (!clip.detectedAt || clip.origin === 'vod' || one.get(clip.id) || clip.status === 'rejected') continue;
      if (halted() || !owns(clip)) continue;
      const found = material(clip);
      if (!found || !eligible(clip, found)) continue;
      if (current > Date.parse(clip.detectedAt) + WINDOW * MIN) continue;
      try { schedule(clip, { mode: 'auto' }); }
      catch (error) {
        save({ clip_id: clip.id, mode: 'auto', status: 'expirado', score: clip.score, error: error.message,
          payload: { title: found.publication.youtube.title, channel: clip.channel } });
      }
    }
    // The Short that goes live first is uploaded first.
    let sent = false;
    for (const row of rows().filter(item => item.status === 'planejado').sort((a, b) => a.slot_at - b.slot_at)) {
      const clip = clips.get(row.clip_id);
      if (!clip) continue;
      if (row.mode === 'auto' && current > row.deadline_at) {
        save({ ...row, status: 'expirado', error: row.error ?? 'Passou a janela de 30 minutos.' });
        continue;
      }
      // A manual slot that went by without the upload would publish at once, off the planned hour: hand it back to the user.
      if (row.mode === 'manual' && Number.isFinite(row.slot_at) && current - row.slot_at > MIN) {
        save({ ...row, status: 'falhou', error: `O horário reservado passou antes do envio ao YouTube.${row.error ? ` Último erro: ${row.error}` : ''}` });
        continue;
      }
      // At most one upload call per round, only when the slot is near, spaced from the last call and within the daily cap.
      if (sent || limitUntil() || halted()) continue;
      if (Number.isFinite(row.slot_at) && row.slot_at - current > UPLOAD_LEAD * MIN) continue;
      if (uploadBlocked(current)) continue;
      if (!material(clip, row.payload.version)) continue;
      // Hub rules G1 to G4: one upload at a time across accounts, spacing between accounts, hub daily cap, project pause.
      if (gate.blocked(accountId, current)) continue;
      sent = true;
      const release = gate.begin(accountId, current);
      try {
        logUpload(current);
        await upload(row, clip);
      } finally { release(); }
    }
    await refreshStats();
  }

  function tick() {
    busy ??= step().catch(error => report(`Publicação no YouTube: ${error.message}`)).finally(() => { busy = undefined; });
    return busy;
  }

  async function veto(clipId) {
    const row = one.get(clipId);
    if (!row) throw new Error('Este corte não tem publicação.');
    const parsed = { ...row, payload: JSON.parse(row.payload) };
    if (parsed.status === 'publicado') throw new Error('O Short já foi publicado. Apague pelo YouTube Studio se quiser removê-lo.');
    if (parsed.video_id) await api.remove(parsed.video_id);
    // The last upload error stays on the row: without it there is no way to tell later why nothing went out.
    save({ ...parsed, status: 'cancelado', error: parsed.error ? `Cancelado. Último erro: ${parsed.error.replace(/^Cancelado\. Último erro: /, '')}` : null });
  }

  function approve(clip, at, chosen, horizon = 'best') {
    const row = one.get(clip.id);
    // Publishing again after an error keeps the version chosen the first time.
    const version = chosen ?? (row ? JSON.parse(row.payload).version : undefined) ?? 'curto';
    if (row && ['enviando', 'agendado', 'publicado', 'teste'].includes(row.status)) throw new Error('Este corte já está no YouTube.');
    if (row && GONE.includes(row.status)) throw new Error('Este corte já foi publicado e depois removido na limpeza.');
    if (at !== undefined && (!Number.isFinite(at) || at < now() - MIN)) throw new Error('Escolha um horário futuro.');
    if (!owns(clip)) throw new Error('Este corte pertence a outra Marca e sai pelo canal dela.');
    if (halted()) throw new Error('Esta conta está pausada.');
    const created = schedule(clip, { mode: 'manual', at, version, horizon });
    void tick();
    return created;
  }

  async function status() {
    const connected = await auth.connected();
    // Errors are not cached, so enabling the API in the Cloud Console is picked up on the next check.
    if (connected && (!channel || channel.error)) channel = await api.channel().catch(error => ({ error: error.message }));
    if (!connected) channel = undefined;
    const planned = usedOn(brasiliaDay(now()));
    return { connected, channel, settings: settings(), interval: { current: interval(), ...(read('youtube-interval')?.data ?? {}) },
      today: rows().filter(row => row.status === 'publicado' && brasiliaDay(row.slot_at) === brasiliaDay(now())).length,
      limitUntil: limitUntil() || null, accountId, state: accountState(), warmup: warmup(),
      capacity: { ...capacity(), limit: dayLimit(), planned, remaining: Math.max(0, dayLimit() - planned) } };
  }

  // Deletes the publication record of a clip that is being removed for good.
  function discard(clipId) {
    const row = one.get(clipId);
    if (row && ['enviando', 'agendado', 'publicado', 'teste'].includes(row.status)) throw new Error('Este corte está no YouTube. Cancele a publicação antes.');
    database.prepare('DELETE FROM publications WHERE clip_id = ? AND account_id = ?').run(clipId, accountId);
  }

  // Why a published Short is a cleanup candidate, or undefined. Protected: any like, or fewer than 7 days on air.
  const reasonFor = (row, measured) => {
    const views = row.payload.views7d;
    if (row.status !== 'publicado' || !Number.isFinite(views) || now() < row.slot_at + CLEAN_AFTER) return undefined;
    if (views >= CLEAN_MAX_VIEWS || row.payload.likes > 0) return undefined;
    if (measured.length >= CLEAN_SAMPLE && views >= CLEAN_RATIO * median(measured)) return undefined;
    return measured.length >= CLEAN_SAMPLE
      ? `${views} views em 7 dias, menos de ${Math.round(CLEAN_RATIO * 100)}% da mediana do canal (${Math.round(median(measured))}).`
      : `${views} views em 7 dias (menos de ${CLEAN_MAX_VIEWS}).`;
  };
  const list = () => {
    const all = rows();
    const measured = all.filter(row => ['publicado', ...GONE].includes(row.status)).map(row => row.payload.views7d).filter(Number.isFinite);
    return all.map(row => ({ ...row, cleanup: reasonFor(row, measured) }));
  };

  // Cleanup actions, one Short at a time and only after the user confirmed in the panel.
  // Hide: private, reversible in YouTube Studio. Erase: gone for good; allowed for candidates and for hidden ones.
  async function clean(clipId, action) {
    const { cleanup, ...row } = list().find(item => item.clip_id === clipId) ?? {};
    if (!row.clip_id) throw new Error('Este corte não tem publicação.');
    if (!row.video_id) throw new Error('Este corte não tem vídeo no YouTube.');
    if (action === 'hide' && !cleanup) throw new Error('Este Short não é candidato à limpeza (precisa de 7 dias no ar e poucas views).');
    if (action === 'erase' && !cleanup && row.status !== 'privado') throw new Error('Só dá para excluir candidatos à limpeza ou Shorts já tornados privados.');
    if (action === 'hide') {
      await api.hide(row.video_id);
      save({ ...row, status: 'privado', error: null, payload: { ...row.payload, hiddenAt: now() } });
    } else {
      // Already gone from YouTube counts as done.
      await api.remove(row.video_id).catch(error => { if (error.status !== 404) throw error; });
      save({ ...row, status: 'excluido', error: null, payload: { ...row.payload, erasedAt: now() } });
    }
  }

  const preview = clip => ({ best: proposal(clip, 'best'), soon: proposal(clip, 'soon') });

  return { tick, validate, approve, veto, discard, preview, status, saveSettings, list, clean, forget: () => { channel = undefined; },
    confirmed: () => rows().filter(row => row.video_id && ['agendado', 'publicado'].includes(row.status)).map(row => row.clip_id) };
}

module.exports = { createPublisher, planSlot, adaptInterval, hourScores, dailyCapacity, nextQuotaReset, QUOTA_DAILY, WINDOW, FLOOR, CEIL };

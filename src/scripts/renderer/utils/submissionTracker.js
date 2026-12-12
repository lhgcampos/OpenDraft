import { t } from '../i18n/index.js';

export const SUBMISSION_STATUSES = ['sent', 'considering', 'requested', 'meeting', 'offer', 'passed'] ;


export function isKnownStatus(status) {
  return (SUBMISSION_STATUSES ).includes(status);
}

/** What a step in the history says: its status, or that the writer followed up. */
export function updateLabel(update) {
  return update.kind === 'followUp' ? t('projects:tracker.followUp.done') : statusLabel(update.status);
}

export function statusLabel(status) {
  if (isKnownStatus(status)) return t(`projects:tracker.status.${status}`);
  return status.trim() || t('projects:tracker.status.none');
}

export function statusTone(status) {
  if (status === 'passed') return 'closed';
  if (status === 'requested' || status === 'meeting' || status === 'offer') return 'good';
  return 'open';
}

/** A date as the log stores it: the writer's own calendar day, YYYY-MM-DD. */
export function logDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A logged date in the writer's language, or as stored when it is not a date. */
export function formatLogDate(date, locale) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(locale, { dateStyle: 'medium' });
}

/**
 * The changes of status, oldest first, beginning with the one it was logged
 * with. That first step is when the submission went out, so it takes the
 * entry's own date: an entry added today and dated 1 October went out on
 * 1 October, whenever it was written down. Later steps keep their own days.
 */
export function submissionHistory(entry) {
  if (!entry.history?.length) return entry.status.trim() ? [{ date: entry.date, status: entry.status }] : [];
  const [first, ...rest] = entry.history;
  return [{ ...first, date: entry.date || first.date }, ...rest];
}

/** The entry with its status changed on `date`, the change kept in its history. */
export function withStatus(entry, status, date) {
  if (status === entry.status) return entry;
  return { ...entry, status, history: [...submissionHistory(entry), { date, status }] };
}

/** When anything last happened to it: its last change of status, or when it went out. */
export function lastActivity(entry) {
  const history = submissionHistory(entry);
  return history[history.length - 1]?.date || entry.date;
}

/** Most recent activity first; an entry with no date last. */
export function sortSubmissions(entries) {
  return [...entries].sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)));
}

export function submissionCounts(entries) {
  const counts = { open: 0, good: 0, closed: 0 };
  for (const entry of entries) counts[statusTone(entry.status)]++;
  return counts;
}

// ── Follow-ups ──────────────────────────────────────────────────────────────

export const DEFAULT_FOLLOW_UP_WEEKS = 6;
export const MAX_FOLLOW_UP_WEEKS = 52;

/** A number of weeks to wait, kept between 1 and the most allowed: 0 is 1 week, nonsense the default. */
export function clampFollowUpWeeks(weeks) {
  if (!Number.isFinite(weeks)) return DEFAULT_FOLLOW_UP_WEEKS;
  return Math.min(MAX_FOLLOW_UP_WEEKS, Math.max(1, Math.round(weeks)));
}

/** What the weeks box holds once the writer leaves it: their number, or what it was when it holds none. */
export function parseFollowUpWeeks(text, current) {
  const n = Number(text.trim());
  return text.trim() === '' || !Number.isFinite(n) ? current : clampFollowUpWeeks(n);
}

/** Still waiting on the other side. A status typed by hand may as well mean "passed", so it is left alone. */
const AWAITING = ['sent', 'considering', 'requested'] ;

/** Whole days from a logged date to `today`, by the calendar; null for a date that is not one. */
export function daysSince(date, today) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const then = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.floor((now - then) / 86_400_000);
}

/** How many whole weeks it has been quiet, when that is long enough to chase it up; otherwise null. */
export function followUpDue(entry, today, weeks) {
  if (!AWAITING.includes(entry.status)) return null;
  const days = daysSince(lastActivity(entry), today);
  return days !== null && days >= weeks * 7 ? Math.floor(days / 7) : null;
}

/** The entry followed up on `date`: kept in its history, which starts the wait again. */
export function withFollowUp(entry, date) {
  return { ...entry, history: [...submissionHistory(entry), { date, status: entry.status, kind: 'followUp' }] };
}

/** A short note to send, to start from. */
export function followUpNote(entry, title, locale) {
  const name = entry.submitted_to.trim();
  return t('projects:tracker.followUp.note', {
    greeting: name ? t('projects:tracker.followUp.greeting', { name }) : t('projects:tracker.followUp.greetingBlank'),
    title,
    date: formatLogDate(entry.date, locale),
  });
}

/** A new entry: sent today, to be filled in. */
export function newSubmission(id, date) {
  return { id, date, submitted_to: '', type: '', status: 'sent', notes: '', history: [{ date, status: 'sent' }] };
}

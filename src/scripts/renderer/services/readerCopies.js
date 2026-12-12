import { getApiBase } from '../config.js';
import { authedFetch } from './authedFetch.js';
import { ApiError, handleNonOkResponse } from './api.js';
import { jsonBlockText } from '../utils/nodeText.js';
import { sha256Hex } from '../utils/sha256.js';
import { isNonPrintingType } from '../utils/nonPrinting.js';


/** The `error` code in a failed request's JSON detail (`{ error, message }`), if any. */
export function errorCode(err) {
  const detail = err instanceof ApiError ? (err.body )?.detail : null;
  const code = detail && typeof detail === 'object' ? (detail ).error : null;
  return typeof code === 'string' ? code : null;
}

/** Longest refusal shown as is; anything longer is not a message meant for the writer. */
const REFUSAL_MAX = 300;

/**
 * Why a plugin's gate refused the writer (a 403 with `detail.message`, such
 * as `quota:check:create_reader_copy`), to show in place of the generic
 * failure. Null for anything else, and for a 403 another dialog already
 * handled (an unverified email).
 */
export function refusalMessage(err) {
  if (!(err instanceof ApiError) || err.handled || err.status !== 403) return null;
  const detail = (err.body )?.detail;
  const message = detail && typeof detail === 'object' ? (detail ).message : null;
  if (typeof message !== 'string') return null;
  const text = message.trim();
  return text && text.length <= REFUSAL_MAX ? text : null;
}

/** A local date (YYYY-MM-DD) for the expiry picker, from a stored ISO time. */
export function expiryChoiceFor(expiresAt) {
  if (!expiresAt) return { choice: 'never', date: '' };
  const when = new Date(expiresAt);
  if (Number.isNaN(when.getTime())) return { choice: 'never', date: '' };
  const pad = (n) => String(n).padStart(2, '0');
  return { choice: 'date', date: `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}` };
}

export function readerFailure(err) {
  const status = err instanceof ApiError ? err.status : 0;
  if (status === 404) return 'gone';
  if (status === 410) return 'expired';
  if (status === 401 || status === 403) {
    return { status, detail: ((err ).body )?.detail ?? null };
  }
  return 'error';
}

/** A link's expiry as the writer picks it: never, in 7 or 30 days, or at the end of a chosen day. */


/** The expiry as the server takes it: null for none, undefined when the chosen date is not ahead. */
export function expiryTime(expiry, now = new Date()) {
  if (expiry.choice === 'never') return null;
  if (expiry.choice === 'date') {
    // The end of the chosen day, where the writer is.
    const [y, m, d] = expiry.date.split('-').map(Number);
    if (!y || !m || !d) return undefined;
    const end = new Date(y, m - 1, d, 23, 59, 59, 999);
    return end > now ? end.toISOString() : undefined;
  }
  return new Date(now.getTime() + Number(expiry.choice) * 86_400_000).toISOString();
}

/** Nodes that only hold paragraphs side by side: dual dialogue, and an AV script's rows of video and audio cells. */
const CONTAINERS = new Set(['dualDialogue', 'dualDialogueColumn', 'avBlock', 'avRow', 'avCell']);

/** What a reader sees of the script: printing paragraphs, in order, side-by-side ones one after the other. */
export function readerBlocks(doc) {
  const out = [];
  const visit = (node) => {
    const type = node.type ?? '';
    if (CONTAINERS.has(type)) {
      for (const child of node.content ?? []) visit(child);
      return;
    }
    if (type.startsWith('titlePage') || isNonPrintingType(type)) return;
    out.push({ type, text: jsonBlockText(node) });
  };
  for (const node of doc.content ?? []) visit(node);
  // Blank lines carry nothing for a reader and would only be places to comment on.
  return out.filter((block) => block.text.trim());
}

/** The web address a copy is read at, on the server the API is on. */
export function readerLink(token, base = getApiBase(), here = typeof window !== 'undefined' ? window.location.origin : '') {
  const url = new URL(base, here || undefined);
  return `${url.origin}${url.pathname.replace(/\/api\/?$/, '')}/read/${encodeURIComponent(token)}`;
}

async function call(path, init = {}, signedIn = true) {
  const url = `${getApiBase()}${path}`;
  const options = { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ) } };
  // A reader's own requests carry the site's cookies, so a server plugin that
  // put a check in front of a copy can recognise a reader it let through.
  if (!signedIn) options.credentials = init.credentials ?? 'same-origin';
  const res = signedIn ? await authedFetch(url, options) : await fetch(url, options);
  if (!res.ok) {
    if (signedIn) await handleNonOkResponse(res, 'Reader copies');
    throw await readerError(res);
  }
  return res.json() ;
}

/**
 * A reader's failed request, with the server's body. Kept apart from the
 * app's own error handling: a 401 on a shared copy is the copy's own check
 * (see `reader-gate`), not the visitor's account, so it must never sign
 * anyone out or open a sign-in prompt.
 */
async function readerError(res) {
  const text = await res.text().catch(() => '');
  let body = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON: keep the text.
  }
  return new ApiError(res.status, body, `Reader copy request failed (${res.status})`);
}

export const readerCopies = {
  /** A live copy sends no paragraphs: the server reads the saved script. */
  create: (title, doc, source, options = {}) => {
    const mode = options.mode ?? 'frozen';
    return call('/reader-copies', {
      method: 'POST',
      body: JSON.stringify({
        title, source, mode,
        ...(mode === 'frozen' ? { blocks: readerBlocks(doc) } : {}),
        ...(options.expiresAt ? { expires_at: options.expiresAt } : {}),
      }),
    });
  },
  /** Set, move or remove (null) a shared copy's expiry. */
  setExpiry: (token, expiresAt) =>
    call(`/reader-copies/${encodeURIComponent(token)}`, {
      method: 'PATCH', body: JSON.stringify({ expires_at: expiresAt }),
    }),
  list: () => call('/reader-copies'),
  feedback: (token) =>
    call(`/reader-copies/${encodeURIComponent(token)}/feedback`),
  deleteFeedback: (token, id) =>
    call(`/reader-copies/${encodeURIComponent(token)}/feedback/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Delete a copy no longer shared, and its notes. */
  forget: (token) =>
    call(`/reader-copies/${encodeURIComponent(token)}?permanently=true`, { method: 'DELETE' }),
  revoke: (token) => call(`/reader-copies/${encodeURIComponent(token)}`, { method: 'DELETE' }),
  /** For anyone with the link: no account needed. `headers` are for a plugin's own check (`reader-gate`). */
  read: (token, headers) =>
    call(`/read/${encodeURIComponent(token)}`, { headers }, false),
  /** `seen` is the paragraph's text as the reader saw it: a live copy saved
   * again since finds it there, or refuses the note (409, `changed`). */
  sendFeedback: (token, paragraph, text, name, headers, seen) =>
    call(`/read/${encodeURIComponent(token)}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ paragraph, text, name, ...(seen !== undefined ? { paragraph_hash: sha256Hex(seen) } : {}) }),
      headers,
    }, false),
};

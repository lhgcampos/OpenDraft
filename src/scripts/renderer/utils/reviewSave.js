import { withoutSuggestionsJSON } from '../editor/suggestions.js';
import { sha256Hex } from './sha256.js';

/** Increment with incompatible proposal payloads, independently of .odraft's envelope. */
export const REVIEW_SAVE_VERSION = 1;
export const REVIEW_SNAPSHOT_KEY = '_reviewSnapshot';

function documentPart(value) {
  return {
    type: value.type ,
    ...(value.attrs ? { attrs: value.attrs  } : {}),
    content: value.content ,
  };
}
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => JSON.stringify(key) + ':' + canonical(item))
        .join(',') +
      '}'
    );
  return JSON.stringify(value) ?? 'null';
}
function baselineHash(doc) {
  return sha256Hex(canonical(doc));
}

function needsReviewEnvelope(node) {
  return (
    !!node.marks?.some((mark) => mark.type === 'suggestionFormat') ||
    !!node.content?.some(needsReviewEnvelope)
  );
}

/**
 * Older schemas see accepted content only. The full live review is metadata,
 * which they ignore, rather than an unknown mark that can empty the document.
 * The fallback hash prevents resurrecting an old review over subsequently edited text.
 */
export function prepareReviewSave(content) {
  if (!content || typeof content !== 'object') return content;
  const payload = content ;
  if (payload.type !== 'doc' || !Array.isArray(payload.content)) return content;
  const doc = documentPart(payload);
  if (!needsReviewEnvelope(doc)) return content;
  const fallback = withoutSuggestionsJSON(doc);
  return {
    ...payload,
    ...fallback,
    [REVIEW_SNAPSHOT_KEY]: {
      version: REVIEW_SAVE_VERSION,
      baseline: baselineHash(fallback),
      document: doc,
    },
  } ;
}

/** New clients recover pending proposals; legacy edits always win over the sidecar. */
export function restoreReviewContent(content) {
  if (!content || typeof content !== 'object') return content;
  const payload = content ;
  const snapshot = payload[REVIEW_SNAPSHOT_KEY]


  if (
    !snapshot ||
    snapshot.version !== REVIEW_SAVE_VERSION ||
    typeof snapshot.baseline !== 'string' ||
    !snapshot.document ||
    snapshot.document.type !== 'doc' ||
    !Array.isArray(snapshot.document.content) ||
    payload.type !== 'doc' ||
    !Array.isArray(payload.content)
  )
    return content;
  const current = documentPart(payload);
  // Parsing and loading may both visit the same payload. Restoration is idempotent.
  if (canonical(current) === canonical(snapshot.document)) return content;
  const fallback = withoutSuggestionsJSON(snapshot.document);
  if (
    baselineHash(current) !== snapshot.baseline ||
    baselineHash(fallback) !== snapshot.baseline
  )
    return content;
  return { ...payload, ...snapshot.document } ;
}

/** Script API write boundaries also cover imports that don't use buildSaveContent. */
export function prepareScriptWrite(
  data,
) {
  return data.content === undefined
    ? data
    : { ...data, content: prepareReviewSave(data.content) };
}

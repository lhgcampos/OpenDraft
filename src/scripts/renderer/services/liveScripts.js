import { cloudApi } from './cloudApi.js';
import { ApiError, isSharedProjectId } from './api.js';
import { showToast } from '../components/Toast.jsx';
import { t } from '../i18n/index.js';

/** The server's own words for a failed request, when it gave any. */
export function errorText(err) {
  if (err instanceof ApiError) {
    const detail = (err.body )?.detail;
    if (typeof detail === 'string' && detail) return detail;
    const message = (detail )?.message;
    if (typeof message === 'string' && message) return message;
  }
  return err instanceof Error ? err.message : String(err);
}

/** A direct save refused because the script is now edited in a live session. */
export function isScriptLiveError(err) {
  if (!(err instanceof ApiError) || err.status !== 409) return false;
  const detail = (err.body )?.detail;
  return detail?.error === 'script_is_live';
}

/** Whether a script opens through its live session. */
export function opensLive(projectId, script) {
  return isSharedProjectId(projectId) || !!script?.live;
}

/** Title for edits kept beside a script, as kept copies are named elsewhere. */
export const keptCopyTitle = (title) =>
  `${title || 'Untitled Screenplay' /* i18n-ignore: stored as the document title */} (device copy)` /* i18n-ignore: stored as the document title */;

/**
 * Keep edits that can no longer be saved to a script, because it went live
 * since they were made, as a screenplay of their own beside it. Returns the
 * copy's title, or null after telling the writer it could not be kept.
 */
export async function keepEditsBeside(
  projectId, title, content, format = 'json',
) {
  const copyTitle = keptCopyTitle(title);
  try {
    await cloudApi.createScript(projectId, { title: copyTitle, content, format });
    return copyTitle;
  } catch (err) {
    console.error('[live] Could not keep the edits beside the live script:', err);
    showToast(t('projects:view.nowLiveNotKept', { error: errorText(err) }), 'error');
    return null;
  }
}

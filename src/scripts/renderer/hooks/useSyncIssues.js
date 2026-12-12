/** Where the sync-issue views read from, and how the Sync issues panel is opened. */
import { useSyncExternalStore } from 'react';
import { currentAccountSyncStatus, subscribeDeviceSync, syncItemsNeedingDecision } from '../services/deviceProjectSync.js';
import { needsDecision, } from '../services/syncAttempts.js';

export const OPEN_SYNC_ISSUES = 'opendraft:open-sync-issues';


export function openSyncIssues(detail = {}) {
  window.dispatchEvent(new CustomEvent(OPEN_SYNC_ISSUES, { detail }));
}

/** How many items wait for a decision, across every project. */
export function useSyncIssueCount() {
  const count = () => syncItemsNeedingDecision().length;
  return useSyncExternalStore(subscribeDeviceSync, count, count);
}

/** The failing items of one project, as last published, while it syncs with the
 * account signed in now: another account's items show nowhere. */
export function useProjectSyncItems(projectId) {
  const read = () => (projectId ? currentAccountSyncStatus(projectId) : null);
  const status = useSyncExternalStore(subscribeDeviceSync, read, read);
  return status?.items ?? [];
}

/** The open screenplay's item (its text or its title) that waits for a decision, if any. */
export function useStuckScriptItem(projectId, scriptId) {
  const items = useProjectSyncItems(projectId);
  return scriptId ? items.find(record => needsDecision(record)
    && (record.item === `script:${scriptId}` || record.item === `title:${scriptId}`)) : undefined;
}

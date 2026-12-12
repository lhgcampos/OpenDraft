import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { dispatchApiEvent } from '../services/api.js';
import {
  deviceSyncStatus, readDeviceSyncMerge, readDeviceSyncStatus, DeviceSyncMessage, resolveDeviceSyncIssue,
  restartDeviceProjectSync, setDeviceProjectSync, subscribeDeviceSync,
} from '../services/deviceProjectSync.js';
import { MergeConflictDialog, } from './MergeConflictDialog.jsx';
import { SyncIssuesSummary } from './SyncIssues.jsx';
import { showToast } from './Toast.jsx';
import { useSettingsStore } from '../stores/settingsStore.js';


export function DeviceProjectSyncControl({ projectId, onSync }) {
  const { t } = useTranslation(['projects', 'toolbar', 'story']);
  const status = useSyncExternalStore(subscribeDeviceSync, () => deviceSyncStatus(projectId));
  const account = useSettingsStore(state => state.collabAuth.user?.id);
  const accessToken = useSettingsStore(state => state.collabAuth.accessToken);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [merge, setMerge] = useState


(null);
  const lastSynced = status?.lastSynced ?? 0;
  useEffect(() => {
    void readDeviceSyncStatus(projectId).catch(() => setError('problem'));
  }, [projectId, account]);
  useEffect(() => { if (lastSynced) onSync(); }, [lastSynced, onSync]);

  const enabled = status?.enabled === true;
  const state = status?.state;
  const issues = status?.issues ?? [];
  const attention = status?.attention ?? null;

  const run = async (task, resolving = false) => {
    setError(null);
    setBusy(true);
    try {
      const outcome = await task();
      if (outcome && outcome !== 'ok') setError(outcome);
    } catch (failure) {
      // A message the sync service wrote for the writer, else a generic one.
      setError(failure instanceof DeviceSyncMessage ? failure.message : resolving ? t('sync.resolveFailed') : 'problem');
    } finally {
      setBusy(false);
    }
  };
  const toggle = () => {
    if (!enabled && !accessToken) {
      dispatchApiEvent('opendraft:auth-required');
      return;
    }
    void run(() => setDeviceProjectSync(projectId, !enabled));
  };
  const resolve = (issue, keep) =>
    void run(() => resolveDeviceSyncIssue(projectId, issue.id, keep), true);
  const openMerge = (issue) => void run(async () => {
    const copies = await readDeviceSyncMerge(projectId, issue.id);
    setMerge({ issue, ...copies });
  }, true);
  // Errors propagate to the dialog, which shows them and stays open.
  const settleMerge = async (outcome) => {
    if (!merge) return;
    try {
      await resolveDeviceSyncIssue(projectId, merge.issue.id, outcome.kind,
        outcome.kind === 'merged' ? outcome.content : undefined,
        outcome.kind === 'merged' ? outcome.cloudRevision : undefined);
    } catch (failure) {
      console.error('[cloud] could not settle the merge:', failure);
      throw failure instanceof DeviceSyncMessage ? failure : new Error(t('sync.resolveFailed'));
    }
    setMerge(null);
    onSync();
    if (outcome.kind === 'merged') showToast(t('merge.mergedToast'), 'success');
  };

  const summary = error
    ? (error === 'account' ? t('sync.account') : error === 'linked' ? t('sync.linked')
      : error === 'problem' ? t('toolbar:status.save.cloudProblem') : error)
    : !enabled ? t('sync.description')
    : attention === 'account' ? t('sync.attentionAccount')
    : attention === 'missing' ? t('sync.attentionMissing')
    : attention === 'linked' ? t('sync.linked')
    : t(({
      off: 'sync.description',
      pending: 'sync.waiting',
      syncing: 'toolbar:status.save.cloudSyncing',
      synced: 'toolbar:status.save.cloudSynced',
      conflict: 'sync.conflict',
      problem: 'toolbar:status.save.cloudProblem',
    } )[state ?? 'off']);

  return (
    <div className="device-sync">
      <div className="project-scripts-actions">
        <button className="project-action-btn" type="button" disabled={busy || !status}
          onClick={toggle}>
          {t(enabled ? 'sync.stop' : 'sync.start')}
        </button>
        {enabled && attention === 'account' && (
          <button className="project-action-btn" type="button" disabled={busy}
            onClick={() => void run(() => restartDeviceProjectSync(projectId))}>{t('sync.accountSwitch')}</button>
        )}
        {enabled && attention === 'missing' && (
          <button className="project-action-btn" type="button" disabled={busy}
            onClick={() => void run(() => restartDeviceProjectSync(projectId))}>{t('sync.restart')}</button>
        )}
        <span role="status">
          {summary}
          {enabled && !error && !attention && (state === 'pending' || state === 'conflict' || state === 'problem')
            && status?.pendingExtras.map(part => (
              <span key={part}> · {t(({
                details: 'properties.title', locations: 'story:navigator.tabs.locations', assets: 'view.tab.assets',
              } )[part])}</span>
            ))}
          {!!lastSynced && !error && <> · {t('toolbar:status.save.cloudLastSync', { time: new Date(lastSynced).toLocaleString() })}</>}
        </span>
      </div>
      {enabled && !attention && <SyncIssuesSummary projectId={projectId} />}
      {enabled && !error && !attention && status?.onOpen && state === 'synced' && (
        <p className="device-sync-note">{t('sync.updatesOnOpen')}</p>
      )}
      {enabled && !attention && issues.length > 0 && (
        <ul className="device-sync-issues" aria-label={t('sync.conflict')}>
          {issues.map(issue => (
            <li key={issue.id}>
              <span className="device-sync-issue-title">{issue.title || issue.id}</span>
              {' · '}
              {/* Only conflicts are listed here: a refused screenplay, a full
                  account included, is an item in Sync issues (SyncIssuesSummary). */}
              <span>{t('sync.issueConflict')}</span>
              {' '}
              <button className="project-action-btn" type="button" disabled={busy}
                onClick={() => openMerge(issue)}>{t('merge.reviewMerge')}</button>
              <button className="project-action-btn" type="button" disabled={busy}
                onClick={() => resolve(issue, 'device')}>{t('sync.keepDevice')}</button>
              <button className="project-action-btn" type="button" disabled={busy}
                onClick={() => resolve(issue, 'cloud')}>{t('sync.keepCloud')}</button>
            </li>
          ))}
          <li className="device-sync-note">{t('sync.resolveNote')}</li>
        </ul>
      )}
      {merge && (
        <MergeConflictDialog title={merge.title || merge.issue.title} base={merge.base} device={merge.device}
          cloud={merge.cloud} cloudRevision={merge.cloudRevision} onResolve={settleMerge} onClose={() => setMerge(null)} />
      )}
    </div>
  );
}

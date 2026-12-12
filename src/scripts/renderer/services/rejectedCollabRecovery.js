/** A refused socket must leave a working local editor, retaining the host's project. */
export function recoverRejectedCollaboration(recovery) {
  if (recovery.doc) {
    recovery.preserve(recovery.doc,
      recovery.isHost ? recovery.projectId : null,
      recovery.isHost ? recovery.scriptId : null);
  }
  recovery.disconnect();
  setTimeout(() => {
    if (!recovery.isCurrent()) return;
    recovery.leave();
    if (!recovery.isHost) recovery.clearGuestProject();
    recovery.markUnsaved();
    recovery.remount();
  }, 0);
}

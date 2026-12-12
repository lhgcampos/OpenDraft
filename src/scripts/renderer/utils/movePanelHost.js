/** Reparent a portal while preserving focus and selection. */
export function movePanelHost(host, target) {
  if (host.parentElement === target) return;
  const movable = target ;
  if (movable.moveBefore && host.isConnected && target.isConnected) {
    movable.moveBefore(host, null);
    return;
  }
  const focused = document.activeElement instanceof HTMLElement && host.contains(document.activeElement)
    ? document.activeElement : null;
  const field = focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement ? focused : null;
  const start = field?.selectionStart;
  const end = field?.selectionEnd;
  const direction = field?.selectionDirection;
  const selection = window.getSelection();
  // Inputs own their selection separately from the document selection.
  const range = !field && selection?.rangeCount && host.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
  target.appendChild(host);
  focused?.focus({ preventScroll: true });
  if (field && start != null && end != null) field.setSelectionRange(start, end, direction ?? undefined);
  if (selection && range) {
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

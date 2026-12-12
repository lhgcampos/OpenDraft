import { useEffect } from 'react';

/** The same second row for every built-in toolbar popup, including overflow. */
export function toolbarChoiceLine(trigger) {
  try {
    const toolbar = trigger.closest('.toolbar--choice-line');
    if (!toolbar) return null;
    const box = toolbar.getBoundingClientRect();
    const style = getComputedStyle(toolbar);
    const left = parseFloat(style.paddingLeft) || 0;
    const right = parseFloat(style.paddingRight) || 0;
    const width = box.width - left - right;
    if (width <= 0) return null;
    return { left: box.left + left, top: box.top + (parseFloat(style.paddingTop) || 0) + 44 + (parseFloat(style.rowGap) || 0), width, height: 44 };
  } catch (error) {
    console.warn("[toolbar] Could not measure the choice row", error);
    return null;
  }
}

/** Dismiss when focus leaves the popup and its trigger. */
export function useChoiceLineLifecycle(
  open, trigger, popup, close,
) {
  useEffect(() => {
    if (!open) return;
    const focus = (e) => {
      if (e.target instanceof Element && e.target.closest('.toolbar-choice-line, .od-select-popup--line')) return;
      if (e.target instanceof Node && !popup.current?.contains(e.target) && e.target !== trigger.current) close();
    };
    document.addEventListener('focusin', focus);
    return () => {
      document.removeEventListener('focusin', focus);
    };
  }, [open, trigger, popup, close]);
}

/** Horizontal mixed command rows use native button/radio/checkbox semantics. */
export function moveChoiceFocus(e) {
  if (e.defaultPrevented || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
  const target = e.target ;
  if (target.matches('input:not([type=checkbox]):not([type=radio]), textarea')) return;
  const controls = [...e.currentTarget.querySelectorAll('.toolbar-choice-options button:not(:disabled), .toolbar-choice-options input:not(:disabled)')]
    .filter(el => el.getBoundingClientRect().width > 0);
  const i = controls.indexOf(target);
  if (i < 0) return;
  const forward = getComputedStyle(e.currentTarget).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
  let next = i;
  if (e.key === forward) next = Math.min(i + 1, controls.length - 1);
  else if (e.key === (forward === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft')) next = Math.max(i - 1, 0);
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = controls.length - 1;
  else if (e.key === 'Enter' && target.matches('input')) { e.preventDefault(); target.click(); return; }
  else return;
  e.preventDefault();
  controls[next]?.focus();
  controls[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Reposition after React applies viewport geometry to the toolbar. */
export function useChoiceLinePosition(open, trigger, refresh) {
  useEffect(() => {
    const toolbar = trigger.current?.closest('.toolbar');
    if (!open || !toolbar) return;
    let frame = 0;
    const update = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(refresh); };
    const resize = new ResizeObserver(update);
    const mutation = new MutationObserver(update);
    resize.observe(toolbar);
    mutation.observe(toolbar, { attributes: true, attributeFilter: ['style', 'class'] });
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      resize.disconnect(); mutation.disconnect(); cancelAnimationFrame(frame);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, [open, trigger, refresh]);
}

/** Editor formatting schedules caret focus on a frame. Restore the dropdown
 * afterwards, without stealing focus from a newly opened dialog or control. */
export function restoreChoiceFocus(trigger) {
  requestAnimationFrame(() => {
    const active = document.activeElement;
    if (!trigger.current?.isConnected || document.querySelector('[aria-modal="true"]')) return;
    if (active === document.body || active === trigger.current) trigger.current.focus();
  });
}

/**
 * Touch gesture hooks for mobile devices.
 *
 * All gesture logic is centralized here — components consume these hooks
 * with minimal wiring. No external gesture library; vanilla touch/pointer events.
 */

import { useEffect, useRef, useState, } from 'react';

// ── Utility: detect touch device ────────────────────────────────────────────

/** Returns true when the device supports touch input. */
export function useIsTouchDevice() {
  const [isTouch] = useState(
    () => typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0,
  );
  return isTouch;
}

// ── Delayed unmount for CSS transitions ─────────────────────────────────────


/**
 * How long a side panel needs to stay mounted while it closes.
 *
 * Only the overlay layout (≤900px) slides panels out; on a wide screen the
 * panel is part of the flex row and `panel-closing` has no transition, so
 * keeping it in the DOM for 250 ms reads as a frozen close.
 */
export function panelCloseDelay(durationMs = 250) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 0;
  return window.matchMedia('(max-width: 900px)').matches ? durationMs : 0;
}

/**
 * Keeps a component in the DOM during its close animation.
 *
 * When `isOpen` flips true → sets shouldRender immediately, then on the
 * next frame sets animationState to 'entering' → 'entered'.
 * When `isOpen` flips false → sets 'exiting', waits `durationMs`, then
 * sets shouldRender=false and 'exited'.
 */
export function useDelayedUnmount(isOpen, durationMs = 250) {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [animationState, setAnimationState] = useState(
    isOpen ? 'entered' : 'exited',
  );

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setAnimationState('entering');
      const raf = requestAnimationFrame(() => {
        // Double-rAF ensures the DOM has the 'entering' class before switching
        requestAnimationFrame(() => setAnimationState('entered'));
      });
      return () => cancelAnimationFrame(raf);
    } else {
      setAnimationState('exiting');
      const timer = setTimeout(() => {
        setShouldRender(false);
        setAnimationState('exited');
      }, durationMs);
      return () => clearTimeout(timer);
    }
  }, [isOpen, durationMs]);

  return { shouldRender, animationState };
}

// ── Swipe from screen edge to open a panel ──────────────────────────────────


export function useSwipeEdge(config) {
  const {
    edge,
    edgeInsetPx = 0,
    edgeZonePx = 20,
    thresholdPx = 60,
    onSwipe,
    enabled = true,
    maxWidthPx = Infinity,
    root,
  } = config;

  const startRef = useRef(null);

  useEffect(() => {
    if (!enabled) return;
    const el = root ? root.current : null;
    if (root && !el) return;
    const target = el ?? document;

    const handleStart = (e) => {
      startRef.current = null;
      if (window.innerWidth > maxWidthPx) return;
      const touch = e.touches[0];
      if (!touch) return;
      // An element that owns its swipes owns every touch that starts on it.
      // On a phone the right-hand panels are 100vw, so their own left edge sits
      // exactly where the navigator's open-gesture zone is: swiping a note
      // panel away also slid the navigator in. Marked by useSwipeDismiss, so
      // any panel with a dismiss gesture suppresses this one automatically,
      // and a docked panel that leaves the edge clear still does not. A
      // root-scoped hook is the owner, so it skips the check.
      if (!el && (e.target )?.closest?.('[data-swipe-zone]')) return;
      const bounds = el ? el.getBoundingClientRect() : null;
      const left = bounds ? bounds.left : 0;
      const right = bounds ? bounds.right : window.innerWidth;
      const distanceFromEdge = edge === 'left' ? touch.clientX - left : right - touch.clientX;
      if (distanceFromEdge >= edgeInsetPx && distanceFromEdge < edgeInsetPx + edgeZonePx) {
        startRef.current = { x: touch.clientX, y: touch.clientY };
      }
    };

    const handleEnd = (e) => {
      if (window.innerWidth > maxWidthPx) startRef.current = null;
      if (!startRef.current) return;
      const touch = e.changedTouches[0];
      if (!touch) { startRef.current = null; return; }
      const dx = touch.clientX - startRef.current.x;
      const dy = Math.abs(touch.clientY - startRef.current.y);
      startRef.current = null;

      // Must travel far enough horizontally and more horizontal than vertical
      const travelledEnough =
        edge === 'left' ? dx > thresholdPx : -dx > thresholdPx;
      if (travelledEnough && Math.abs(dx) > dy) {
        onSwipe();
      }
    };

    const handleCancel = () => {
      startRef.current = null;
    };

    target.addEventListener('touchstart', handleStart , { passive: true });
    target.addEventListener('touchend', handleEnd , { passive: true });
    target.addEventListener('touchcancel', handleCancel);
    return () => {
      target.removeEventListener('touchstart', handleStart );
      target.removeEventListener('touchend', handleEnd );
      target.removeEventListener('touchcancel', handleCancel);
    };
    // `root.current` is in the deps on purpose: the element can mount after
    // this effect first runs — the manual's layout appears only once its
    // status has loaded — and a ref changing does not re-render on its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edge, edgeInsetPx, edgeZonePx, thresholdPx, onSwipe, enabled, maxWidthPx, root, root?.current]);
}

// ── Swipe on a panel to dismiss it ──────────────────────────────────────────


export function useSwipeDismiss(
  ref,
  config,
) {
  const { direction, thresholdPx = 80, onDismiss, enabled = true, fromInteractive = false } = config;
  const startRef = useRef(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;

    let dragging = false;

    /** True when the touch started on an interactive element. */
    let onInteractive = false;

    const isInteractive = (target) => {
      if (!target || target === el) return false;
      // Walk up from target to panel, checking each element
      let node = target;
      while (node && node !== el) {
        // Native interactive elements
        const tag = node.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' ||
            tag === 'SELECT' || tag === 'A') return true;
        // ARIA roles
        const role = node.getAttribute('role');
        if (role === 'button' || role === 'link' || role === 'menuitem') return true;
        // Any element with cursor:pointer (set via CSS) is clickable
        if (getComputedStyle(node).cursor === 'pointer') return true;
        node = node.parentElement;
      }
      return false;
    };

    const handleStart = (e) => {
      const t = e.touches[0];
      // Skip swipe tracking when the touch starts on an interactive element
      // so that buttons, inputs, and links inside the panel work normally.
      onInteractive = !fromInteractive && isInteractive(e.target );
      if (onInteractive) { startRef.current = null; return; }
      startRef.current = { x: t.clientX, y: t.clientY };
      dragging = false;
    };

    const handleMove = (e) => {
      if (onInteractive || !startRef.current) return;
      const t = e.touches[0];
      let dx = t.clientX - startRef.current.x;

      // Only allow movement in the dismiss direction
      if (direction === 'right' && dx < 0) dx = 0;
      if (direction === 'left' && dx > 0) dx = 0;

      // If moving mostly vertically, ignore (don't hijack scroll)
      const dy = Math.abs(t.clientY - startRef.current.y);
      if (dy > Math.abs(dx) && Math.abs(dx) < 20) return;

      // Dead zone: require ≥15px horizontal movement before starting drag.
      // Without this, tiny finger movements during a tap call preventDefault()
      // which suppresses the synthesized click event on mobile browsers.
      if (Math.abs(dx) < 15) return;

      if (!dragging) {
        dragging = true;
        el.style.transition = 'none'; // only disable transition once actual drag starts
      }
      e.preventDefault();
      el.style.transform = `translateX(${dx}px)`;
    };

    const handleEnd = (e) => {
      if (onInteractive) { onInteractive = false; return; }
      if (!startRef.current || !dragging) {
        startRef.current = null;
        dragging = false;
        return;
      }
      const t = e.changedTouches[0];
      const dx = t.clientX - startRef.current.x;
      startRef.current = null;
      dragging = false;

      const dismissed =
        direction === 'right' ? dx > thresholdPx : -dx > thresholdPx;

      if (dismissed) {
        el.style.transition = 'transform 0.2s ease';
        el.style.transform = `translateX(${direction === 'right' ? '100%' : '-100%'})`;
        setTimeout(() => onDismissRef.current(), 200);
      } else {
        // Spring back
        el.style.transition = 'transform 0.25s ease';
        el.style.transform = '';
      }
    };

    const reset = () => {
      startRef.current = null;
      dragging = false;
      onInteractive = false;
      el.style.transition = '';
      el.style.transform = '';
    };

    // Tells useSwipeEdge that this element handles its own swipes, so an edge
    // gesture must not also fire for a touch that starts inside it.
    el.dataset.swipeZone = direction;

    el.addEventListener('touchstart', handleStart, { passive: true });
    el.addEventListener('touchmove', handleMove, { passive: false });
    el.addEventListener('touchend', handleEnd, { passive: true });
    el.addEventListener('touchcancel', reset);
    return () => {
      delete el.dataset.swipeZone;
      el.removeEventListener('touchstart', handleStart);
      el.removeEventListener('touchmove', handleMove);
      el.removeEventListener('touchend', handleEnd);
      el.removeEventListener('touchcancel', reset);
      reset();
    };
    // See the note in useSwipeEdge: the panel can mount after this effect has
    // already run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, direction, thresholdPx, enabled, fromInteractive, ref.current]);
}

// ── Pinch-to-zoom on the editor area ────────────────────────────────────────


export function usePinchZoom(
  ref,
  config,
) {
  const {
    currentZoom,
    onZoomChange,
    minZoom = 50,
    maxZoom = 300,
    enabled = true,
  } = config;

  const stateRef = useRef({
    initialDistance: 0,
    initialZoom: currentZoom,
    active: false,
  });
  // Keep current zoom in ref so the touchstart captures the latest value
  const zoomRef = useRef(currentZoom);
  zoomRef.current = currentZoom;
  const onZoomRef = useRef(onZoomChange);
  onZoomRef.current = onZoomChange;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;

    const getDistance = (t1, t2) =>
      Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

    const handleStart = (e) => {
      if (e.touches.length === 2) {
        stateRef.current = {
          initialDistance: getDistance(e.touches[0], e.touches[1]),
          initialZoom: zoomRef.current,
          active: true,
        };
      }
    };

    const handleMove = (e) => {
      if (!stateRef.current.active || e.touches.length !== 2) return;
      e.preventDefault(); // prevent native pinch-zoom

      const dist = getDistance(e.touches[0], e.touches[1]);
      const ratio = dist / stateRef.current.initialDistance;

      // Dead zone: ignore tiny scale changes (prevents zoom during two-finger scroll)
      if (ratio > 0.95 && ratio < 1.05) return;

      // Dampen the ratio so zoom feels smooth rather than jumpy.
      // A factor of 0.4 means only 40% of the raw pinch movement is applied.
      const dampenedRatio = 1 + (ratio - 1) * 0.55;
      const newZoom = Math.round(
        Math.min(maxZoom, Math.max(minZoom, stateRef.current.initialZoom * dampenedRatio)),
      );
      if (newZoom === zoomRef.current) return;
      onZoomRef.current(newZoom, {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      });
    };

    const handleEnd = () => {
      stateRef.current.active = false;
    };

    el.addEventListener('touchstart', handleStart, { passive: true });
    el.addEventListener('touchmove', handleMove, { passive: false });
    el.addEventListener('touchend', handleEnd);
    el.addEventListener('touchcancel', handleEnd);
    return () => {
      el.removeEventListener('touchstart', handleStart);
      el.removeEventListener('touchmove', handleMove);
      el.removeEventListener('touchend', handleEnd);
      el.removeEventListener('touchcancel', handleEnd);
    };
  }, [ref, minZoom, maxZoom, enabled]);
}

import { useImperativeHandle, useRef, } from 'react';
import { useModalAccessibility } from '../hooks/useModalAccessibility.js';

/** Preserves each dialog's existing dismissal and busy-state rules. */
export function ModalOverlay({ ref, dialogLabel, ...props }


) {
  const root = useRef(null);
  useModalAccessibility(root, true, dialogLabel);
  useImperativeHandle(ref, () => root.current, []);
  return <div {...props} ref={root} />;
}

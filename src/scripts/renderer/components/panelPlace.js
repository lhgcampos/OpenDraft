import { createContext } from 'react';

/** Where a panel is drawn: in a dock (it can pop out), in a panel window (it
 * can go back, or move to another window), or anywhere else — phones, the
 * fold layout, history — where it has no pop-out button. See PanelPopout.tsx. */


export const PanelPlaceContext = createContext({ where: 'none' });

export function panelWindowTitle(panel, script) {
  return script.trim() ? `${panel} — ${script}` : panel;
}

/** A window named by its panels, for "Add to the … window". */
export function panelWindowName(panels, label) {
  return panels.map(label).join(', ');
}

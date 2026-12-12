/**
 * Rendering a plugin panel slot (plugins/registry.ts, `PluginPanelEntry`):
 * the slot's panels kept current as plugins come and go, each inside a
 * boundary so one that throws leaves the rest of the app working.
 */

import React from 'react';


import { useSlotPanels } from './pluginSlotPanels.js';

/** Catches a plugin panel that throws, so the rest of the editor keeps working. */
export class PanelBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error(`[plugins] the "${this.props.id}" panel stopped working`, error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Every panel registered for `slot`, in order, each given `props`. Draws nothing when there are none. */
export function PluginSlot({ slot, props }) {
  const panels = useSlotPanels(slot);
  if (!panels.length) return null;
  return (
    <>
      {panels.map((p) => (
        <PanelBoundary key={p.id} id={p.id}>
          <p.component {...props} />
        </PanelBoundary>
      ))}
    </>
  );
}

/** A fresh open request wins; otherwise retain the writer's selected tab. */
export function reconcileFoldPanels(previous, panels) {
  const open = panels.filter(panel => panel.open);
  const opened = new Map(open.map(panel => [panel.id, panel.activationKey ?? null]));
  if (opened.size === previous.opened.size && open.every(panel => previous.opened.has(panel.id)
    && previous.opened.get(panel.id) === (panel.activationKey ?? null))) return previous;
  const activated = open.filter(panel => !previous.opened.has(panel.id)
    || previous.opened.get(panel.id) !== (panel.activationKey ?? null));
  return {
    opened,
    selected: activated.at(-1)?.id ?? (opened.has(previous.selected) ? previous.selected : open.at(-1)?.id ?? ''),
  };
}

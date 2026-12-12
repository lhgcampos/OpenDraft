export function companionView(state, history) {
  if (history) return { pane: null, main: false };
  if (state.outlineOpen) return { pane: 'outline', main: true };
  if (state.statisticsOpen) return { pane: null, main: false };
  if (state.beatBoardOpen) return { pane: 'beat-board', main: true };
  if (state.splitScreenOpen) return { pane: state.splitScreenPane, main: false };
  return { pane: state.indexCardsOpen ? 'index-cards' : null, main: state.indexCardsOpen };
}

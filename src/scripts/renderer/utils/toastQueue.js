/** How the toast stack changes; kept apart from the component so it can be tested. */


/** The same message again replaces the one already shown rather than stacking a copy. */
export function addToast(list, message) {
  return [...list.filter(item => item.text !== message.text || item.type !== message.type), message];
}

/** Errors raised for the previous account or connection no longer apply. */
export function withoutErrors(list) {
  return list.filter(item => item.type !== 'error');
}

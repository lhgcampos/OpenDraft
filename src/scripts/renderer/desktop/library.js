export function libraryBridge() {
  const library = (window ).openDraft;
  if (!library?.libraryPing) throw new Error('OpenDraft library is unavailable');
  return library;
}

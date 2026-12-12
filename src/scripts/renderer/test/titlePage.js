import {
  findTitlePageRegion,
  titlePageAttrsCarryData,

} from '../utils/titlePageRegion.js';

const plainText = (node) =>
  (node.content ?? []).map((child) => child.text ?? '').join('');

/** Resolve a parsed document's title-page region the way the app does. */
export function titleRegionOf(parsed) {
  return findTitlePageRegion(
    (parsed.content ?? []).map((node) => ({
      type: node.type ,
      hasText: plainText(node).trim().length > 0,
      hasTitleData: titlePageAttrsCarryData(node.attrs ),
    })),
  );
}

/** The one node in the run that carries the structured fields. */
export function titleNodeOf(parsed) {
  return (parsed.content ?? []).find(
    (node) =>
      node.type === 'titlePage' &&
      titlePageAttrsCarryData(node.attrs ),
  );
}

/** Element types of everything after the title page, in order. */
export function bodyTypesOf(parsed) {
  const { length } = titleRegionOf(parsed);
  return (parsed.content ?? []).slice(length).map((node) => node.type );
}

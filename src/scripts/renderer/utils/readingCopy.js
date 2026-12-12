export const READING_COPY = {
  sceneNumbersVisible: false,
  elementNumbersVisible: false,
  showRevisionMarks: false,
  colorRevisedPages: false,
  revisionColor: '',
  textColors: false,
  footnotes: null,
};

/** A name laid across every page, light enough to read the script through. */
export function recipientWatermark(text) {
  const name = text.trim();
  return name ? { text: name, opacity: 0.15, style: 'diagonal' } : null;
}

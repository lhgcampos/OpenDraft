import { create } from 'zustand';


export const useExternalSaveReview = create


((set, get) => ({
  queue: [],
  answer: (choice) => {
    const [request, ...queue] = get().queue;
    set({ queue });
    request?.resolve(choice);
  },
}));
let nextReviewId = 0;
export function reviewExternalSave(
  name,
  warnings = [],
) {
  return new Promise((resolve) =>
    useExternalSaveReview.setState((s) => ({
      queue: [...s.queue, { id: nextReviewId++, name, warnings, resolve }],
    })),
  );
}
export const externalScreenplay = (name) =>
  /\.(fdx|fadein|osf|fountain|txt|highland|wdz|celtx)$/i.test(name);

/**
 * Files OpenDraft has overwritten in this session with the writer's consent,
 * mapped to the modification time its own save left (0 where the platform has
 * no way to read one back).
 *
 * The original was backed up on that first overwrite, so a later save is only
 * replacing OpenDraft's own output: it neither asks again nor copies the file
 * again. If the time no longer matches, something else has written the file
 * since, and the next save is treated as a first overwrite once more.
 */
const ownWrites = new Map();
export function recordOwnWrite(bookmark, modifiedMs) {
  ownWrites.set(bookmark, modifiedMs);
}
export function ownWriteTime(bookmark) {
  return ownWrites.get(bookmark);
}
export function forgetOwnWrite(bookmark) {
  ownWrites.delete(bookmark);
}
export class ExternalSaveCancelled extends Error {
   copySaved;
  constructor(copySaved = false) {
    super(
      copySaved
        ? 'A separate copy was saved. The original is unchanged.'
        : 'Save cancelled. The original is unchanged.',
    );
    this.copySaved = copySaved;
  }
}
export async function validateExternalReplacement(
  name,
  contents,
) {
  const { parseScreenplayImport } = await import('../utils/importScreenplay.js');
  if (!contents.length)
    throw new Error(
      'Refusing to overwrite an original screenplay with empty output. Use Save As for an intentionally empty document.',
    );
  const data =
    typeof contents === 'string'
      ? contents
      : (contents.slice().buffer );
  await parseScreenplayImport(name, data, { hydrateStores: false });
}
/** Validation and consent happen before the adapter can back up or replace anything. */
export async function guardedExternalSave(options


) {
  await (options.validate ?? validateExternalReplacement)(
    options.name,
    options.contents,
  );
  const choice = await (options.review ?? reviewExternalSave)(
    options.name,
    options.warnings,
  );
  if (choice === 'cancel') throw new ExternalSaveCancelled();
  if (choice === 'copy')
    throw new ExternalSaveCancelled(await options.saveCopy());
  await options.write();
}

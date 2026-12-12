/**
 * Commands a bar sends to the menu bar (from PR #217).
 *
 * File actions and dialogs belong to MenuBar: it knows about unsaved changes,
 * file origins, the library, the export options and whether this window is a
 * collaboration guest. A toolbar button only sends a named request, and MenuBar
 * runs the same handler, with the same checks, as its menu item. A project
 * screen's File menu leaves its command in the editor store and opens the
 * editor, whose menu bar runs it.
 */

export const APP_COMMAND_EVENT = 'opendraft:app-command';
export const REPLACE_DOCUMENT_EVENT = 'opendraft:replace-document';


export function requestAppCommand(command) {
  window.dispatchEvent(new CustomEvent(APP_COMMAND_EVENT, { detail: command }));
}

/** The menu bar applies its ordinary Save / Discard / Cancel workflow. */
export function requestDocumentReplacement(replace) {
  window.dispatchEvent(new CustomEvent(REPLACE_DOCUMENT_EVENT, { detail: replace }));
}

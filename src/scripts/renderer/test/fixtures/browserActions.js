import { closeHistory } from '@tiptap/pm/history';


/** Isolate an undo assertion from the preceding synthetic key burst. */
export function closeUndoGroup(editor) {
  editor.view.dispatch(closeHistory(editor.state.tr));
}

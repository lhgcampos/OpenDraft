import { macroLabel, macroTransaction, } from '../utils/macros.js';
import { matchesShortcut } from '../utils/shortcuts.js';
import { showToast } from './Toast.jsx';

export function insertMacro(editor, macro) {
  const tr = macroTransaction(editor.state, macro);
  if (!tr) {
    showToast(
      macro.text
        ? `“${macroLabel(macro)}” can’t be inserted here — put the cursor in a script line.`
        : `“${macroLabel(macro)}” has no text yet. Add some in Settings → Macros.`,
      'info',
    );
    return false;
  }
  editor.view.dispatch(tr);
  editor.commands.focus();
  return true;
}

/** The first macro whose shortcut `e` is, or undefined. */
export function macroForEvent(e, macros) {
  return macros.find((m) => m.shortcut && matchesShortcut(e, m.shortcut));
}

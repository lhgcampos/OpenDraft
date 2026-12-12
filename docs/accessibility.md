# Keyboard and accessibility foundations

OpenDraft's Electron interface supports keyboard operation. This document
describes the desktop behavior and the automated checks.

## Using the interface

- Custom modal overlays have an accessible name, contain Tab/Shift+Tab focus,
  and make the background inert and hidden from the accessibility tree. Existing
  autofocus choices are preserved; otherwise focus starts on the dialog title.
  Escape uses the existing dismissal handler, including busy and mandatory-choice
  guards. Closing returns focus when the command has not deliberately moved it
  elsewhere. Nested dialogs restore their parent's scope. Native dialogs keep
  system modality and participate in the same popup/notification layering.
- Grammar tabs use Left/Right, Home and End; directions mirror in RTL. Plugin
  tabs use Up/Down, Home and End. Enter/Space selects a plugin tab; the close
  button collapses it. Tabs reference labelled panels, including inactive shells
  for lazily rendered plugin content. Removal of a focused plugin returns focus
  to a surviving tab without opening its panel, or the editor if none remain.
- Focusable sidebar splitters support Left/Right in 10-pixel steps, Home for
  minimum width, and End for maximum width. Their ARIA values match pointer
  limits and directions mirror with the interface.
- Formatting controls have a translated group name and retain normal Tab order.
  Text fields and comboboxes need their editing keys, so the mixed control strip
  is deliberately a `group`, rather than claiming the APG composite `toolbar`
  role with an incompatible arrow-key model. Formatting toggles expose their
  pressed state. The screenplay has a translated multiline textbox name.
- Select and font popups expose the active option without moving DOM focus out
  of their combobox. Escape cancels the popup first. Font search retains native
  text editing keys and IME composition. Color pickers have names, keyboard
  entry, validation, and Escape/return focus. Icon controls retain their translated
  titles and native button semantics. Zoom values are keyboard-editable buttons;
  Enter/Escape returns focus after committing/cancelling an edit. The floating
  zoom palette has named controls and Escape/return focus.
- Explicit operation feedback uses polite status messages; failures use alerts.
  Routine toast messages dismiss after four seconds, with the timer paused
  while hovered or focused. Errors stay until dismissed, except that the same
  error is shown once rather than stacked, and errors are cleared when the
  signed-in account changes, since they no longer apply. Clicking a toast or
  its keyboard-accessible dismiss button closes it; arrival does not move focus.
  Persistent live-region hosts move into modal scopes without remounting, including native top-layer dialogs. Dictionary
  installation announces start/completion and exposes failures as alerts. The
  editor's per-keystroke word counts and autosave cycles are not live regions.
- Focus rings remain visible, forced colors retain control boundaries and
  selected states, and reduced motion suppresses interface animation. Writing
  areas retain their caret without a permanent focus outline. Contrast
  corrections cover the audited editor, dialog buttons, selected options and grammar severity badges.

The workspace Layout dialog exposes a labelled panel for every tab, including
inactive panel shells. Left/Right and Home/End select tabs. Its radio groups have
one Tab stop, wrapping arrows, Home/End, disabled-choice skipping and mirrored
horizontal arrows in RTL. Group, Place on and Side of the bar use manual activation: arrows
only move focus, and Space/Enter or a click applies the move. Other choice
groups keep automatic selection. In the Opens in controls and the group-card
destination picker, arrows and typing browse the list. Enter, Space or a click
applies the destination. Escape and Tab dismiss the list without moving anything.
Activating an already checked radio leaves its value
and panel order unchanged. Moving, removing or regrouping a control retains focus
on that control or its surviving entry. Cancelling a layout name returns to Save
as; Escape during a keyboard drag cancels the drag before closing the dialog.
Opening from a bar's context menu preserves a surviving return-focus target.
One dialog focus owner observes removed, hidden or disabled controls, including
local name-form edits. It does not revive a deliberately blurred control; when
no matching control survives, the selected dialog tab is the fallback. Tab
panels contain controls and do not add a separate Tab stop.

[Group focus without activation](screenshots/accessibility/workspace-manual-group.png)
and [bar placement focus without activation](screenshots/accessibility/workspace-manual-place.png)
show how the selected choice stays in place as focus moves.

## Automated verification

Run from the repository root on macOS or Windows.

```sh
npm ci
npm run build:renderer
npm run test:desktop
```

The Electron suite opens native windows with temporary local profiles. It
covers keyboard entry and navigation in the menu bar, formatting a selection
and undoing it, focus within Page Setup and its size picker, focus restoration
after Escape, tab focus when the workspace dialog becomes narrow, and changing
a local autosave preference by keyboard. It uses
axe-core to audit the editor in light and dark themes and the workspace dialog
against WCAG 2 A/AA, 2.1 AA and 2.2 AA rules.

The same suite uses synthetic screenplays to check native file opening, typing
and undo in a 150-page document with Navigator and spellcheck enabled and
disabled, local saving and recovery, and Navigator pop-out. The Electron
Desktop workflow runs these checks on macOS and Windows.

Speech output and braille behavior require validation with assistive technology.

## WAI-ARIA sources

The implementation was checked against the official repositories rather than
adding ARIA roles without their required behavior:

- [w3c/aria](https://github.com/w3c/aria): normative roles, states and properties.
- [w3c/aria-practices](https://github.com/w3c/aria-practices):
  [modal dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/),
  [tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/),
  [combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/),
  [listbox](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/) and
  [toolbar](https://www.w3.org/WAI/ARIA/apg/patterns/toolbar/) guidance.
- [w3c-cg/aria-at](https://github.com/w3c-cg/aria-at): assistive-technology
  interoperability tests. Its initial scope is manual testing of desktop screen
  readers, so those results are kept separate from the Electron suite.
- [axe-core](https://github.com/dequelabs/axe-core): automated rules, with the
  limits above. No screen-reader test result is inferred from an axe result.

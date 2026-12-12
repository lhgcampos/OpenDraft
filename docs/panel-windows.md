# Panel windows — moving any panel into its own window (issue #281, Part 2)

Every panel can be moved out of the editor window into a window of its own, and
put on another display: each Navigator tab (Scenes, Pages, Locations, Structure,
Bookmarks), Notes, Character Profiles, Tags, Location Profiles, Scene Details,
the Dialogue Tuner, Suggestions, Table Read and the add-on panel strip.

This replaces the first version (#285), which moved only the Scenes list, as a
read-only copy fed by snapshots through a native broker, from a View › Panels
menu command.

## Writer flow

- The pop-out button sits in each panel's own header, beside its close button.
  There is no menu command. In a tab group where a Navigator tab has no header
  of its own, the button sits at the end of the group's tab strip.
- The panel in the window is the same live panel: editing, search, dropdowns,
  dialogs and click-through to the script all work there, and it follows the
  script as it changes.
- In the window, the same button reads **Return … to the main window** and puts
  the panel back in its dock. Closing the window does the same. Closing the
  panel itself (its ×, or its toolbar/menu toggle) closes the window.
- **Several panels can share a window.** Once a panel window is open, the
  pop-out button opens a short menu instead of acting at once: **Move … to a
  new window**, or **Add to the … window** for each open window. In a window,
  the menu also has **Return … to the main window**, and "new window" when the
  panel shares it. A shared window shows its panels as tabs, as a dock's tab
  group does: Navigator tabs together are one Navigator; other panels get a tab
  strip, and every one stays mounted (a Table Read keeps playing behind another
  tab). A window whose last panel moves away closes; closing a shared window
  puts all its panels back.
- App shortcuts typed in a panel window (Save, Find, …) work as in the editor.
  A field's own editing keys (copy, paste, undo, select all) stay with the field.
- The first time, a panel's window opens right where the panel was in its
  dock, at the same size, so it lifts off the script in place. After that it
  reopens where it was left (size and place, per panel); one whose display has
  gone opens beside the editor window instead.
- Panel windows belong to the editor that opened them. Closing or reloading that
  editor also closes its panel windows. When the editor layout no longer has a
  dock, panels return to the editor window.

## Electron implementation

The editor opens a named `about:blank` window. The Electron shell accepts the
panel window name and records the editor as the parent. Panel windows use
context isolation and have no preload or Node access.

The editor renders the live panel into the child document through a React
portal, so it uses the editor's existing stores and TipTap instance.
`panelPopoutStore.js` groups panels and remembers their placement.
`panelPopoutDom.js` copies styles and theme preferences and forwards app
shortcuts to the editor. Popups and modal dialogs use the anchor's own document
for placement and focus.

## Tests

`npm run test:desktop -- --grep "opens a full teleplay"` opens the Navigator in
a separate Electron window, checks the scene list there and verifies the panel
returns to its dock when that window closes. Run `npm run build:renderer` first.

The JavaScript suite covers window grouping, shortcut forwarding and placement
in `panelPopoutStore.test.js` and `panelPopoutDom.test.js`.

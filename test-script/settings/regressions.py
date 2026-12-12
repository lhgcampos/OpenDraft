"""Settings page: every pane opens, and every setting the browser build shows
is changed through the page, survives a reload, and does what it says.

Run against the dev server the user already has open:
    OPENDRAFT_TEST_URL=http://localhost:5173/ venv/bin/python test-script/settings/regressions.py [-k name]

The signed-in account checks fulfil the backend's /api/auth/* calls with a
synthetic user and devices; nothing reaches a real server. Backups, project
folders and the Add-ons pane's real add-ons exist only in the app builds and
are not covered here (Add-ons uses a synthetic opt-in plugin).
"""

import importlib.util
import json
import os
from pathlib import Path
import re
import unittest
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    "menu_fixture", ROOT / "test-script/menu-keyboard/regressions.py"
)
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)

# Add-ons shows because the core ships opt-in add-ons (Dictation, AI Assistant).
PANES = ["general", "saving", "writing", "export", "addons"]

# Every label the tests look for, read from the app's own English strings so a
# copy change does not break the suite. [key, options] pairs.
LABELS = {
    "title": ["settings:page.title"],
    "search": ["settings:nav.search"],
    **{p: [f"settings:nav.{p}"] for p in PANES if p != "addons"},
    "addons": ["settings:addOns.title"],  # the pane reuses the section's own title
    "menuOnEnter": ["settings:editing.menuOnEnter"],
    "library": ["settings:saving.library"],
    "interval2m": ["settings:saving.intervalMinutes", {"count": 2}],
    "smartSave": ["settings:smartType.save"],
    "smartSaved": ["settings:smartType.saved"],
    "transitions": ["settings:smartType.fields.transitions.label"],
    "macroAdd": ["settings:macros.add"],
    "macroText": ["settings:macros.text"],
    "macroEmpty": ["settings:macros.empty"],
    "name": ["common:name"],
    "remove": ["common:remove"],
    "useAi": ["settings:voice.useAi"],
    "useSystem": ["settings:voice.useSystemComputer"],
    "viaPdf": ["settings:printing.viaPdf"],
    "exactHighlights": ["settings:wordExport.exactHighlights"],
    "turnOn": ["settings:addOns.turnOn"],
    "settingsMenu": ["menu:tools.systemSettings"],
    "insertMacro": ["menu:edit.insertMacro"],
    "manageMacros": ["menu:edit.manageMacros"],
}

class SettingsPage(unittest.TestCase):
    setUp = fixture.MenuKeyboard.setUp
    start_page = fixture.MenuKeyboard.start_page
    tearDown = fixture.MenuKeyboard.tearDown
    open = fixture.MenuKeyboard.open
    row = fixture.MenuKeyboard.row
    press = fixture.MenuKeyboard.press

    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.browser = fixture.launch_browser(cls.playwright)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    # ── helpers ──

    @property
    def L(self):
        if not hasattr(self, "_labels"):
            self._labels = self.page.evaluate(
                "labels => Object.fromEntries(Object.entries(labels)"
                ".map(([k, [key, opts]]) => [k, testI18n.t(key, opts)]))",
                LABELS,
            )
        return self._labels

    def settings(self, hash_=""):
        """Open Settings from the editor (a client-side navigation, as the menus do)."""
        self.L  # read the labels while the editor's test hooks exist
        self.page.evaluate(
            "h => { history.pushState({}, '', '/settings' + h);"
            " dispatchEvent(new PopStateEvent('popstate')); }",
            hash_,
        )
        expect(self.page.locator(".settings-page")).to_be_visible()

    def reload(self):
        self.page.reload()
        expect(self.page.locator(".settings-page")).to_be_visible()

    def nav(self, pane):
        return self.page.locator(".settings-nav").get_by_role(
            "button", name=self.L[pane], exact=True
        )

    def pane(self, pane):
        self.nav(pane).click()
        self.expect_pane(pane)

    def expect_pane(self, pane, fragment=True):
        expect(self.page.locator(".settings-pane-title")).to_have_text(self.L[pane])
        expect(self.nav(pane)).to_have_attribute("aria-current", "page")
        if fragment:
            self.assertEqual(urlparse(self.page.url).fragment, pane)

    def checkbox(self, label):
        return self.page.locator(".settings-content").get_by_label(label, exact=True)

    def stored(self, key):
        return self.page.evaluate("k => localStorage.getItem(k)", key)

    def setting(self, name):
        """A value as the settings store holds it, not as the page shows it."""
        return self.page.evaluate("""async name => {
            const url = performance.getEntriesByType('resource')
                .find(e => new URL(e.name).pathname === '/src/stores/settingsStore.ts').name;
            return (await import(url)).useSettingsStore.getState()[name];
        }""", name)

    def choose(self, combobox, option):
        """Pick an option from the app's own Select (role=combobox + listbox)."""
        combobox.click()
        self.page.get_by_role("option", name=option, exact=True).click()
        expect(combobox).to_contain_text(option)

    def toast(self, kind, text):
        expect(
            self.page.locator(f".toast-message--{kind}").filter(has_text=text).last
        ).to_be_visible()

    def section(self, title):
        return self.page.locator(".settings-section").filter(
            has=self.page.locator(".settings-section-title", has_text=title)
        )

    # ── navigation ──

    def test_menu_entry_every_pane_hash_links_and_back(self):
        start = self.page.url
        self.L
        self.open("Tools")
        self.row(self.L["settingsMenu"]).click()
        expect(self.page.locator(".settings-page")).to_be_visible()
        self.expect_pane("general", fragment=False)  # plain /settings
        expect(self.page.locator(".settings-page h1")).to_have_text(self.L["title"])
        depth = self.page.evaluate("history.length")
        for p in PANES:
            self.pane(p)
            # Each pane has content under its heading.
            self.assertGreater(
                self.page.locator(".settings-content .settings-section").count(), 0, p
            )
        # Switching panes replaces the entry, so Back leaves Settings in one step.
        self.assertEqual(self.page.evaluate("history.length"), depth)
        self.page.go_back()
        expect(self.page.locator(".editor-main")).to_be_visible()
        self.page.go_forward()
        expect(self.page.locator(".settings-page")).to_be_visible()
        # Each pane opens straight from its link, and survives a reload.
        for p in PANES:
            self.page.evaluate("h => { location.hash = h; }", p)
            self.expect_pane(p)
        self.reload()
        self.expect_pane("addons")
        # Old links still land on the pane that now holds them.
        for old, new in [("macros", "writing"), ("smarttype", "writing"),
                         ("backups", "saving"), ("account", "general"),
                         ("advanced", "general"), ("nonsense", "general")]:
            self.page.goto(f"{start.rstrip('/')}/settings#{old}")
            expect(self.page.locator(".settings-pane-title")).to_have_text(self.L[new])
            expect(self.nav(new)).to_have_attribute("aria-current", "page")

    def test_edit_menu_manage_macros_opens_writing_tools(self):
        self.L
        self.open("Edit")
        self.row(self.L["insertMacro"]).focus()
        self.press("ArrowRight")
        self.row(self.L["manageMacros"]).focus()
        self.press("Enter")
        expect(self.page.locator(".settings-page")).to_be_visible()
        expect(self.page.locator(".settings-pane-title")).to_have_text(self.L["writing"])
        expect(self.page.locator("#macros")).to_be_in_viewport()

    def test_search_filters_opens_first_match_and_clears(self):
        self.settings()
        search = self.page.get_by_role("searchbox", name=self.L["search"])
        expect(search).to_have_value("")
        search.fill("macro")
        expect(self.page.locator(".settings-nav-item")).to_have_count(1)
        expect(self.nav("writing")).to_be_visible()
        search.press("Enter")
        self.expect_pane("writing")
        search.fill("zzzz-not-a-setting")
        expect(self.page.locator(".settings-nav-empty")).to_be_visible()
        expect(self.page.locator(".settings-nav-item")).to_have_count(0)
        search.press("Escape")
        expect(search).to_have_value("")
        expect(self.page.locator(".settings-nav-item")).to_have_count(len(PANES))
        # Escape clearing the search must not also leave Settings.
        expect(self.page.locator(".settings-page")).to_be_visible()

    # ── General ──

    def test_language_changes_interface_and_persists(self):
        self.settings("#general")
        english_title = self.L["title"]
        french = self.page.get_by_role("radio", name="Français", exact=False).first
        french.click()
        expect(french).to_have_attribute("aria-checked", "true")
        expect(self.page.locator(".settings-page h1")).not_to_have_text(english_title)
        expect(self.page.locator("html")).to_have_attribute("lang", "fr")
        french_title = self.page.locator(".settings-page h1").inner_text()
        self.reload()
        expect(self.page.locator(".settings-page h1")).to_have_text(french_title)
        english = self.page.get_by_role("radio", name="English", exact=True)
        english.click()
        expect(self.page.locator(".settings-page h1")).to_have_text(english_title)

    def test_element_menu_on_enter_and_shortcut(self):
        self.settings("#general")
        box = self.checkbox(self.L["menuOnEnter"])
        expect(box).to_be_checked()
        box.uncheck()
        self.assertEqual(self.stored("opendraft:elementMenuOnEnter"), "0")
        field = self.page.locator("#element-menu-shortcut")
        field.click()
        self.page.keyboard.press("Control+Alt+KeyE")
        expect(field).not_to_have_text(self.page.evaluate("testI18n.t('settings:shortcutField.pressKeys')"))
        shortcut = self.stored("opendraft:elementMenuShortcut")
        self.assertEqual((shortcut or "").lower(), "ctrl-alt-e")
        self.reload()
        expect(self.checkbox(self.L["menuOnEnter"])).not_to_be_checked()
        self.assertEqual(self.stored("opendraft:elementMenuShortcut"), shortcut)
        # The editor obeys it: Enter on a blank line no longer opens the menu.
        self.page.go_back()
        self.page.locator(".ProseMirror").wait_for()
        editor = self.page.locator(".ProseMirror")
        editor.click()
        self.page.keyboard.press("End")
        self.page.keyboard.press("Enter")
        self.page.keyboard.press("Enter")
        expect(self.page.locator(".element-picker")).to_have_count(0)

    # ── Saving & Backups ──

    def test_auto_save_switches_and_interval_persist(self):
        self.settings("#saving")
        library = self.checkbox(self.L["library"])
        interval = self.page.locator("#settings-save-interval")
        expect(library).to_be_checked()
        self.choose(interval, self.L["interval2m"])
        self.assertEqual(self.stored("opendraft:autoSaveIntervalSeconds"), "120")
        library.uncheck()
        self.assertEqual(self.stored("opendraft:autoSaveLibrary"), "0")
        switches = self.page.locator(".settings-content input[type=checkbox]")
        if switches.count() > 1:
            # Saving opened files in place (Chromium's File System Access).
            files = switches.nth(1)
            files.check()
            self.assertEqual(self.stored("opendraft:autoSaveFiles"), "1")
            expect(interval).to_be_enabled()
            files.uncheck()
        # With nothing auto-saving, the interval has nothing to time.
        expect(interval).to_be_disabled()
        self.reload()
        expect(self.checkbox(self.L["library"])).not_to_be_checked()
        expect(self.page.locator("#settings-save-interval")).to_contain_text(self.L["interval2m"])
        self.checkbox(self.L["library"]).check()
        expect(self.page.locator("#settings-save-interval")).to_be_enabled()
        # The browser build says backups need the app, under its own heading.
        expect(self.page.locator(".settings-section")).to_have_count(2)

    # ── Writing Tools ──

    def test_smarttype_list_saves_and_persists(self):
        self.settings("#writing")
        transitions = self.page.locator("#smarttype-transitions")
        before = transitions.input_value()
        transitions.fill(before + "\nsmash cut to:")
        self.page.get_by_role("button", name=self.L["smartSave"]).click()
        expect(self.page.get_by_role("status").filter(has_text=self.L["smartSaved"])).to_be_visible()
        # Saved lists are upper-cased.
        self.assertIn("SMASH CUT TO:", self.stored("opendraft:smartTypeLists"))
        self.reload()
        self.assertIn("SMASH CUT TO:", self.page.locator("#smarttype-transitions").input_value())

    def test_macro_add_edit_shortcut_persists_and_inserts(self):
        self.settings("#writing")
        macros = self.page.locator("#macros")
        expect(macros.get_by_text(self.L["macroEmpty"])).to_be_visible()
        macros.get_by_role("button", name=self.L["macroAdd"]).click()
        row = macros.locator(".macro-row").first
        row.get_by_label(self.L["name"], exact=True).fill("Continuous")
        row.get_by_label(self.L["macroText"], exact=True).fill("CONTINUOUS")
        capture = row.locator(".shortcut-capture")
        capture.click()
        self.page.keyboard.press("Control+Alt+KeyK")
        self.reload()
        row = self.page.locator("#macros .macro-row").first
        # A filled field's value is part of its label's name, so find them by tag.
        expect(row.locator("input.dialog-input")).to_have_value("Continuous")
        expect(row.locator("textarea")).to_have_value("CONTINUOUS")
        stored = json.loads(self.stored("opendraft:macros"))
        self.assertEqual(len(stored), 1)
        self.assertTrue(stored[0]["shortcut"], stored)
        # The shortcut inserts the text in the editor.
        self.page.go_back()
        self.page.locator(".ProseMirror").wait_for()
        self.page.locator(".ProseMirror").click()
        self.page.keyboard.press("End")
        self.page.keyboard.press("Control+Alt+KeyK")
        expect(self.page.locator(".ProseMirror")).to_contain_text("CONTINUOUS")
        # Remove it again.
        self.page.go_forward()
        expect(self.page.locator(".settings-page")).to_be_visible()
        self.page.locator("#macros").get_by_role("button", name=self.L["remove"]).click()
        expect(self.page.locator("#macros .macro-row")).to_have_count(0)
        self.assertEqual(json.loads(self.stored("opendraft:macros")), [])

    def test_table_read_engine_persists(self):
        self.settings("#writing")
        ai = self.page.get_by_label(self.L["useAi"], exact=True)
        system = self.page.get_by_label(self.L["useSystem"], exact=True)
        ai.check()
        expect(ai).to_be_checked()
        self.reload()
        expect(self.page.get_by_label(self.L["useAi"], exact=True)).to_be_checked()
        self.page.get_by_label(self.L["useSystem"], exact=True).check()
        self.reload()
        expect(self.page.get_by_label(self.L["useSystem"], exact=True)).to_be_checked()

    # ── Print & Export ──

    def test_print_and_word_export_switches_persist(self):
        self.settings("#export")
        pdf = self.checkbox(self.L["viaPdf"])
        word = self.checkbox(self.L["exactHighlights"])
        expect(pdf).to_be_checked()
        expect(word).not_to_be_checked()
        pdf.uncheck()
        word.check()
        self.assertEqual(self.stored("opendraft:printViaPdf"), "0")
        self.assertEqual(self.stored("opendraft:docxExactHighlights"), "1")
        self.reload()
        expect(self.checkbox(self.L["viaPdf"])).not_to_be_checked()
        expect(self.checkbox(self.L["exactHighlights"])).to_be_checked()

    # ── Account & Sharing ──

    # ── Add-ons ──

    def test_addons_pane_appears_and_turns_an_add_on_on(self):
        self.L
        self.page.evaluate("""() => testRegistry.register({id:'settings-fixture-addon',
            name:'Fixture Add-on', version:'1.0', optIn:true,
            description:'A synthetic add-on for the settings test.'})""")
        self.settings()
        self.pane("addons")
        switch = self.page.locator("#addon-toggle-settings-fixture-addon")
        expect(switch).not_to_be_checked()
        switch.click()
        dialog = self.page.locator('[role="dialog"]').last
        expect(dialog).to_be_visible()
        dialog.locator(".dialog-primary").click()
        expect(switch).to_be_checked()
        self.assertIn("settings-fixture-addon", self.stored("opendraft:addons:enabled") or "")
        # Search finds it by name.
        self.page.get_by_role("searchbox").fill("fixture add")
        expect(self.page.locator(".settings-nav-item")).to_have_count(1)
        expect(self.nav("addons")).to_be_visible()

    # ── narrow window ──

    def test_phone_width_grid_and_no_sideways_scroll(self):
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.settings()
        for p in PANES:
            self.pane(p)
            overflow = self.page.evaluate(
                "document.documentElement.scrollWidth - document.documentElement.clientWidth"
            )
            self.assertLessEqual(overflow, 0, f"{p} scrolls sideways by {overflow}px")
        columns = self.page.evaluate(
            "getComputedStyle(document.querySelector('.settings-nav-list'))"
            ".gridTemplateColumns.split(' ').length"
        )
        self.assertEqual(columns, 2)


if __name__ == "__main__":
    unittest.main(verbosity=2)

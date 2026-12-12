const axe = require('axe-core');
const { test, expect } = require('./desktop-fixture.cjs');

const control = process.platform === 'darwin' ? 'Meta' : 'Control';

async function startWriting(desktop) {
  const result = await desktop.launch();
  await result.page.getByRole('button', { name: /Blank Document/ }).click();
  const editor = result.page.getByRole('textbox', { name: 'Screenplay editor', exact: true });
  await expect(editor).toBeVisible();
  return { ...result, editor };
}

async function runAxe(page) {
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => {
    const report = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    });
    return report.violations.map(rule => ({
      id: rule.id,
      targets: rule.nodes.map(node => ({ locator: node.target, details: node.failureSummary })),
    }));
  });
  expect(violations).toEqual([]);
}

test('moves through the desktop menus and formats a selection by keyboard', async ({ desktop }) => {
  const { page, editor } = await startWriting(desktop);
  await editor.click();
  await page.keyboard.insertText('The room goes quiet.');
  await editor.press(`${control}+a`);
  const bar = page.getByRole('menubar');
  const file = bar.getByRole('menuitem', { name: 'File', exact: true });
  const help = bar.getByRole('menuitem', { name: 'Help', exact: true });
  const format = bar.getByRole('menuitem', { name: 'Format', exact: true });

  await page.keyboard.press('F10');
  await expect(file).toBeFocused();
  await expect(bar.locator('> [tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('ArrowLeft');
  await expect(help).toBeFocused();
  await page.keyboard.press('Home');
  await expect(file).toBeFocused();
  await page.keyboard.press('End');
  await expect(help).toBeFocused();

  await format.focus();
  await page.keyboard.press('Enter');
  const style = page.getByRole('menuitem', { name: 'Style', exact: true });
  await page.keyboard.press('s');
  await expect(style).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const bold = page.getByRole('menuitem', { name: 'Bold', exact: true });
  await expect(bold).toBeFocused();
  await expect(bold).toHaveAttribute('aria-keyshortcuts', process.platform === 'darwin' ? 'Meta+B' : 'Control+B');
  await page.keyboard.press('Enter');
  await expect(editor.locator('strong')).toHaveText('The room goes quiet.');
  await expect(editor).toBeFocused();
  await editor.press(`${control}+z`);
  await expect(editor.locator('strong')).toHaveCount(0);
  await expect(editor).toHaveText('The room goes quiet.');
});

test('traps focus in Page Setup and restores it after Escape', async ({ desktop }) => {
  const { page, editor } = await startWriting(desktop);
  await editor.focus();
  await page.keyboard.press('F10');
  const file = page.getByRole('menubar').getByRole('menuitem', { name: 'File', exact: true });
  await file.press('Enter');
  const pageSetup = page.getByRole('menuitem', { name: 'Page Setup…', exact: true });
  await pageSetup.press('Enter');
  const dialog = page.locator('[aria-modal="true"]').filter({ visible: true }).last();
  await expect(dialog).toBeVisible();
  const apply = dialog.getByRole('button', { name: 'Apply', exact: true });
  await apply.focus();
  for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key);
    expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  }

  const size = dialog.getByRole('combobox', { name: 'Size', exact: true });
  await size.press('Space');
  const popup = dialog.getByRole('listbox');
  await expect(popup).toBeVisible();
  const before = await size.getAttribute('aria-activedescendant');
  await page.keyboard.press('ArrowDown');
  await expect(size).not.toHaveAttribute('aria-activedescendant', before);
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(size).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(file).toBeFocused();
  await expect(page.locator('[inert]')).toHaveCount(0);
});

test('keeps toolbar and workspace controls accessible in the desktop renderer', async ({ desktop }) => {
  const { app, page, editor } = await startWriting(desktop);
  const toolbar = page.getByRole('group', { name: 'Formatting controls' });
  await expect(toolbar).toBeVisible();

  for (const theme of ['light', 'dark']) {
    await page.evaluate(async value => {
      document.documentElement.dataset.theme = value;
      document.documentElement.getBoundingClientRect();
      await Promise.allSettled(document.getAnimations()
        .filter(animation => Number.isFinite(animation.effect.getComputedTiming().endTime))
        .map(animation => animation.finished));
    }, theme);
    await runAxe(page);
  }

  await editor.focus();
  await toolbar.click({ button: 'right', position: { x: 4, y: 4 } });
  await page.getByRole('menuitem', { name: 'Customise toolbar…', exact: true }).press('Enter');
  const dialog = page.locator('.layout-dialog');
  await expect(dialog).toBeVisible();
  const bars = dialog.locator('#layout-tab-toolbar');
  const panels = dialog.locator('#layout-tab-panels');
  for (const tab of [bars, panels]) {
    const id = await tab.getAttribute('aria-controls');
    expect(id).toBeTruthy();
    await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  }
  await bars.press('Home');
  await expect(panels).toBeFocused();
  await expect(panels).toHaveAttribute('aria-selected', 'true');
  await runAxe(page);

  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    win.webContents.setZoomFactor(1);
    win.setSize(960, 650);
  });
  await expect(dialog.getByRole('tab')).toHaveCount(1);
  await expect(bars).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(editor).toBeFocused();
});

test('changes a local autosave preference by keyboard and keeps it after reload', async ({ desktop }) => {
  const { page } = await startWriting(desktop);
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Tools', exact: true }).click();
  await page.getByRole('menuitem', { name: 'System Settings…', exact: true }).press('Enter');
  const saving = page.getByRole('button', { name: 'Saving & Backups', exact: true });
  await saving.press('Enter');
  await expect(saving).toHaveAttribute('aria-current', 'page');

  const autosave = page.getByRole('checkbox', { name: 'Auto-save scripts in my OpenDraft library', exact: true });
  const enabled = await autosave.isChecked();
  await autosave.press('Space');
  await expect(autosave).toBeChecked({ checked: !enabled });
  await page.reload();
  await expect(saving).toHaveAttribute('aria-current', 'page');
  await expect(autosave).toBeChecked({ checked: !enabled });
});

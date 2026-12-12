const { test, expect } = require('./desktop-fixture.cjs');

test('opens the bundled manual and changes language locally', async ({ desktop }) => {
  const { page } = await desktop.launch();
  await page.getByRole('button', { name: /Blank Document/ }).click();

  const externalRequests = [];
  page.on('request', request => {
    if (/^https?:/.test(request.url())) externalRequests.push(request.url());
  });

  await page.getByText('Help', { exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'User Manual…' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to OpenDraft' })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByText('Tools', { exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'System Settings' }).click();
  await expect(page.getByRole('heading', { name: 'System Settings' })).toBeVisible();
  await page.getByRole('radio', { name: /Português \(Brasil\)/ }).click();
  await expect(page.getByRole('heading', { name: 'Configurações do sistema' })).toBeVisible();
  expect(externalRequests).toEqual([]);

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt');
  await expect(page.getByRole('heading', { name: 'Configurações do sistema' })).toBeVisible();
});

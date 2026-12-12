const fs = require('node:fs/promises');
const path = require('node:path');
const { jsPDF } = require('jspdf');
const { test, expect } = require('./desktop-fixture.cjs');

function attachment() {
  const pdf = new jsPDF();
  pdf.setFillColor(220, 30, 30);
  pdf.rect(20, 20, 35, 35, 'F');
  pdf.addPage();
  pdf.setFillColor(30, 30, 220);
  pdf.rect(20, 20, 35, 35, 'F');
  return Buffer.from(pdf.output('arraybuffer'));
}

test('renders a multi-page local PDF attachment and downloads the original bytes', async ({ desktop }) => {
  const { app, page } = await desktop.launch();
  const name = 'storyboard.pdf';
  const bytes = attachment();
  await page.getByRole('button', { name: /Blank Document/ }).click();

  const editor = page.locator('.screenplay-content[contenteditable="true"]');
  await editor.focus();
  await page.keyboard.insertText('The storyboard is on the wall.');
  await editor.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+s`);
  await page.getByPlaceholder('Project name').fill('Storyboards');
  await page.getByPlaceholder('First Draft').fill('A new scene');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByPlaceholder('First Draft')).toBeHidden();
  await page.getByText('Tools', { exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Asset Manager', exact: true }).click();
  const assets = page.locator('.asset-manager-content');
  await assets.locator('input[type="file"]').setInputFiles({ name, mimeType: 'application/pdf', buffer: bytes });
  await assets.getByText(name, { exact: true }).click();

  const preview = page.getByRole('dialog', { name });
  const canvas = preview.getByRole('img', { name });
  const color = () => canvas.evaluate(element => {
    const ctx = element.getContext('2d');
    const point = ctx.getImageData(Math.floor(element.width * 0.15), Math.floor(element.height * 0.11), 1, 1);
    const [red, green, blue, alpha] = point.data;
    if (alpha === 255 && red > 200 && green < 50 && blue < 50) return 'red';
    if (alpha === 255 && red < 50 && green < 50 && blue > 200) return 'blue';
    return 'other';
  });
  await expect(canvas).toBeVisible();
  await expect.poll(color).toBe('red');
  await preview.getByRole('button', { name: 'Next', exact: true }).click();
  await expect.poll(color).toBe('blue');
  await preview.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect.poll(color).toBe('red');

  const filePath = path.join(desktop.directory, 'download.pdf');
  await app.evaluate(({ dialog }, destination) => {
    const original = dialog.showSaveDialog;
    dialog.showSaveDialog = async () => {
      dialog.showSaveDialog = original;
      return { canceled: false, filePath: destination };
    };
  }, filePath);
  await preview.getByRole('button', { name: 'Download File', exact: true }).click();
  await expect.poll(async () => fs.readFile(filePath).catch(() => null)).toEqual(bytes);
});

const { test, expect } = require('./desktop-fixture.cjs');

// A silent, one-second PCM recording exercises media decoding and seeking
// without playing sound on the development machine.
function silentWav() {
  const sampleRate = 8000;
  const byteCount = sampleRate * 2;
  const wave = Buffer.alloc(44 + byteCount);
  wave.write('RIFF', 0);
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(sampleRate, 24);
  wave.writeUInt32LE(byteCount, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(byteCount, 40);
  return wave;
}

test('plays a library audio attachment and enumerates local system voices', async ({ desktop }) => {
  const { page } = await desktop.launch();
  await page.getByRole('button', { name: /Blank Document/ }).click();

  const editor = page.locator('.screenplay-content[contenteditable="true"]');
  await editor.focus();
  await page.keyboard.insertText('The radio turns on.');
  await editor.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+s`);
  await page.getByPlaceholder('Project name').fill('Audio Fixtures');
  await page.getByPlaceholder('First Draft').fill('Radio');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByPlaceholder('First Draft')).toBeHidden();

  await page.getByText('Tools', { exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Asset Manager', exact: true }).click();
  const assets = page.locator('.asset-manager-content');
  const name = 'radio.wav';
  await assets.locator('input[type="file"]').setInputFiles({
    name, mimeType: 'audio/wav', buffer: silentWav(),
  });
  await assets.getByText(name, { exact: true }).click();
  const audio = page.getByRole('dialog', { name }).locator('audio');
  await expect(audio).toBeVisible();
  await expect.poll(() => audio.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
  expect(await audio.evaluate(element => element.duration)).toBe(1);
  await audio.evaluate(async element => {
    element.currentTime = 0.25;
    await element.play();
  });
  await expect.poll(() => audio.evaluate(element => element.currentTime)).toBeGreaterThan(0.25);

  const voices = await page.evaluate(() => window.openDraft.listSystemVoices());
  expect(Array.isArray(voices)).toBe(true);
  if (process.platform === 'darwin') {
    expect(voices.length).toBeGreaterThan(0);
    expect(voices[0]).toEqual(expect.objectContaining({
      id: expect.any(String), name: expect.any(String), lang: expect.any(String),
    }));
  }
});

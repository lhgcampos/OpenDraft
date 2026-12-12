const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const run = promisify(execFile);
const MAX_FONT_BYTES = 20 * 1024 * 1024;
let fontList;

async function findInstalledFonts() {
  const home = os.homedir();
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  const directories = process.platform === 'darwin'
    ? ['/System/Library/Fonts', '/Library/Fonts', path.join(home, 'Library', 'Fonts')]
    : process.platform === 'win32'
      ? [path.join(systemRoot, 'Fonts'), path.join(home, 'AppData', 'Local', 'Microsoft', 'Windows', 'Fonts')]
      : ['/usr/share/fonts', '/usr/local/share/fonts', path.join(home, '.fonts'),
        path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'fonts')];
  const lists = await Promise.all(directories.map(dir =>
    fs.readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])));
  const candidates = lists.flat().filter(entry => entry.isFile() && /\.(ttf|otf)$/i.test(entry.name));
  const fonts = [];
  for (const entry of candidates) {
    const file = path.join(entry.parentPath, entry.name);
    const size = (await fs.stat(file).catch(() => null))?.size;
    if (!size || size > MAX_FONT_BYTES) continue;
    const name = entry.name.toLowerCase();
    fonts.push({
      file,
      size,
      bold: /bold|demi|semibold|heavy|black/.test(name),
      italic: /italic|oblique/.test(name),
      mono: /mono|courier/.test(name),
    });
  }
  return fonts;
}

async function systemFontForText({ text, bold = false, italic = false }) {
  if (typeof text !== 'string' || text.length > 4096) throw new Error('Invalid font lookup text');
  const codePoints = [...new Set(Array.from(text).filter(c => !/[\s\p{Cc}]/u.test(c)))]
    .map(c => c.codePointAt(0));
  if (!codePoints.length) return null;
  const { create } = require('fontkit');
  const fonts = await (fontList ??= findInstalledFonts());
  const rank = font => font.bold === bold && font.italic === italic ? 0 : (!font.bold && !font.italic ? 1 : 2);
  for (const font of [...fonts].sort((a, b) =>
    rank(a) - rank(b) || Number(a.mono) - Number(b.mono) || a.size - b.size || a.file.localeCompare(b.file))) {
    try {
      const data = await fs.readFile(font.file);
      if (data.readUInt32BE(0) !== 0x00010000 && data.toString('ascii', 0, 4) !== 'true') continue;
      const face = create(data);
      if (codePoints.every(codePoint => face.hasGlyphForCodePoint(codePoint))) return new Uint8Array(data);
    } catch {
      // An unavailable or unsupported installed face is skipped.
    }
  }
  return null;
}

async function listVoices() {
  if (process.platform === 'darwin') {
    const { stdout } = await run('/usr/bin/say', ['-v', '?'], { timeout: 5000 });
    return stdout.split('\n').flatMap(line => {
      const item = line.match(/^(.+?)\s+([A-Za-z]{2,3}_[A-Z]{2}(?:_[A-Za-z]+)?)\s+#\s/);
      return item ? [{ id: item[1].trim(), name: item[1].trim(), lang: item[2].replaceAll('_', '-') }] : [];
    });
  }
  if (process.platform === 'linux') {
    try {
      await run('spd-say', ['--list-output-modules'], { timeout: 3000 });
      return [{ id: 'default', name: 'Speech Dispatcher', lang: '' }];
    } catch {
      return [];
    }
  }
  return [];
}

function registerSpeech(handle) {
  const states = new WeakMap();
  let voices;
  function stateFor(win) {
    if (!states.has(win)) {
      const state = { child: null, events: [] };
      states.set(win, state);
      win.once('closed', () => state.child?.kill());
    }
    return states.get(win);
  }

  handle('tts_native_voices', () => (voices ??= listVoices()));
  handle('tts_native_poll', win => stateFor(win).events.splice(0));
  handle('tts_native_stop', win => {
    const state = stateFor(win);
    state.child?.kill();
    state.child = null;
  });
  handle('tts_native_speak', async (win, { id, text, voice, rate }) => {
    if (!Number.isSafeInteger(id) || typeof text !== 'string' || text.length > 50_000) {
      throw new Error('Invalid speech request');
    }
    const installed = await (voices ??= listVoices());
    if (!installed.length) throw new Error('No local speech engine is available');
    if (voice && !installed.some(item => item.id === voice)) throw new Error('Unknown local voice');
    if (win.isDestroyed()) return;
    const normalRate = typeof rate === 'number' && Number.isFinite(rate)
      ? Math.max(0.4, Math.min(3, rate)) : 1;
    // Deliver text through stdin so it cannot become a command-line option.
    const mac = process.platform === 'darwin';
    const command = mac ? '/usr/bin/say' : 'spd-say';
    const args = mac
      ? [...(voice ? ['-v', voice] : []), '-r', String(Math.round(175 * normalRate))]
      : ['--pipe-mode', '--wait', '--rate', String(Math.round(Math.min(100, (normalRate - 1) * 100)))];
    const state = stateFor(win);
    state.child?.kill();
    state.events.length = 0;
    const child = spawn(command, args, { stdio: ['pipe', 'ignore', 'ignore'] });
    state.child = child;
    child.stdin.on('error', () => { /* The process event reports failure. */ });
    child.stdin.end(text + '\n');
    const record = kind => { if (state.child === child) state.events.push({ id, kind }); };
    child.once('spawn', () => record('start'));
    child.once('error', () => record('error'));
    child.once('exit', code => record(code === 0 ? 'done' : 'error'));
  });
}

module.exports = { registerSpeech, systemFontForText };

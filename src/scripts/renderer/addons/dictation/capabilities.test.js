import { format as formatTestName } from 'node:util';
import { setBrowserGlobal, restoreBrowserGlobals } from '../../test/browserGlobals.js';
import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
import { afterEach, beforeEach, it, mock } from 'node:test';
import { expect } from 'expect';


const actual1 = await import("../../services/platform.js");
const replacement1 = await (() => ({ getOS: spies.fn(), isNativeApp: spies.fn(), hidesOtherMobilePlatforms: spies.fn() }))(async () => actual1);
const { default: default1, ...named1 } = { ...actual1, ...replacement1 };
mock.module("../../services/platform.js", { defaultExport: default1, namedExports: named1 });
const { getOS, hidesOtherMobilePlatforms, isNativeApp } = await import("../../services/platform.js");
const { availableEngines, enginePrivacy, localCaptureProblem } = await import("./capabilities.js");

beforeEach(() => {
  (isNativeApp).mockReturnValue(false);
  (getOS).mockReturnValue('macos');
  (hidesOtherMobilePlatforms).mockReturnValue(false);
  setBrowserGlobal('window', { SpeechRecognition: class {} });
  setBrowserGlobal('navigator', { mediaDevices: { getUserMedia: spies.fn() } });
  setBrowserGlobal('Worker', class {});
  setBrowserGlobal('MediaRecorder', class {});
  setBrowserGlobal('AudioContext', class {});
});
afterEach(() => {
  restoreBrowserGlobals();
  spies.clearAllMocks();
});
it('offers local first where capture is supported', () => {
  expect(availableEngines()).toEqual(['local', 'browser']);
});
it('omits Linux WebKit capture and explains the unsupported desktop build', () => {
  (isNativeApp).mockReturnValue(true);
  (getOS).mockReturnValue('linux');
  setBrowserGlobal('window', {});
  expect(availableEngines()).toEqual([]);
  expect(localCaptureProblem()).toMatch(/Linux desktop build/);
});

for (const row of ['macos', 'windows', 'linux']) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('does not offer browser recognition inside the %s app even when the constructor exists').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => ((os) => {
    (isNativeApp).mockReturnValue(true);
    (getOS).mockReturnValue(os);
    expect(availableEngines()).not.toContain('browser');
    expect(availableEngines()).toEqual(os === 'linux' ? [] : ['local']);
  })(...values));
};


// App Review rejects an iOS build whose text names Android (guideline 2.3.10).
it('describes device recognition without naming Android in the Apple apps', () => {
  (hidesOtherMobilePlatforms).mockReturnValue(true);
  expect(enginePrivacy('device')).toMatch(/Apple/);
  expect(enginePrivacy('device')).not.toMatch(/android/i);
});

it('still names the Android speech provider everywhere else', () => {
  expect(enginePrivacy('device')).toMatch(/Android/);
});

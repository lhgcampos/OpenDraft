import { format as formatTestName } from 'node:util';
import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
import { afterEach, it, mock } from 'node:test';
import { expect } from 'expect';


const actual1 = await import("../../../services/platform.js");
const replacement1 = await (() => ({ getOS: spies.fn(), isNativeApp: spies.fn() }))(async () => actual1);
const { default: default1, ...named1 } = { ...actual1, ...replacement1 };
mock.module("../../../services/platform.js", { defaultExport: default1, namedExports: named1 });
const { getOS, isNativeApp } = await import("../../../services/platform.js");
const { permissionErrorMessage } = await import("./permissionError.js");

afterEach(() => {
  spies.resetAllMocks();
});
for (const row of ['NotAllowedError', 'SecurityError', 'not-allowed', 'service-not-allowed']) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('explains how to resolve denied browser permission (%s)').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => ((code) => {
    (isNativeApp).mockReturnValue(false);
    const error = code.endsWith('Error') ? new DOMException('raw provider error', code) : code;
    expect(permissionErrorMessage(error)).toMatch(
      /Allow microphone access for this site in your browser settings/,
    );
  })(...values));
};
for (const row of ['macos', 'windows']) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('points to the %s microphone controls').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => ((os) => {
  (isNativeApp).mockReturnValue(true);
  (getOS).mockReturnValue(os);
  expect(permissionErrorMessage(new DOMException('denied', 'NotAllowedError'))).toMatch(
    os === 'macos'
      ? /System Settings.*Privacy & Security.*Microphone/
      : /Windows Settings.*Microphone/,
  );
})(...values));
};
it('leaves unrelated failures to their normal error path', () => {
  expect(permissionErrorMessage(new Error('decode failed'))).toBeNull();
});

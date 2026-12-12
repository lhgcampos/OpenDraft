import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
import { afterEach, describe, it } from 'node:test';
import { expect } from 'expect';
import { dragCarriesFiles, installFileDropGuard } from "./fileDropGuard.js";

function dragEvent(type, types) {
  const e = new Event(type, { bubbles: true, cancelable: true }) ;
  Object.defineProperty(e, 'dataTransfer', { value: { types, dropEffect: 'copy' } });
  return e;
}

describe('fileDropGuard', () => {
  let uninstall = null;
  afterEach(() => { uninstall?.(); uninstall = null; spies.restoreAllMocks(); });

  it('recognises drags that carry files', () => {
    expect(dragCarriesFiles(dragEvent('dragover', ['Files']))).toBe(true);
    expect(dragCarriesFiles(dragEvent('dragover', ['text/plain']))).toBe(false);
    expect(dragCarriesFiles(new Event('dragover') )).toBe(false);
  });

  it('cancels an uncaught file drop so the web view cannot navigate to it', () => {
    spies.spyOn(console, 'info').mockImplementation(() => {});
    const target = new EventTarget();
    uninstall = installFileDropGuard(target);
    const over = dragEvent('dragover', ['Files']);
    target.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(over.dataTransfer.dropEffect).toBe('none');
    const drop = dragEvent('drop', ['Files']);
    target.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
  });

  it('leaves a drop a real target already took, and its drop effect', () => {
    const target = new EventTarget();
    // A drop zone handled it earlier on the bubble path.
    target.addEventListener('dragover', (e) => {
      e.preventDefault();
      (e ).dataTransfer.dropEffect = 'copy';
    });
    uninstall = installFileDropGuard(target);
    const over = dragEvent('dragover', ['Files']);
    target.dispatchEvent(over);
    expect(over.dataTransfer.dropEffect).toBe('copy');
  });

  it('never touches drags without files', () => {
    const target = new EventTarget();
    uninstall = installFileDropGuard(target);
    const over = dragEvent('dragover', ['text/plain']);
    const drop = dragEvent('drop', ['text/plain']);
    target.dispatchEvent(over);
    target.dispatchEvent(drop);
    expect(over.defaultPrevented).toBe(false);
    expect(drop.defaultPrevented).toBe(false);
  });

  it('removes its listeners when uninstalled', () => {
    const target = new EventTarget();
    installFileDropGuard(target)();
    const drop = dragEvent('drop', ['Files']);
    target.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(false);
  });
});

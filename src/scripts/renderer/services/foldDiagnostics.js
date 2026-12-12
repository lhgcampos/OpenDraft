import { isFoldableDevice, readNativeFold } from '../utils/foldPosture.js';
import { readAndroidFoldSnapshot, } from '../utils/androidFoldPosture.js';


function probe(read) {
  try {
    const value = read();
    return value == null ? { status: 'unsupported' } : { status: 'available', value };
  } catch {
    // Error descriptions can contain arbitrary data; only record the status.
    return { status: 'error' };
  }
}

const number = (value) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const readNumber = (read) => number(probe(read).value);

function segments(input) {
  if (input.status !== 'available') return { status: input.status, count: null, rects: [], truncated: false };
  if (!Array.isArray(input.value)) return { status: 'invalid', count: null, rects: [], truncated: false };
  try {
    // Copy only geometry, never arbitrary properties or browser-owned objects.
    const rects = input.value.slice(0, 8).map((value) => {
      const rect = value ;
      return { left: number(rect?.left), top: number(rect?.top), width: number(rect?.width), height: number(rect?.height) };
    });
    return { status: 'available', count: input.value.length, rects, truncated: input.value.length > rects.length };
  } catch {
    return { status: 'error', count: null, rects: [], truncated: false };
  }
}

/** Read-only snapshot: opening Diagnostics must not confirm a foldable, emit
 * posture events, read script content or infer whether a keyboard is present. */
export function collectFoldDiagnostics() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const current = probe(() => (window ).viewport?.segments);
  const legacy = probe(() => (window.visualViewport )?.segments);
  const posture = probe(() => (navigator ).devicePosture?.type);
  const root = document.documentElement;
  const cssNumber = (name) => {
    const raw = root.style.getPropertyValue(`--fold-${name}`).trim();
    return raw ? number(Number.parseFloat(raw)) : null;
  };
  const crease = { left: cssNumber('left'), top: cssNumber('top'), width: cssNumber('width'), height: cssNumber('height') };
  const visual = probe(() => window.visualViewport);
  const metrics = visual.status === 'available' ? probe(() => {
    const v = visual.value ;
    return { width: number(v.width), height: number(v.height), offsetLeft: number(v.offsetLeft), offsetTop: number(v.offsetTop), scale: number(v.scale) };
  }) : visual;
  const pointer = probe(() => window.matchMedia?.('(pointer: coarse)').matches);
  // Copy only the fixed fields, as for the segments: never the object itself.
  const native = readNativeFold();
  const nativeHinge = native
    ? { status: 'available', hinge: native.hinge, angle: number(native.angle),
      division: native.division ? { left: number(native.division.x), top: number(native.division.y), width: number(native.division.width), height: number(native.division.height) } : null,
      divisionActive: typeof native.division?.active === 'boolean' ? native.division.active : null }
    : { status: 'unsupported', hinge: null, angle: null, division: null, divisionActive: null };
  return {
    kind: 'browser-snapshot',
    nativeAndroid: readAndroidFoldSnapshot(),
    // Match the detector's nullish precedence, including an empty current list.
    segmentsSource: current.status === 'error' ? 'unreadable'
      : current.status === 'available' ? 'window.viewport.segments'
        : legacy.status === 'error' ? 'unreadable' : legacy.status === 'available' ? 'visualViewport.segments'
          : native && native.hinge !== 'none' && native.hinge !== 'unknown' ? 'native-hinge' : 'size-only',
    windowSegments: segments(current),
    legacySegments: segments(legacy),
    devicePosture: { status: posture.status, value: posture.status !== 'available' ? null
      : posture.value === 'folded' || posture.value === 'continuous' ? posture.value : 'unrecognized' },
    nativeHinge,
    applied: {
      confirmed: isFoldableDevice(),
      foldableClass: root.classList.contains('foldable'),
      size: root.classList.contains('phone') ? 'phone' : root.classList.contains('wide') ? 'wide' : 'unknown',
      posture: root.classList.contains('fold-book') ? 'book' : root.classList.contains('fold-laptop') ? 'laptop' : 'flat',
      crease: Object.values(crease).some(value => value !== null && value !== 0) ? crease : null,
      direction: root.dir === 'rtl' ? 'rtl' : 'ltr',
    },
    viewport: {
      layout: { width: readNumber(() => window.innerWidth), height: readNumber(() => window.innerHeight) },
      visual: { status: metrics.status, width: null, height: null, offsetLeft: null, offsetTop: null, scale: null,
        ...(metrics.status === 'available' ? metrics.value  : {}) },
      screen: { width: readNumber(() => window.screen?.width), height: readNumber(() => window.screen?.height) },
      devicePixelRatio: readNumber(() => window.devicePixelRatio),
      coarsePointer: typeof pointer.value === 'boolean' ? pointer.value : null,
    },
  };
}

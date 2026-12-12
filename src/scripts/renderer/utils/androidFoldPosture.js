/** Optional Android WindowManager bridge. It exposes geometry only, with no
 * persistent device flag. The confirmed bit records evidence for this Activity only. Coordinates arrive in window pixels and must
 * be translated/scaled into this WebView's layout-viewport CSS pixels. */
export const ANDROID_FOLD_CHANGE_EVENT = 'opendraft:androidfoldchange';


const rect = (value) => {
  if (!value || typeof value !== 'object') return false;
  const r = value ;
  return ['left', 'top', 'width', 'height'].every(key => typeof r[key] === 'number' && Number.isFinite(r[key]))
    && (r.width ) >= 0 && (r.height ) >= 0;
};

export function readAndroidFoldSnapshot() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = (window ).OpenDraftAndroidFold?.snapshot();
    if (typeof raw !== 'string' || raw.length > 2048) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    const s = data ;
    if (s.version !== 1 || !['pending', 'available', 'unavailable'].includes(s.status)
      || typeof s.active !== 'boolean' || typeof s.confirmed !== 'boolean' || !rect(s.webView)) return null;
    const f = s.feature;
    if (f !== null && (!rect(f) || !['horizontal', 'vertical'].includes(f.orientation) || typeof f.folded !== 'boolean')) return null;
    // Copy fixed fields only; diagnostics never copy arbitrary native data.
    const copyRect = (r) => ({ left: r.left, top: r.top, width: r.width, height: r.height });
    return { version: 1, status: s.status, active: s.active, confirmed: s.confirmed,
      webView: copyRect(s.webView), feature: f ? { ...copyRect(f), orientation: f.orientation, folded: f.folded } : null };
  } catch { return null; }
}

export function androidFoldGeometry(snapshot, width, height) {
  const flat = { fold: 'flat' , foldRect: null };
  const { feature: f, webView: v } = snapshot;
  if (!snapshot.active || snapshot.status !== 'available' || !snapshot.confirmed || !f
    || v.width <= 0 || v.height <= 0 || width <= 0 || height <= 0) return flat;
  const x = (f.left - v.left) * width / v.width;
  const y = (f.top - v.top) * height / v.height;
  const w = f.width * width / v.width;
  const h = f.height * height / v.height;
  // A hinge elsewhere in the Activity must not split a single-half WebView.
  // Cross-axis clipping accounts for system insets / edge-to-edge placement.
  if (f.orientation === 'vertical' && x > 0 && x + w < width && y <= 0 && y + h >= height) {
    return { fold: f.folded ? 'book' : 'flat', foldRect: new DOMRect(x, 0, w, height) };
  }
  if (f.orientation === 'horizontal' && y > 0 && y + h < height && x <= 0 && x + w >= width) {
    return { fold: f.folded ? 'laptop' : 'flat', foldRect: new DOMRect(0, y, width, h) };
  }
  return flat;
}

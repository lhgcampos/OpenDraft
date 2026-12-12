/** Browser/Android WebView media controls. Native background execution and
 * iOS MPRemoteCommandCenter are separate integrations; this API alone does
 * not keep a suspended web view or its JavaScript player running. */


export function tableReadMediaSession(session, commands) {
  const registered = [];
  for (const [action, callback] of Object.entries(commands)) {
    try {
      session.setActionHandler(action , callback);
      registered.push(action );
    } catch { /* An engine can expose Media Session but omit some actions. */ }
  }
  let lastMetadata = '';
  return {
    update(state) {
      session.playbackState = state.status === 'playing' || state.status === 'loading' ? 'playing'
        : state.status === 'paused' ? 'paused' : 'none';
      const key = JSON.stringify([state.title, state.speaker]);
      if (key === lastMetadata) return;
      lastMetadata = key;
      if (typeof MediaMetadata !== 'undefined') {
        session.metadata = new MediaMetadata({ title: state.title, artist: state.speaker });
      }
    },
    dispose() {
      for (const action of registered) {
        try { session.setActionHandler(action, null); } catch { /* unsupported */ }
      }
      session.playbackState = 'none';
      session.metadata = null;
    },
  };
}

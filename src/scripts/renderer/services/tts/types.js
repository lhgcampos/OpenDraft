/**
 * Shared shapes for Table Read (issue #131).
 *
 * Every way OpenDraft can speak — the web view's own speech synthesis, the
 * platform's text-to-speech reached through Tauri, or an AI voice provider —
 * sits behind {@link TtsEngine}, so the player that walks the script never
 * needs to know which one it is talking to.
 */

/** Which family an engine belongs to; also which slot of a CharacterVoice it reads. */


/** Raised for problems the writer has to act on (no voices, no key). */
export class TtsUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TtsUnavailableError';
  }
}

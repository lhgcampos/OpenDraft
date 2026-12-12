import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveHFFields } from '../stores/editorStore.js';


/** Header/footer slot names as shown to the writer (the stored slot keys stay left/center/right). */
function useBandWords() {
  const { t } = useTranslation('format');
  const kindName = (kind) => (kind === 'header' ? t('headerFooter.band.header') : t('headerFooter.band.footer'));
  const slotName = (slot) =>
    slot === 'left' ? t('headerFooter.band.left') : slot === 'center' ? t('headerFooter.band.center') : t('headerFooter.band.right');
  return { t, kindName, slotName };
}


const SLOTS = ['left', 'center', 'right'];
const SLOT_CLASS = {
  left: 'page-sep-hf-left',
  center: 'page-sep-hf-center',
  right: 'page-sep-hf-right',
};

/**
 * One header or footer band drawn in the page margin, editable in place.
 *
 * Double-clicking swaps the resolved text for the raw templates so the user
 * edits `{page}.` rather than `2.` — the same convention Word uses for fields.
 * A commit writes back to the shared page layout, so every page and the
 * Header & Footer dialog update together; there is one template per document,
 * not one per page.
 */
/**
 * The editing form, mounted only while this band holds the caret.
 *
 * It is a separate component so the draft is seeded once, at mount, from the
 * live templates — no effect syncing state that a cancelled edit could leave
 * stale behind.
 */
const EditingBand


 = ({ kind, content, style, onCommit, onCancel, onOpenSettings }) => {
  const { t, kindName, slotName } = useBandWords();
  const [draft, setDraft] = useState(content);
  const wrapRef = useRef(null);
  // Guards the blur handler: committing or cancelling moves focus out of the
  // band, which would otherwise re-enter the commit path a second time.
  const closingRef = useRef(false);

  const commit = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    onCommit(draft);
  }, [draft, onCommit]);

  const cancel = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    onCancel();
  }, [onCancel]);

  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }
      // Everything else is swallowed so the editor's screenplay shortcuts
      // (Tab to change element type, Cmd+B, …) don't fire while typing here.
      e.stopPropagation();
    },
    [commit, cancel],
  );

  /** Commit only when focus has genuinely left the band, not when it moves
   *  between the band's own three inputs. */
  const handleBlur = useCallback(
    (e) => {
      const next = e.relatedTarget ;
      if (next && wrapRef.current?.contains(next)) return;
      commit();
    },
    [commit],
  );

  return (
    <div
      ref={wrapRef}
      className={`page-sep-${kind} page-sep-hf-editing`}
      style={style}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      // The band lives inside the .page-sep overlay, which is click-through
      // and drag-selects nothing; editing needs both back.
      onMouseDown={(e) => e.stopPropagation()}
    >
      {SLOTS.map((slot, i) => (
        <input
          key={slot}
          className={`${SLOT_CLASS[slot]} page-sep-hf-input`}
          value={draft[slot]}
          placeholder={slotName(slot)}
          aria-label={t('headerFooter.band.inputLabel', { kind: kindName(kind), slot: slotName(slot) })}
          autoFocus={i === 0}
          onChange={(e) => setDraft((prev) => ({ ...prev, [slot]: e.target.value }))}
        />
      ))}
      <button
        type="button"
        className="page-sep-hf-settings"
        title={t('headerFooter.band.openSettings')}
        // Fires before blur, so commit the typing first.
        onMouseDown={(e) => {
          e.preventDefault();
          commit();
          onOpenSettings();
        }}
      >
        ⚙
      </button>
    </div>
  );
};

const HeaderFooterBand = ({
  kind,
  content,
  printedPage,
  pageLabel,
  totalPages,
  docTitle,
  revisionColor,
  editable,
  editing,
  onStartEdit,
  onCommit,
  onCancel,
  onOpenSettings,
  style,
}) => {
  const { t } = useBandWords();
  if (editing) {
    return (
      <EditingBand
        kind={kind}
        content={content}
        style={style}
        onCommit={onCommit}
        onCancel={onCancel}
        onOpenSettings={onOpenSettings}
      />
    );
  }

  const isEmpty = !content.left && !content.center && !content.right;

  return (
    <div
      className={[
        `page-sep-${kind}`,
        editable ? 'page-sep-hf-editable' : '',
        isEmpty ? 'page-sep-hf-empty' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={style}
      onDoubleClick={editable ? onStartEdit : undefined}
      title={editable ? (kind === 'header' ? t('headerFooter.band.editHeader') : t('headerFooter.band.editFooter')) : undefined}
    >
      {SLOTS.map((slot) => (
        <span key={slot} className={SLOT_CLASS[slot]}>
          {resolveHFFields(content[slot], pageLabel ?? printedPage, totalPages, docTitle, revisionColor)}
        </span>
      ))}
      {editable && isEmpty && (
        <span className="page-sep-hf-placeholder">{kind === 'header' ? t('headerFooter.band.addHeader') : t('headerFooter.band.addFooter')}</span>
      )}
    </div>
  );
};

export default HeaderFooterBand;

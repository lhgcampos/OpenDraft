import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ELEMENT_LABELS, } from '../stores/editorStore.js';
import { elementLabel, elementDescription } from '../editor/elementLabels.js';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore.js';
import { AV_SCRIPT_TEMPLATE } from '../stores/templates/avScriptTemplate.js';
import { pickerElementTypes } from '../utils/elementPickerOrder.js';
import { formatShortcut } from '../utils/shortcuts.js';
import { elementShortcutSpec } from '../utils/elementShortcuts.js';


const ElementPicker = ({
  position, defaultType, availableTypes, onSelect, onInsertBlankLine, onInsertAvRow, onDismiss,
}) => {
  const { t } = useTranslation('editor');
  const activeTemplate = useFormattingTemplateStore((s) => s.getActiveTemplate());
  const orderedTypes = useMemo(
    () => {
      // Caller-supplied list (e.g. AV cell context) wins outright.
      if (availableTypes && availableTypes.length > 0) return availableTypes;
      return pickerElementTypes(activeTemplate, defaultType);
    },
    [defaultType, activeTemplate, availableTypes],
  );

  // Resolve a display label: built-in label first, then template-rule label,
  // then the AV template's, and only then the raw id. Custom-element ids
  // (avShot, sceneCharacters, etc.) only have labels in template rules — and
  // the AV paragraph types have them ONLY in the AV template, so an AV body
  // inside a screenplay listed four rows reading "avPara", "avShot",
  // "avDirection", "avGraphic". `Insert AV Columns` works in any script, so
  // that was the ordinary case, not an exotic one.
  const labelFor = (type) =>
    (ELEMENT_LABELS[type] ? elementLabel(type) : '')
    || activeTemplate.rules[type]?.label
    || AV_SCRIPT_TEMPLATE.rules[type]?.label
    || String(type);
  const [selectedIndex, setSelectedIndex] = useState(0);
  // Enter opened this menu, so Enter cannot also mean "accept the highlighted
  // row" — that left the writer no keystroke for "just another blank line"
  // (issue #100). Until an arrow key or the pointer picks a row, Enter still
  // means what it means everywhere else: insert a line.
  const [hasNavigated, setHasNavigated] = useState(!onInsertBlankLine);
  // Pointer hover is highlight only, never navigation: on iPad an Apple Pencil
  // hovering over the menu raises mouseenter without the writer choosing
  // anything, and that must not quietly turn Enter back into "accept". The
  // hover is drawn by CSS in its own, quieter style, so it never looks like a
  // second selected row beside the keyboard's.
  const menuRef = useRef(null);
  const itemRefs = useRef([]);

  // Scroll selected item into view
  useEffect(() => {
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  // Adjust position to stay within viewport
  const [adjustedPos, setAdjustedPos] = useState(position);
  useEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    let { top, left } = position;
    if (top + rect.height > window.innerHeight - 8) {
      top = position.top - rect.height - 20;
    }
    if (left + rect.width > window.innerWidth - 8) {
      left = window.innerWidth - rect.width - 8;
    }
    if (left < 8) left = 8;
    if (top < 8) top = 8;
    setAdjustedPos({ top, left });
  }, [position]);

  const handleKeyDown = useCallback((e) => {
    // Only intercept keys when focus is in the editor (or body), not in other panels
    const tag = (e.target )?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        e.stopPropagation();
        setHasNavigated(true);
        setSelectedIndex(i => (hasNavigated ? Math.min(i + 1, orderedTypes.length - 1) : i));
        break;
      case 'ArrowUp':
        e.preventDefault();
        e.stopPropagation();
        setHasNavigated(true);
        setSelectedIndex(i => (hasNavigated ? Math.max(i - 1, 0) : i));
        break;
      case 'Enter':
        e.preventDefault();
        e.stopPropagation();
        if (hasNavigated || !onInsertBlankLine) onSelect(orderedTypes[selectedIndex]);
        else onInsertBlankLine();
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
        break;
      default:
        // Any typing key dismisses the picker and passes through to editor
        onDismiss();
        break;
    }
  }, [selectedIndex, hasNavigated, orderedTypes, onSelect, onInsertBlankLine, onDismiss]);

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [handleKeyDown]);

  // Click outside to dismiss
  useEffect(() => {
    const handleMouseDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target )) {
        onDismiss();
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [onDismiss]);

  return (
    <div
      className="element-picker"
      ref={menuRef}
      style={{ top: adjustedPos.top, left: adjustedPos.left }}
    >
      <div className="element-picker-header">{t('elementPicker.header')}</div>
      {orderedTypes.map((type, i) => {
        // The menu only opens on a blank line, so the row the line is already
        // on cannot mean "convert" — it means one more line of this element.
        // Say so, rather than leaving it to be discovered (issue #100).
        const shortcut = elementShortcutSpec(type);
        const hint = [
          type === defaultType && onInsertBlankLine ? t('elementPicker.blankLineHint') : '',
          hasNavigated && i === selectedIndex ? '\u23CE' : '',
        ].filter(Boolean).join(' ');
        return (
        <div
          key={type}
          ref={el => { itemRefs.current[i] = el; }}
          className={`element-picker-item${hasNavigated && i === selectedIndex ? ' selected' : ''}`}
          onMouseDown={(e) => { e.preventDefault(); onSelect(type); }}
          title={elementDescription(type)}
        >
          <span className="element-picker-label">{labelFor(type)}</span>
          {/* The shortcut has its own column: the hint column is reserved for
              "blank line" and the Return arrow, and sharing it changed the
              menu's width as the selection moved. */}
          <span className="element-picker-shortcut">{shortcut ? formatShortcut(shortcut) : ''}</span>
          {/* Always rendered, even empty: the hint column is reserved width, so
              a hint appearing or moving between rows never resizes the menu. */}
          <span className="element-picker-hint">{hint}</span>
        </div>
        );
      })}
      {onInsertBlankLine && (
        <div
          className="element-picker-blank"
          onMouseDown={(e) => { e.preventDefault(); onInsertBlankLine(); }}
          title={t('elementPicker.blankLineTitle')}
        >
          <span className="element-picker-label">{t('elementPicker.blankLine')}</span>
          <span className="element-picker-hint">{hasNavigated ? '' : '\u23CE'}</span>
        </div>
      )}
      {onInsertAvRow && (
        <div
          className="element-picker-blank"
          onMouseDown={(e) => { e.preventDefault(); onInsertAvRow(); }}
          title={t('elementPicker.newAvRowTitle')}
        >
          <span className="element-picker-label">{t('elementPicker.newAvRow')}</span>
          <span className="element-picker-hint" />
        </div>
      )}
    </div>
  );
};

export default ElementPicker;

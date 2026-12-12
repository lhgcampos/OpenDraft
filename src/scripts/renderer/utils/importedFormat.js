import { useFormattingTemplateStore } from '../stores/formattingTemplateStore.js';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate.js';


/** What an imported file's formatting may carry besides patches to the built-in elements. */


/** Industry Standard with an imported file's formatting over it, as the script's own format. */
export function importedFormat(
  rules,
  options = {},
) {
  const id = `osf-import:${crypto.randomUUID()}`;
  const merged = structuredClone(INDUSTRY_STANDARD_TEMPLATE.rules);
  for (const [type, patch] of Object.entries(rules))
    if (merged[type]) merged[type] = { ...merged[type], ...patch };
  for (const [type, rule] of Object.entries(options.customRules ?? {}))
    if (!merged[type]) merged[type] = rule;
  const breaks = [...new Set([...(INDUSTRY_STANDARD_TEMPLATE.forceBreakBefore ?? []), ...(options.forceBreakBefore ?? [])])];
  const spacing = { ...INDUSTRY_STANDARD_TEMPLATE.lineHeightMultiplier, ...options.lineHeightMultiplier };
  return {
    ...INDUSTRY_STANDARD_TEMPLATE,
    id,
    // i18n-ignore: stored as the format's name
    name: options.name ?? 'Imported Fade In formatting',
    category: 'user',
    rules: merged,
    ...(breaks.length ? { forceBreakBefore: breaks } : {}),
    ...(Object.keys(spacing).length ? { lineHeightMultiplier: spacing } : {}),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
export function restoreImportedFormat(value) {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return;
    }
  }
  if (!value || typeof value !== 'object') return;
  const template = value ;
  if (
    typeof template.id !== 'string' ||
    !template.id.startsWith('osf-import:') ||
    !template.rules ||
    typeof template.rules !== 'object'
  )
    return;
  useFormattingTemplateStore.getState().restoreDocumentTemplate(template.id, template);
}

/**
 * The format an .fdx with line spacing opens in: Industry Standard, opened up
 * as the file's element settings say (utils/lineSpacing). Only built when the
 * file is not single-spaced, so an ordinary import is untouched.
 */
export function importedLineSpacingFormat(spacing) {
  const ts = new Date().toISOString();
  return {
    ...structuredClone(INDUSTRY_STANDARD_TEMPLATE),
    id: `fdx-import:${crypto.randomUUID()}`,
    name: 'Imported Final Draft formatting', // i18n-ignore: stored as the format's name
    category: 'user',
    lineSpacing: spacing.lineSpacing,
    ...(Object.keys(spacing.lineHeightMultiplier).length > 0
      ? { lineHeightMultiplier: { ...spacing.lineHeightMultiplier } }
      : {}),
    createdAt: ts,
    updatedAt: ts,
  };
}

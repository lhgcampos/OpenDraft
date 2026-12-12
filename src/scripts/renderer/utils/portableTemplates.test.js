import { format as formatTestName } from 'node:util';
import { ModuleMocker } from 'jest-mock';
const spies = new ModuleMocker(globalThis);
import { beforeEach, describe, it, mock } from 'node:test';
import { expect } from 'expect';


const actual1 = await import("../components/Toast.jsx");
const replacement1 = await (() => ({ showToast: spies.fn() }))(async () => actual1);
const { default: default1, ...named1 } = { ...actual1, ...replacement1 };
mock.module("../components/Toast.jsx", { defaultExport: default1, namedExports: named1 });

const actual2 = await import("../services/api.js");
const replacement2 = await (() => ({
  api: {
    listFormattingTemplates: spies.fn(async () => []),
    createFormattingTemplate: spies.fn(),
    updateFormattingTemplate: spies.fn(),
    deleteFormattingTemplate: spies.fn(),
  },
}))(async () => actual2);
const { default: default2, ...named2 } = { ...actual2, ...replacement2 };
mock.module("../services/api.js", { defaultExport: default2, namedExports: named2 });
const { INDUSTRY_STANDARD_TEMPLATE } = await import("../stores/industryStandardTemplate.js");
const { createDefaultRule } = await import("../stores/formattingTypes.js");
const { useFormattingTemplateStore, activeTemplateSnapshot, applyDocumentTemplate, templateForSavedContent, subscribeActiveTemplate } = await import("../stores/formattingTemplateStore.js");
const { useEditorStore } = await import("../stores/editorStore.js");
const { buildSaveContent } = await import("./saveContent.js");
const { hydrateEditorStoresFromContent } = await import("./hydrateStores.js");
const { serializeContentForFormat } = await import("./linkedFileFormat.js");
const { parseOdraft } = await import("./odraftFormat.js");
const { numberingRulesForSaved } = await import("./elementNumbers.js");
const { parseTemplateSnapshot, sameTemplateDefinition } = await import("./templateSnapshot.js");
const { showToast } = await import("../components/Toast.jsx");
const { generateTemplateCss } = await import("./templateCss.js");

export function customFormat(id = 'my-format') {
  const rule = createDefaultRule('sound-cue', 'Sound Cue', false);
  return {
    ...structuredClone(INDUSTRY_STANDARD_TEMPLATE),
    id,
    name: 'Audio drama',
    category: 'user',
    rules: {
      ...structuredClone(INDUSTRY_STANDARD_TEMPLATE.rules),
      [rule.id]: {
        ...rule,
        fontFamily: 'Arial',
        leftIndent: 2,
        marginTop: 24,
        bold: true,
        numbering: {
          enabled: true,
          resetOn: ['sceneHeading'],
          prefix: 'SFX ',
          startAt: 3,
        },
      },
    },
    pageLayout: {
      pageWidth: 8.5,
      pageHeight: 11,
      leftMargin: 1,
      rightMargin: 1,
    },
    forceBreakBefore: ['sound-cue'],
    lineHeightMultiplier: { dialogue: 2 },
    pageTimeSeconds: 30,
    titlePageFields: ['title', 'author'],
    starterDocument: [
      {
        type: 'customElement',
        attrs: { customTypeId: 'sound-cue' },
        content: [{ type: 'text', text: 'A cue' }],
      },
    ],
    scriptTypeGroup: 'Audio',
    scriptTypeTagline: 'Production draft',
  };
}
const editor = {
  isDestroyed: false,
  getJSON: () => ({
    type: 'doc',
    content: [
      {
        type: 'customElement',
        attrs: { customTypeId: 'sound-cue' },
        content: [{ type: 'text', text: 'Wind rises.' }],
      },
    ],
  }),
} ;
beforeEach(() => {
  useFormattingTemplateStore.setState({
    templates: [],
    activeTemplateId: null,
    documentTemplate: null,
    unreadableTemplateSnapshot: null,
    loaded: false,
  });
});
describe('portable document templates', () => {
  it('saves a detached complete custom format and restores it on a clean device', () => {
    const format = customFormat();
    useFormattingTemplateStore.setState({
      templates: [format],
      activeTemplateId: format.id,
    });
    const saved = buildSaveContent(editor);
    expect(saved._templateSnapshot).toEqual(format);
    format.rules['sound-cue'].label = 'Later library edit';
    expect(
      (saved._templateSnapshot ).rules['sound-cue'].label,
    ).toBe('Sound Cue');
    const copy = parseOdraft(
      serializeContentForFormat('odraft', saved, 'Audio'),
    );
    useFormattingTemplateStore.setState({
      templates: [],
      activeTemplateId: null,
    });
    expect(hydrateEditorStoresFromContent(copy.content)).toBe(true);
    const store = useFormattingTemplateStore.getState();
    const active = store.getActiveTemplate();
    expect(active.rules['sound-cue']).toMatchObject({
      label: 'Sound Cue',
      fontFamily: 'Arial',
      leftIndent: 2,
      marginTop: 24,
    });
    expect(active.forceBreakBefore).toEqual(['sound-cue']);
    expect(active.lineHeightMultiplier).toEqual({ dialogue: 2 });
    expect(active.starterDocument).toEqual(customFormat().starterDocument);
    expect(active.pageTimeSeconds).toBe(30);
    expect(store.templates).toEqual([]);
    expect(store.getActiveTemplate()).toBe(active);
    expect(numberingRulesForSaved(copy.content)['sound-cue'].prefix).toBe(
      'SFX ',
    );
    const fdx = serializeContentForFormat('fdx', saved, 'Audio');
    expect(fdx).toContain('SFX 3');
  });
  it('prefers the same-id library format without losing fidelity warnings', () => {
    const local = customFormat();
    local.rules['sound-cue'].fontFamily = 'Georgia';
    useFormattingTemplateStore.setState({ templates: [local] });
    const incoming = customFormat();
    const fidelity = {
      format: 'osf',
      warnings: ['Unsupported source setting retained for save review'],
      uncertain: true,
    };
    expect(hydrateEditorStoresFromContent({
      _templateId: incoming.id,
      _templateSnapshot: JSON.stringify(incoming),
      _sourceFidelity: fidelity,
    })).toBe(true);
    const store = useFormattingTemplateStore.getState();
    expect(store.getActiveTemplate().rules['sound-cue'].fontFamily).toBe('Georgia');
    expect(store.documentTemplate?.id).toBe(incoming.id);
    expect(store.templates[0].rules['sound-cue'].fontFamily).toBe('Georgia');
    expect(useEditorStore.getState().sourceFidelity).toEqual(fidelity);
    expect(buildSaveContent(editor)?._templateSnapshot).toEqual(local);
  });
  it('keeps a same-id local template and another document independent', async () => {
    const own = customFormat();
    own.name = 'My local copy';
    useFormattingTemplateStore.setState({ templates: [own] });
    const incoming = customFormat();
    incoming.rules['sound-cue'].fontFamily = 'Georgia';
    useFormattingTemplateStore
      .getState()
      .restoreDocumentTemplate(incoming.id, incoming);
    expect(
      useFormattingTemplateStore.getState().getActiveTemplate().rules[
        'sound-cue'
      ].fontFamily,
    ).toBe('Arial');
    await useFormattingTemplateStore
      .getState()
      .updateTemplate(own.id, { name: 'Local edit' });
    expect(useFormattingTemplateStore.getState().getActiveTemplate().name).toBe(
      'Local edit',
    );
    expect(useFormattingTemplateStore.getState().templates[0].name).toBe(
      'Local edit',
    );
    expect(templateForSavedContent({ _templateId: own.id, _templateSnapshot: incoming })?.name).toBe('Local edit');
    useFormattingTemplateStore.getState().restoreDocumentTemplate(own.id);
    expect(useFormattingTemplateStore.getState().documentTemplate).toBeNull();
    expect(useFormattingTemplateStore.getState().getActiveTemplate().name).toBe(
      'Local edit',
    );
    useFormattingTemplateStore.getState().restoreDocumentTemplate(null);
    expect(useFormattingTemplateStore.getState().getActiveTemplate()).toBe(
      INDUSTRY_STANDARD_TEMPLATE,
    );
  });
  it('does not lose the document format when library loading finishes later', async () => {
    const format = customFormat();
    useFormattingTemplateStore
      .getState()
      .restoreDocumentTemplate(format.id, format);
    const active = useFormattingTemplateStore.getState().getActiveTemplate();
    await useFormattingTemplateStore.getState().loadTemplates();
    expect(useFormattingTemplateStore.getState().getActiveTemplate()).toBe(
      active,
    );
  });
  it('edits a document format without changing earlier saves or the library', () => {
    const format = customFormat();
    useFormattingTemplateStore.setState({ templates: [customFormat('library-format')] });
    useFormattingTemplateStore
      .getState()
      .restoreDocumentTemplate(format.id, format);
    const before = buildSaveContent(editor);
    const edited = structuredClone(
      useFormattingTemplateStore.getState().getActiveTemplate(),
    );
    edited.rules['sound-cue'].leftIndent = 2.75;
    useFormattingTemplateStore
      .getState()
      .restoreDocumentTemplate(edited.id, edited);
    expect(
      useFormattingTemplateStore.getState().getActiveTemplate().rules[
        'sound-cue'
      ].leftIndent,
    ).toBe(2.75);
    expect(
      useFormattingTemplateStore.getState().templates[0].rules['sound-cue']
        .leftIndent,
    ).toBe(2);
    expect(
      (before._templateSnapshot ).rules['sound-cue']
        .leftIndent,
    ).toBe(2);
    hydrateEditorStoresFromContent({ _notes: [] });
    expect(useFormattingTemplateStore.getState().documentTemplate).toBeNull();
  });
  it('notifies metadata saves for format-only changes and ignores unrelated library edits', () => {
    const format = customFormat();
    useFormattingTemplateStore
      .getState()
      .restoreDocumentTemplate(format.id, format);
    const saved = [];
    const stop = subscribeActiveTemplate(() => {
      saved.push(buildSaveContent(editor));
    });
    useFormattingTemplateStore.setState({
      templates: [customFormat('unrelated')],
    });
    expect(saved).toHaveLength(0);
    const changed = structuredClone(format);
    changed.rules['sound-cue'].marginTop = 36;
    useFormattingTemplateStore
      .getState()
      .restoreDocumentTemplate(changed.id, changed);
    expect(saved).toHaveLength(1);
    expect(
      (saved[0]._templateSnapshot ).rules['sound-cue']
        .marginTop,
    ).toBe(36);
    stop();
    useFormattingTemplateStore.getState().setActiveTemplateId(null);
    expect(saved).toHaveLength(1);
  });
  it('resolves background exports from the saved snapshot instead of the active document', () => {
    const snapshot = customFormat();
    const unrelated = customFormat('unrelated');
    unrelated.rules['sound-cue'].numbering.prefix = 'OTHER ';
    useFormattingTemplateStore.setState({
      templates: [unrelated],
      activeTemplateId: unrelated.id,
    });
    expect(
      numberingRulesForSaved({
        _templateId: snapshot.id,
        _templateSnapshot: snapshot,
      })['sound-cue'].prefix,
    ).toBe('SFX ');
    expect(useFormattingTemplateStore.getState().getActiveTemplate().id).toBe(
      'unrelated',
    );
    expect(
      templateForSavedContent({
        _templateId: snapshot.id,
        _templateSnapshot: snapshot,
      })?.forceBreakBefore,
    ).toEqual(['sound-cue']);
  });
  it('keeps built-ins unchanged and excludes their redundant snapshots', () => {
    const builtin = INDUSTRY_STANDARD_TEMPLATE;
    useFormattingTemplateStore.getState().restoreDocumentTemplate(builtin.id, {
      ...customFormat(builtin.id),
      name: 'Imposter',
    });
    expect(useFormattingTemplateStore.getState().getActiveTemplate()).toBe(
      builtin,
    );
    expect(activeTemplateSnapshot()).toBeNull();
    expect(buildSaveContent(editor)).not.toHaveProperty('_templateSnapshot');
  });
  it('accepts serialized snapshots, rejects malformed or mismatched ones and preserves legacy id-only lookup', () => {
    const f = customFormat();
    expect(
      parseTemplateSnapshot(JSON.stringify(f), f.id)?.rules['titlePage:title'],
    ).toBeDefined();
    expect(parseTemplateSnapshot(f, 'different')).toBeNull();
    expect(
      parseTemplateSnapshot(
        {
          ...f,
          rules: {
            x: { id: 'x', label: 'Bad', isBuiltIn: false, leftIndent: 'bad' },
          },
        },
        f.id,
      ),
    ).toBeNull();
    expect(
      parseTemplateSnapshot(
        {
          ...f,
          rules: {
            ...f.rules,
            'sound-cue': {
              ...f.rules['sound-cue'],
              textColor: 'red;display:none',
            },
          },
        },
        f.id,
      ),
    ).toBeNull();
    useFormattingTemplateStore.setState({ templates: [f] });
    expect(templateForSavedContent({ _templateId: f.id })).toBe(f);
  });
  it('restores custom rules into the same stylesheet model used by the editor', () => {
    const f = customFormat();
    useFormattingTemplateStore.getState().restoreDocumentTemplate(f.id, f);
    const css = generateTemplateCss(
      useFormattingTemplateStore.getState().getActiveTemplate(),
      useEditorStore.getState().pageLayout,
    );
    expect(css).toContain('sound-cue');
    expect(css).toContain('font-family:');
    expect(css).toContain('24pt');
  });
});

it('does not autosave when the legacy template library arrives, then observes actual library edits', async () => {
  const { api } = await import("../services/api.js");
  const source = api ;
  const f = customFormat();
  spies.spyOn(source, 'listFormattingTemplates').mockResolvedValueOnce([f]);
  useFormattingTemplateStore.getState().restoreDocumentTemplate(f.id);
  const saved = spies.fn();
  const stop = subscribeActiveTemplate(saved);
  try {
    await useFormattingTemplateStore.getState().loadTemplates();
    expect(useFormattingTemplateStore.getState().getActiveTemplate().id).toBe(f.id);
    expect(saved).not.toHaveBeenCalled();
    await useFormattingTemplateStore.getState().updateTemplate(f.id, { name: 'Edited library format' });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(useFormattingTemplateStore.getState().getActiveTemplate().name).toBe('Edited library format');
    const same = structuredClone(useFormattingTemplateStore.getState().templates);
    useFormattingTemplateStore.setState({ templates: same });
    expect(saved).toHaveBeenCalledTimes(1);
  } finally { stop(); }
});

it('recognizes identical definitions despite timestamps and key order', () => {
  const a = customFormat();
  const b = structuredClone(a);
  b.createdAt = 'other'; b.updatedAt = 'new';
  b.rules = Object.fromEntries(Object.entries(b.rules).reverse());
  expect(sameTemplateDefinition(a, b)).toBe(true);
  b.rules.action.bold = !b.rules.action.bold;
  expect(sameTemplateDefinition(a, b)).toBe(false);
});

it('restores legacy OSF snapshots as one document format without inserting a library template', async () => {
  const { importedFormat, restoreImportedFormat } = await import("./importedFormat.js");
  const snapshot = importedFormat({ action: { bold: true } });
  restoreImportedFormat(snapshot);
  expect(useFormattingTemplateStore.getState().getActiveTemplate().rules.action.bold).toBe(true);
  expect(useFormattingTemplateStore.getState().templates).toEqual([]);
  hydrateEditorStoresFromContent({ _templateSnapshot: snapshot });
  expect(useFormattingTemplateStore.getState().documentTemplate?.id).toBe(snapshot.id);
  expect(useFormattingTemplateStore.getState().templates).toEqual([]);
});

for (const row of [
  { starterDocument: [null] },
  { starterDocument: [{ type: 'unknownNode' }] },
  { starterDocument: [{ type: 'action', content: 'wrong' }] },
  { starterDocument: [{ type: 'text', text: 'not a block' }] },
  { starterDocument: [{ type: 'action', attrs: { size: Infinity } }] },
  { pageLayout: { pageWidth: 'wide' } },
  { pageLayout: { pageWidth: 0 } },
  { pageLayout: { pageWidth: 2, leftMargin: 2, rightMargin: 1 } },
  { pageLayout: { moresContds: { dialogueBreakContd: 'yes' } } },
  { pageLayout: { footnotes: { startAt: -2 } } },
]) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('rejects malformed starter content or layout: %j').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => (patch => {
  const f = { ...customFormat(), ...patch };
  expect(parseTemplateSnapshot(f, f.id)).toBeNull();
  expect(useFormattingTemplateStore.getState().restoreDocumentTemplate(f.id, f)).toBe(false);
})(...values));
};

it('rejects unknown rule properties instead of retaining them in snapshots', () => {
  const f = customFormat();
  Object.assign(f.rules.action, { arbitraryRuleProperty: true });
  expect(parseTemplateSnapshot(f, f.id)).toBeNull();
});

for (const row of [false, true]) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('preserves document edits on the author’s next save (local library=%s)').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => (hasLibrary => {
  const original = customFormat();
  useFormattingTemplateStore.setState({ templates: hasLibrary ? [original] : [] });
  const guestCopy = structuredClone(original);
  guestCopy.rules.action.bold = true;
  useFormattingTemplateStore.getState().restoreDocumentTemplate(original.id, original);
  expect(applyDocumentTemplate(guestCopy)).toBe(true);
  const fromGuest = buildSaveContent(editor);
  expect(fromGuest._templateId).not.toBe(original.id);
  useFormattingTemplateStore.setState({ templates: [original] });
  hydrateEditorStoresFromContent(fromGuest);
  expect(useFormattingTemplateStore.getState().getActiveTemplate().rules.action.bold).toBe(true);
  expect((buildSaveContent(editor)._templateSnapshot ).rules.action.bold).toBe(true);
  expect(original.rules.action.bold).toBe(false);
  const firstId = fromGuest._templateId;
  expect(applyDocumentTemplate(useFormattingTemplateStore.getState().documentTemplate)).toBe(true);
  expect(useFormattingTemplateStore.getState().activeTemplateId).not.toBe(firstId);
})(...values));
};

for (const row of [
  ['unknown rule', () => {
    const value = customFormat();
    Object.assign(value.rules.action, { futureRuleProperty: { keep: 'exactly' } });
    return value;
  }],
  ['unknown layout', () => ({ ...customFormat(), pageLayout: { futureLayoutProperty: true } })],
  ['unreadable serialized data', () => '{future-format-version'],
  ['falsy snapshot', () => false],
]) {
  const values = Array.isArray(row) ? row : [row];
  const title = ('retains %s snapshots and warns without applying unvalidated data').replace(/\$(\w+)/g, (_, key) => String(row[key]));
  const count = title.match(/%(?!%)[sdifjoOc]/g)?.length || 0;
  it(formatTestName(title, ...values.slice(0, count)), () => ((_label, value) => {
  const raw = value();
  const local = customFormat();
  useFormattingTemplateStore.setState({ templates: [local] });
  (showToast).mockClear();
  expect(useFormattingTemplateStore.getState().restoreDocumentTemplate(local.id, raw)).toBe(false);
  expect(showToast).toHaveBeenCalledWith(expect.stringContaining('original format data will be kept'), 'error');
  expect(useFormattingTemplateStore.getState().getActiveTemplate()).toBe(local);
  expect(activeTemplateSnapshot()).toEqual(raw);
  const saved = buildSaveContent(editor);
  expect(saved._templateId).toBe(local.id);
  expect(saved._templateSnapshot).toEqual(raw);
  const backup = parseOdraft(serializeContentForFormat('odraft', saved, 'Future format'));
  hydrateEditorStoresFromContent(backup.content);
  expect(buildSaveContent(editor)._templateSnapshot).toEqual(raw);
  useFormattingTemplateStore.getState().setActiveTemplateId(null);
  expect(buildSaveContent(editor)).not.toHaveProperty('_templateSnapshot');
})(...values));
};

it('does not carry an unreadable snapshot into the next legacy document', () => {
  useFormattingTemplateStore.getState().restoreDocumentTemplate('future-format', { id: 'future-format', futureVersion: 99 });
  hydrateEditorStoresFromContent({ _notes: [] });
  expect(useFormattingTemplateStore.getState().activeTemplateId).toBeNull();
  expect(activeTemplateSnapshot()).toBeNull();
});

it('saves opaque snapshot changes while ignoring identical reloads', () => {
  useFormattingTemplateStore.getState().restoreDocumentTemplate('future-format', { id: 'future-format', futureVersion: 99 });
  const saved = spies.fn(); const stop = subscribeActiveTemplate(saved);
  useFormattingTemplateStore.getState().restoreDocumentTemplate('future-format', { id: 'future-format', futureVersion: 99 });
  expect(saved).not.toHaveBeenCalled();
  useFormattingTemplateStore.getState().restoreDocumentTemplate('future-format', { id: 'future-format', futureVersion: 100 });
  expect(saved).toHaveBeenCalledTimes(1);
  stop();
});

it('keeps an unreadable snapshot and its ID when its local library template is deleted', async () => {
  const format = customFormat();
  const raw = { ...format, rules: { ...format.rules, action: { ...format.rules.action, futureProperty: true } } };
  useFormattingTemplateStore.setState({ templates: [format] });
  useFormattingTemplateStore.getState().restoreDocumentTemplate(format.id, raw);
  await useFormattingTemplateStore.getState().deleteTemplate(format.id);
  expect(buildSaveContent(editor)._templateId).toBe(format.id);
  expect(buildSaveContent(editor)._templateSnapshot).toEqual(raw);
});

it('preserves an unreadable format alongside the accepted baseline and pending review metadata', () => {
  const format = customFormat();
  const raw = { ...format, rules: { ...format.rules, action: { ...format.rules.action, futureRuleProperty: true } } };
  useFormattingTemplateStore.getState().restoreDocumentTemplate(format.id, raw);
  const reviewEditor = {
    isDestroyed: false,
    getJSON: () => ({ type: 'doc', content: [{ type: 'action', content: [{
      type: 'text', text: 'Keep the review and the format.', marks: [
        { type: 'bold' },
        { type: 'suggestionFormat', attrs: { id: 'format-review', by: 'Ann', at: 1, format: 'bold', before: false, after: true } },
      ],
    }] }] }),
  } ;
  const saved = buildSaveContent(reviewEditor);
  expect(saved._templateSnapshot).toEqual(raw);
  expect(saved._reviewSnapshot).toBeDefined();
  const baseline = saved.content ;
  expect(baseline[0].content[0].marks ?? []).not.toContainEqual(expect.objectContaining({ type: 'suggestionFormat' }));
  const backup = parseOdraft(serializeContentForFormat('odraft', saved, 'Future format with review'));
  expect(backup.content._templateSnapshot).toEqual(raw);
  const reopened = backup.content.content ;
  expect(reopened[0].content[0].marks).toContainEqual(expect.objectContaining({
    type: 'suggestionFormat', attrs: expect.objectContaining({ id: 'format-review' }),
  }));
});

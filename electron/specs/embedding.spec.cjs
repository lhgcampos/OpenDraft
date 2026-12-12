const path = require('node:path');
const { test, expect } = require('./desktop-fixture.cjs');

const frontend = path.resolve(__dirname, '../../frontend');
const virtualEntry = path.join(frontend, 'src/__embedding_test__.ts');

async function buildEmbeddingBundle() {
  const { build } = await import(require.resolve('vite', { paths: [frontend] }));
  const { transform } = await import(require.resolve('esbuild', { paths: [frontend] }));
  const built = await build({
    root: frontend,
    configFile: false,
    logLevel: 'error',
    worker: { format: 'es' },
    plugins: [{
      name: 'embedding-test-entry',
      resolveId(id) { if (id === virtualEntry) return id; },
      load(id) {
        if (id === virtualEntry) return 'export * from "./integration"; export { Editor } from "@tiptap/core";';
      },
    }],
    build: {
      write: false,
      lib: { entry: virtualEntry, formats: ['es'] },
      rollupOptions: { output: { codeSplitting: false } },
    },
  });
  const [{ output }] = Array.isArray(built) ? built : [built];
  const entry = output.find(value => value.type === 'chunk' && value.isEntry);
  const { code } = await transform(entry.code, {
    format: 'iife', globalName: 'OpenDraftEmbed', define: { 'process.env.NODE_ENV': '"production"' },
  });
  return `${code}\nglobalThis.OpenDraftEmbed = OpenDraftEmbed;`;
}

test('embeds a TipTap editor and exchanges production FDX in an Electron renderer', async ({ desktop }) => {
  const bundle = await buildEmbeddingBundle();
  const { page } = await desktop.launch();
  await page.evaluate(bundle);
  const result = await page.evaluate(async () => {
    const api = globalThis.OpenDraftEmbed;
    const element = document.createElement('div');
    document.body.append(element);
    const editor = new api.Editor({ element, extensions: api.createScreenplayExtensions() });
    try {
      const file = `<FinalDraft DocumentType="Script" Template="No" Version="5">
        <Content>
          <Paragraph Type="Scene Heading" Number="1"><Text>INT. KITCHEN - DAY</Text></Paragraph>
          <Paragraph Type="Action"><Text>The kettle boils.</Text></Paragraph>
          <Paragraph Type="Scene Heading" Number="1A"><Text>EXT. HOUSE - DAY</Text></Paragraph>
          <Paragraph Type="Action"><Text RevisionID="2">The door opens.</Text></Paragraph>
        </Content>
        <ElementSettings Type="Action"><FontSpec Font="Times New Roman" Size="14"/></ElementSettings>
        <CastList><CastMember><Name>JO</Name><Description>Detective</Description></CastMember></CastList>
        <TagData><TagCategories><TagCategory CatId="props" Name="Props" Color="#339966"/></TagCategories>
          <TagItems><TagItem TagId="door" CatId="props" Label="Door"/></TagItems></TagData>
        <Revisions ActiveSet="2" RevisionMode="Yes"><Revision ID="2" Name="Blue Revision" Mark="+"/></Revisions>
      </FinalDraft>`;

      const imported = api.importScreenplayFDX(file);
      const jumped = api.showScreenplay(editor, imported.payload, { index: 1 });
      const selected = editor.state.selection.$from.parent.textContent;
      api.assignScreenplaySceneIds(editor);
      const saved = api.readScreenplay(editor, imported.payload);
      const scenes = api.inspectScreenplay(saved).scenes;
      const backToFirst = api.goToScreenplayScene(editor, { uid: scenes[0].uid });
      const selectedByUid = editor.state.selection.$from.parent.textContent;
      const idsBefore = scenes.map(scene => scene.uid);
      api.assignScreenplaySceneIds(editor);
      const idsAfter = api.inspectScreenplay(api.readScreenplay(editor, saved)).scenes.map(scene => scene.uid);
      const xml = await api.exportScreenplayFDX({ title: 'Draft' }, saved, imported.documentFont);
      const roundTrip = api.importScreenplayFDX(xml);
      return { jumped, selected, backToFirst, selectedByUid, idsBefore, idsAfter, roundTrip };
    } finally {
      editor.destroy();
      element.remove();
    }
  });

  expect(result).toMatchObject({
    jumped: true, selected: 'EXT. HOUSE - DAY', backToFirst: true, selectedByUid: 'INT. KITCHEN - DAY',
    roundTrip: {
      documentFont: { family: 'Times New Roman', size: 14 },
      payload: {
        _sceneNumbersVisible: true, _sceneNumbersLocked: true, _revisionMode: true, _revisionColor: 'Blue',
        _revisionSettings: { markChar: '+' },
        _characterProfiles: [{ name: 'JO', description: 'Detective' }],
        _tags: [{ id: 'door', name: 'Door', categoryId: 'props' }],
      },
    },
  });
  expect(result.idsBefore).toEqual([expect.stringMatching(/^[\da-f-]{36}$/), expect.stringMatching(/^[\da-f-]{36}$/)]);
  expect(result.idsAfter).toEqual(result.idsBefore);
  expect(result.idsAfter[0]).not.toBe(result.idsAfter[1]);
  const productionNumbers = result.roundTrip.payload.content.filter(node => node.type === 'sceneHeading').map(node => node.attrs.sceneNumber);
  expect(productionNumbers).toEqual(['1', '1A']);
  const revisedAction = result.roundTrip.payload.content.find(node => node.type === 'action' && node.content?.[0]?.text === 'The door opens.');
  expect(revisedAction.content[0].marks).toContainEqual(expect.objectContaining({ type: 'textStyle', attrs: expect.objectContaining({ revision: 'Blue' }) }));
});

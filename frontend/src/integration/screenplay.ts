import { getSchema, type Editor, type Extensions, type JSONContent } from '@tiptap/core';
import History from '@tiptap/extension-history';
import Dropcursor from '@tiptap/extension-dropcursor';
import Gapcursor from '@tiptap/extension-gapcursor';
import type { Node as PmNode, Schema } from '@tiptap/pm/model';
import { baseScreenplayExtensions, screenplayAlignment, screenplayBlockExtensions, screenplayFormattingExtensions } from '../editor/screenplaySchema';
import { Alternates, AvCueDecorations, AvKeymap, Bookmark, ScriptNoteMark, StartsNewPage, Suggestions, TagMark } from '../editor/extensions';
import { ElementNumbers } from '../editor/extensions/ElementNumbers';
import { LockedPages } from '../editor/extensions/LockedPages';
import { RevisionMark, type RevisionMarkOptions } from '../editor/extensions/RevisionMark';
import { clearEditorHistory } from '../editor/clearHistory';
import { REVISION_SKIP_META } from '../editor/revisionMarks';
import { buildScriptIndex, collectScriptBlocks } from '../editor/smartType';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { SCENE_UID_ATTR, sceneUidOf } from '../utils/beatScenes';
import { prepareReviewSave, restoreReviewContent } from '../utils/reviewSave';
import { readRevisionState } from '../utils/revisionState';
import { collectSceneBriefs, type SceneBrief } from '../utils/sceneDetails';
import { computeScriptDiff } from '../utils/scriptDiff';
import { uuid } from '../utils/uuid';
import type { FDXDocumentFont } from '../utils/fdxExporter';

export type ScreenplayPayload = JSONContent & { type: 'doc'; content: JSONContent[] };

export type SceneAddress = { uid: string } | { index: number };

export interface ScreenplayAddress {
  projectId: string;
  scriptId: string;
  versionId?: string;
  scene?: SceneAddress;
}

export interface ScreenplayVersion {
  id: string;
  date: string;
  message: string;
  author?: string;
}

export interface ScreenplaySnapshot {
  title: string;
  payload: ScreenplayPayload;
  documentFont?: FDXDocumentFont;
  /** Opaque token from the host for an optimistic write of the working copy. */
  revision: string | null;
}

export type ScriptAddress = Pick<ScreenplayAddress, 'projectId' | 'scriptId'>;

/** Implemented by the host, which owns storage, permissions and synchronization. */
export interface ScreenplayRepository {
  read(address: Omit<ScreenplayAddress, 'scene'>): Promise<ScreenplaySnapshot | null>;
  save(address: ScriptAddress, snapshot: ScreenplaySnapshot): Promise<ScreenplaySnapshot>;
  listVersions(address: ScriptAddress): Promise<ScreenplayVersion[]>;
}

/** Shared document schema and editing commands, for TipTap in the host renderer. */
export function createScreenplayExtensions(revisions?: RevisionMarkOptions): Extensions {
  return [
    ...baseScreenplayExtensions, Dropcursor, Gapcursor, ...screenplayFormattingExtensions,
    History.configure({ newGroupDelay: 150 }), screenplayAlignment,
    ...screenplayBlockExtensions, AvKeymap, AvCueDecorations,
    ElementNumbers.configure({ getRules: () => ({}), getSceneNumbersVisible: () => true, canRepair: () => false }),
    ScriptNoteMark, TagMark, RevisionMark.configure(revisions),
    StartsNewPage, Bookmark, Alternates, Suggestions, LockedPages,
  ];
}

let screenplaySchema: Schema | undefined;

function asDocument(payload: ScreenplayPayload, accepted = false): JSONContent {
  const doc = accepted ? withoutSuggestionsJSON(payload) : restoreReviewContent(payload);
  return { type: 'doc', attrs: doc.attrs, content: doc.content?.length ? doc.content : [{ type: 'action' }] };
}

function readDocument(payload: ScreenplayPayload, schema?: Schema): PmNode {
  const model = schema ?? (screenplaySchema ??= getSchema(createScreenplayExtensions()));
  return model.nodeFromJSON(asDocument(payload, true));
}

export interface ScreenplayScene extends SceneBrief {
  /** Exclusive end of the scene in ProseMirror positions. */
  end: number;
  /** Heading and every block through the end of the scene, in TipTap JSON. */
  blocks: JSONContent[];
}

function readScenes(doc: PmNode): ScreenplayScene[] {
  const briefs = collectSceneBriefs(doc);
  const seen = new Set<string>();
  return briefs.map((scene, i) => {
    const uid = scene.uid && !seen.has(scene.uid) ? scene.uid : null;
    if (uid) seen.add(uid);
    const end = briefs[i + 1]?.pos ?? doc.content.size;
    return { ...scene, uid, end, blocks: doc.slice(scene.pos, end).content.toJSON() ?? [] };
  });
}

/** Structured text, cast, shots and current revision settings for a saved script. */
export function inspectScreenplay(payload: ScreenplayPayload, schema?: Schema) {
  const doc = readDocument(payload, schema);
  const scenes = readScenes(doc);
  const { characters } = buildScriptIndex(collectScriptBlocks(doc));
  const silentCast = scenes.flatMap(scene => scene.cast.filter(member => member.silent).map(member => member.name));
  return { scenes, characters: [...new Set([...characters, ...silentCast])], revisions: readRevisionState(payload) };
}

/** Locate a live scene by its persisted identity or by its index in this version. */
export function goToScreenplayScene(editor: Editor, target: SceneAddress): boolean {
  const scenes = collectSceneBriefs(editor.state.doc);
  const scene = 'uid' in target ? scenes.find(item => item.uid === target.uid) : scenes[target.index];
  return scene ? editor.chain().setTextSelection(scene.pos + 1).scrollIntoView().run() : false;
}

/** Apply a working draft or historical version to a host-owned TipTap editor. */
export function showScreenplay(editor: Editor, payload: ScreenplayPayload, target?: SceneAddress): boolean {
  const doc = editor.schema.nodeFromJSON(asDocument(payload));
  doc.check();
  const shown = editor.chain()
    .setMeta('addToHistory', false)
    .setMeta(REVISION_SKIP_META, true)
    .setContent(doc, false)
    .run();
  if (shown) clearEditorHistory(editor);
  return shown && (!target || goToScreenplayScene(editor, target));
}

/** Establish durable keys before taking the first host-owned version. */
export function assignScreenplaySceneIds(editor: Editor): void {
  if (!editor.isEditable) return;
  const tr = editor.state.tr;
  const seen = new Set<string>();
  for (const scene of collectSceneBriefs(editor.state.doc)) {
    if (!scene.heading) continue;
    const current = scene.uid;
    if (current && !seen.has(current)) {
      seen.add(current);
    } else {
      const uid = uuid();
      seen.add(uid);
      tr.setNodeAttribute(scene.pos, SCENE_UID_ATTR, uid);
    }
  }
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta(REVISION_SKIP_META, true));
}

/** Snapshot the editor and retain the document's host/app metadata. */
export function readScreenplay(editor: Editor, original?: ScreenplayPayload): ScreenplayPayload {
  const doc = editor.getJSON();
  const payload: ScreenplayPayload = { ...original, ...doc, type: 'doc', content: doc.content ?? [] };
  delete payload._reviewSnapshot;
  return prepareReviewSave(payload);
}

export interface ScreenplaySceneChange {
  kind: 'added' | 'removed' | 'modified';
  before: ScreenplayScene | null;
  after: ScreenplayScene | null;
}

function groupBy<T>(values: T[], keyOf: (value: T) => string | null): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    const key = keyOf(value);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(value);
    else groups.set(key, [value]);
  }
  return groups;
}

function sameScene(a: ScreenplayScene, b: ScreenplayScene, aDoc: PmNode, bDoc: PmNode): boolean {
  const aHeading = aDoc.nodeAt(a.pos)!;
  const bHeading = bDoc.nodeAt(b.pos)!;
  // A legacy scene receiving its first UID is not a screenplay edit.
  const heading = aHeading.type.create({ ...aHeading.attrs, [SCENE_UID_ATTR]: sceneUidOf(bHeading.attrs) }, aHeading.content, aHeading.marks);
  return heading.eq(bHeading) && aDoc.slice(a.pos + aHeading.nodeSize, a.end).content.eq(
    bDoc.slice(b.pos + bHeading.nodeSize, b.end).content,
  );
}

/** Paragraph/word comparison plus scene records suitable for a host review. */
export function compareScreenplayVersions(before: ScreenplayPayload, after: ScreenplayPayload, schema?: Schema) {
  const oldDoc = readDocument(before, schema);
  const newDoc = readDocument(after, schema);
  const oldScenes = readScenes(oldDoc);
  const newScenes = readScenes(newDoc);
  const byAfter = new Map<ScreenplayScene, ScreenplayScene>();
  const usedBefore = new Set<ScreenplayScene>();

  const match = (key: (scene: ScreenplayScene) => string | null, legacy = false) => {
    const oldGroups = groupBy(oldScenes, key);
    const newGroups = groupBy(newScenes, key);
    for (const [value, newMatches] of newGroups) {
      const oldMatches = oldGroups.get(value);
      if (oldMatches?.length !== 1 || newMatches.length !== 1) continue;
      const [a] = oldMatches;
      const [b] = newMatches;
      if ((legacy && a.uid && b.uid) || usedBefore.has(a) || byAfter.has(b)) continue;
      byAfter.set(b, a);
      usedBefore.add(a);
    }
  };

  match(scene => scene.uid);
  match(scene => scene.number, true);
  match(scene => scene.heading, true);

  const scenes: ScreenplaySceneChange[] = [];
  for (const scene of newScenes) {
    const original = byAfter.get(scene);
    if (!original) scenes.push({ kind: 'added', before: null, after: scene });
    else if (!sameScene(original, scene, oldDoc, newDoc)) scenes.push({ kind: 'modified', before: original, after: scene });
  }
  for (const scene of oldScenes) {
    if (!usedBefore.has(scene)) scenes.push({ kind: 'removed', before: scene, after: null });
  }

  return { blocks: computeScriptDiff(oldDoc.toJSON(), newDoc.toJSON()), scenes };
}

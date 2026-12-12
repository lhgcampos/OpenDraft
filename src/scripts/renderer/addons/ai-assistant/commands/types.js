/**
 * The command layer: every action an assistant, a CLI or a future external
 * agent can take on a script, described once and executed anywhere.
 *
 * A command never touches React. It runs against an {@link EditorAdapter},
 * which is the small surface of the editor a command needs: read the context,
 * insert typed blocks, change the element, replace the selection, undo. The
 * TipTap implementation lives in tiptapAdapter.ts; a headless CLI can bring its
 * own adapter without pulling the editor in.
 *
 * Parameters are described as a JSON Schema so the same command can be handed
 * to a model as a tool, printed by a CLI, and validated before it runs.
 */

/** Elements a command may set or insert. */

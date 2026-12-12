/**
 * Threaded comments on notes: who wrote a note, the replies under it, whether
 * it is resolved and who it is assigned to.
 *
 * Every field is optional and absent means the obvious thing — no author
 * recorded, no replies, open, unassigned — so a note saved before threads
 * existed reads back as an open note with nothing under it, and a script that
 * never uses them saves exactly as it did before. An older version that opens
 * a newer script keeps the fields too: it changes notes by spreading updates
 * over them, which carries anything it does not know about.
 *
 * The functions that change a thread return the fields to update rather than
 * a new note, so they go straight into `updateNote` / `updateGeneralNote`.
 */
import { uuid } from './uuid.js';


const isObject = (v) =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Repair the thread fields of a note read from a file or a collaborator.
 *
 * Nothing is added to a note that does not use threads: absent already reads
 * as open, unassigned and without replies. What this does is make malformed
 * thread data — a hand-edited file, a foreign tool, a half-written sync — safe
 * for the panel to render: replies that are not replies are dropped, a
 * `resolved` that is not a boolean is read as one, names that are not strings
 * are removed. A note that needs none of that is returned as the same object.
 */
export function normalizeNoteThread(note) {
  if (!isObject(note)) return note;
  const n = note ;
  let out = null;
  const edit = () => (out ??= { ...n });

  if ('replies' in n) {
    if (!Array.isArray(n.replies)) {
      delete edit().replies;
    } else {
      let changed = false;
      const replies = [];
      for (const r of n.replies ) {
        if (!isObject(r) || typeof r.id !== 'string' || !r.id || typeof r.content !== 'string') {
          changed = true;
          continue;
        }
        const author = typeof r.author === 'string' ? r.author : '';
        const createdAt = typeof r.createdAt === 'string' ? r.createdAt : '';
        const editedOk = r.editedAt === undefined || typeof r.editedAt === 'string';
        if (author !== r.author || createdAt !== r.createdAt || !editedOk) {
          changed = true;
          const fixed = { ...(r ), author, createdAt };
          if (!editedOk) delete fixed.editedAt;
          replies.push(fixed);
        } else {
          replies.push(r );
        }
      }
      if (changed) edit().replies = replies;
    }
  }

  if ('resolved' in n && typeof n.resolved !== 'boolean') edit().resolved = n.resolved === true;
  for (const key of ['author', 'assignee', 'resolvedBy', 'resolvedAt'] ) {
    if (key in n && n[key] !== undefined && typeof n[key] !== 'string') delete edit()[key];
  }

  return (out ?? note) ;
}

/** Whether a note has been resolved. */
export function isNoteResolved(note) {
  return note?.resolved === true;
}

/** Replies under a note, oldest first. */
export function noteReplies(note) {
  return Array.isArray(note?.replies) ? note.replies : [];
}

/**
 * Add a reply. Replying to a resolved note reopens it — the conversation is
 * not over if someone is still talking — the way every comment tool does it.
 */
export function addNoteReply(
  note,
  author,
  content,
  now = new Date(),
) {
  const reply = { id: uuid(), author, content, createdAt: now.toISOString() };
  return {
    replies: [...noteReplies(note), reply],
    ...(isNoteResolved(note) ? reopened() : {}),
  };
}

/** Change a reply's text. An unchanged text is not an edit. */
export function editNoteReply(
  note,
  replyId,
  content,
  now = new Date(),
) {
  return {
    replies: noteReplies(note).map((r) =>
      r.id === replyId && r.content !== content ? { ...r, content, editedAt: now.toISOString() } : r,
    ),
  };
}

export function deleteNoteReply(note, replyId) {
  return { replies: noteReplies(note).filter((r) => r.id !== replyId) };
}

const reopened = () => ({ resolved: false, resolvedBy: undefined, resolvedAt: undefined });

/** Resolve a note, or reopen it. */
export function setNoteResolved(
  resolved,
  by,
  now = new Date(),
) {
  if (!resolved) return reopened();
  return { resolved: true, resolvedBy: by || undefined, resolvedAt: now.toISOString() };
}

/** Assign a note to someone, or to nobody with an empty name. */
export function assignNote(assignee) {
  const name = assignee.trim();
  return { assignee: name || undefined };
}

// ── People and mentions ─────────────────────────────────────────────────────

/** The same person, whatever the case or spacing their name was typed in. */
export function samePerson(a, b) {
  const norm = (s) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const x = norm(a);
  return !!x && x === norm(b);
}

/**
 * How a name is written as a mention. Spaces become underscores, the way an
 * `@asset` reference is written, so a mention is one word and the existing
 * `@` parsing in note text finds it.
 */
export function mentionToken(name) {
  return `@${name.trim().replace(/\s+/g, '_')}`;
}

/**
 * The person a mention token names, out of the people known to the script,
 * and whatever punctuation trailed the name — `@Jane_Doe,` is Jane Doe and a
 * comma. A name that itself ends in punctuation (`@J.R.`) is tried whole first.
 */
export function splitMention(token, people) {
  const bare = token.replace(/^@/, '');
  const trimmed = bare.replace(/[.,;:!?)]+$/, '');
  for (const candidate of [bare, trimmed]) {
    if (!candidate) continue;
    const wanted = candidate.replace(/_/g, ' ');
    const person = people.find((p) => samePerson(p, wanted));
    if (person) return { person, trail: bare.slice(candidate.length) };
  }
  return null;
}

/** The person a mention token names, out of the people known to the script. */
export function personForMention(token, people) {
  return splitMention(token, people)?.person ?? null;
}

/** Whether a piece of note text mentions this person. */
export function textMentions(text, person) {
  if (!person.trim()) return false;
  for (const m of text.matchAll(/@(\S+)/g)) {
    if (personForMention(m[0], [person])) return true;
  }
  return false;
}

/**
 * Whether a note is waiting on this person: assigned to them, or mentioning
 * them in the note or any reply.
 */
export function noteIsForPerson(note, person) {
  if (!person.trim()) return false;
  if (samePerson(note.assignee, person)) return true;
  if (textMentions(note.content, person)) return true;
  return noteReplies(note).some((r) => textMentions(r.content, person));
}

/**
 * Everyone the notes panel can offer to assign or mention: the people passed
 * in (the writer, collaborators online now, those invited) and everyone who
 * has already written, been assigned or resolved something in these notes.
 * One entry per person, first spelling wins, sorted.
 */
export function knownPeople(notes, extra) {
  const out = [];
  const add = (name) => {
    const n = (name ?? '').trim();
    if (n && !out.some((p) => samePerson(p, n))) out.push(n);
  };
  extra.forEach(add);
  for (const note of notes) {
    add(note.author);
    add(note.assignee);
    add(note.resolvedBy);
    for (const r of noteReplies(note)) add(r.author);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

// ── Merging collaborators' copies ───────────────────────────────────────────
//
// In a collaboration session each notes list travels as one value, so two
// people changing notes within the same round trip each send a whole list and
// one of them wins (services/collabSync). Merging puts the other's work back:
// the list that arrived is taken as it is, and whatever this copy has that the
// arrival lacks — a reply just posted, a note just added — is kept, unless it
// is missing because somebody deleted it.
//
// Telling "not seen yet" from "deleted" is what the merge context is for.
// Deletions made by this version are recorded as tombstones: ids kept by
// collabSync in a map of their own beside the notes rather than in them, so
// the notes look exactly as they always have to an older version, which
// never shows a deleted reply. An older version records no tombstone, so as a
// fallback an id that was in the last copy received from collaborators and is
// missing from this one counts as deleted too: whoever sent it had seen the
// item and took it out.

/** What the merge knows besides the two lists. */


/** Every note and reply id in a list, for `NoteMergeContext.lastRemote`. */
export function noteListIds(list) {
  const ids = new Set();
  for (const n of list) {
    ids.add(n.id);
    for (const r of noteReplies(n)) ids.add(r.id);
  }
  return ids;
}

/**
 * The notes and replies in `prev` that are gone from `next` — what was just
 * deleted here. A reply that went with its whole note is not listed: the
 * note's own id covers it.
 */
export function removedNoteIds(prev, next) {
  const nextById = new Map(next.map((n) => [n.id, n]));
  const out = [];
  for (const p of prev) {
    const n = nextById.get(p.id);
    if (!n) {
      out.push(p.id);
      continue;
    }
    if (n === p) continue;
    const kept = new Set(noteReplies(n).map((r) => r.id));
    for (const r of noteReplies(p)) if (!kept.has(r.id)) out.push(r.id);
  }
  return out;
}

/** The notes and replies in `next` that `prev` did not have. */
export function addedNoteIds(prev, next) {
  const had = noteListIds(prev);
  return [...noteListIds(next)].filter((id) => !had.has(id));
}

/** Whether an item this copy has and the arrival lacks is new rather than deleted. */
const keepLocalOnly = (id, ctx) =>
  !ctx.isDeleted(id) && !ctx.lastRemote?.has(id);

/** When a reply last changed, for choosing between two copies of it. */
const replyStamp = (r) => r.editedAt || r.createdAt || '';

/**
 * Replies from both copies, by id. Of two copies of one reply the later edit
 * wins, and on a tie the arrival, so both ends settle on the same text. A
 * reply only this copy has goes in among the others by when it was posted.
 */
function mergeReplyLists(
  local,
  remote,
  ctx,
) {
  const localById = new Map(local.map((r) => [r.id, r]));
  const remoteIds = new Set(remote.map((r) => r.id));
  const replies = [];
  for (const r of remote) {
    if (ctx.isDeleted(r.id)) continue;
    const mine = localById.get(r.id);
    replies.push(mine && replyStamp(mine) > replyStamp(r) ? mine : r);
  }
  let gained = false;
  for (const r of local) {
    if (remoteIds.has(r.id) || !keepLocalOnly(r.id, ctx)) continue;
    gained = true;
    const at = replies.findIndex((x) => (x.createdAt || '') > (r.createdAt || ''));
    if (at === -1) replies.push(r);
    else replies.splice(at, 0, r);
  }
  return { replies, gained };
}

/**
 * One note as both copies have it. Everything but the replies — the text, the
 * colour, the assignee, resolved or open — comes from the arrival, which is
 * what every collaborator received, so all of them end up agreeing. The one
 * exception: a reply the arrival had not seen reopens the note, as replying to
 * a resolved note always does, so a reply racing "Resolve" is not buried
 * under a resolved note.
 */
export function mergeNote(local, remote, ctx) {
  const remoteReplies = noteReplies(remote);
  const { replies, gained } = mergeReplyLists(noteReplies(local), remoteReplies, ctx);
  const sameReplies = replies.length === remoteReplies.length && replies.every((r, i) => r === remoteReplies[i]);
  const reopen = gained && isNoteResolved(remote) && !isNoteResolved(local);
  if (sameReplies && !reopen) return remote;
  const out = { ...remote };
  if (!sameReplies) out.replies = replies;
  if (reopen) {
    out.resolved = false;
    delete out.resolvedBy;
    delete out.resolvedAt;
  }
  return out;
}

/**
 * A notes list as it arrived from collaborators, merged with this copy (see
 * above). Notes keep the arrival's order; a note only this copy has goes at
 * the end. Returns the arrival itself when there is nothing to add to it or
 * take out, so the caller can tell whether its own copy needs sending back.
 */
export function mergeNoteLists(
  local,
  remote,
  ctx,
) {
  const localById = new Map(local.map((n) => [n.id, n]));
  const remoteIds = new Set(remote.map((n) => n.id));
  let changed = false;
  const out = [];
  for (const r of remote) {
    if (ctx.isDeleted(r.id)) {
      changed = true;
      continue;
    }
    const mine = localById.get(r.id);
    const merged = mine ? mergeNote(mine, r, ctx) : withoutDeletedReplies(r, ctx.isDeleted);
    if (merged !== r) changed = true;
    out.push(merged);
  }
  for (const n of local) {
    if (remoteIds.has(n.id) || !keepLocalOnly(n.id, ctx)) continue;
    changed = true;
    out.push(withoutDeletedReplies(n, ctx.isDeleted));
  }
  return changed ? out : (remote );
}

/** A note without its deleted replies; the same note when it has none. */
function withoutDeletedReplies(note, isDeleted) {
  const replies = noteReplies(note);
  const live = replies.filter((r) => !isDeleted(r.id));
  return live.length === replies.length ? note : { ...note, replies: live };
}

/** A list with every deleted note and reply taken out; the same list when there are none. */
export function withoutDeletedNotes(list, isDeleted) {
  let changed = false;
  const out = [];
  for (const n of list) {
    if (isDeleted(n.id)) {
      changed = true;
      continue;
    }
    const live = withoutDeletedReplies(n, isDeleted);
    if (live !== n) changed = true;
    out.push(live);
  }
  return changed ? out : (list );
}

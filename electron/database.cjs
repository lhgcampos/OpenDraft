const { DatabaseSync, constants, backup } = require('node:sqlite');

const databaseId = 'sqlite:opendraft.db';
const denied = new Set([
  constants.SQLITE_ATTACH,
  constants.SQLITE_DETACH,
  constants.SQLITE_TRANSACTION,
  constants.SQLITE_SAVEPOINT,
  constants.SQLITE_CREATE_VTABLE,
  constants.SQLITE_DROP_VTABLE,
]);

function authorize(action, first, second) {
  if (denied.has(action)) return constants.SQLITE_DENY;
  if (action === constants.SQLITE_PRAGMA &&
      first.toLowerCase() !== 'table_info' &&
      !(first.toLowerCase() === 'wal_checkpoint' && second?.toLowerCase() === 'truncate')) {
    return constants.SQLITE_DENY;
  }
  return constants.SQLITE_OK;
}

async function copyDatabase(source, destination) {
  // SQLite's backup API captures a consistent image including committed WAL
  // pages even if the previous OpenDraft instance is still running.
  const from = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
  try {
    await backup(from, destination);
  } finally {
    from.close();
  }
}

function registerDatabase(handle, filename) {
  let db;
  let migrated = false;
  let migration;

  function connection() {
    if (!db) {
      const next = new DatabaseSync(filename, { timeout: 5000, enableForeignKeyConstraints: true });
      try {
        next.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;');
        next.setAuthorizer(authorize);
        db = next;
      } catch (error) {
        next.close();
        throw error;
      }
    }
    return db;
  }

  function internal(statement) {
    const database = connection();
    database.setAuthorizer(null);
    try {
      database.exec(statement);
    } finally {
      database.setAuthorizer(authorize);
    }
  }

  function checkDatabase(id) {
    if (id !== databaseId) throw new Error('Unknown database');
  }

  function finish(commit) {
    const { window, release, onClose, onGone } = migration;
    try {
      internal(commit ? 'COMMIT' : 'ROLLBACK');
      migrated = commit;
    } catch (error) {
      if (commit) internal('ROLLBACK');
      throw error;
    } finally {
      window.removeListener('closed', onClose);
      if (!window.isDestroyed()) window.webContents.removeListener('render-process-gone', onGone);
      migration = undefined;
      release();
    }
  }

  handle('db:load', (_window, { path }) => {
    checkDatabase(path);
    connection();
  });

  handle('db:beginMigration', async (window, { path }) => {
    checkDatabase(path);
    while (migration) await migration.done;
    if (migrated) return false;
    if (window.isDestroyed()) throw new Error('Migration window closed');
    internal('BEGIN IMMEDIATE');
    let release;
    const done = new Promise(resolve => { release = resolve; });
    const onClose = () => finish(false);
    const onGone = () => finish(false);
    migration = { window, done, release, onClose, onGone };
    window.once('closed', onClose);
    window.webContents.once('render-process-gone', onGone);
    return true;
  });

  handle('db:finishMigration', (window, { path, commit }) => {
    checkDatabase(path);
    if (migration?.window !== window || typeof commit !== 'boolean') throw new Error('Invalid migration');
    finish(commit);
  });

  function query(window, { path, query: sql, bindValues = [] }, read, inBatch = false) {
    checkDatabase(path);
    if (migration && migration.window !== window) throw new Error('Database is upgrading');
    if (typeof sql !== 'string' || !Array.isArray(bindValues)) throw new Error('Invalid SQLite statement');
    if (!read && /^\s*VACUUM\s*;?\s*$/i.test(sql)) {
      if (migration || inBatch) throw new Error('VACUUM needs a standalone operation');
      // Fixed SQL under our control. SQLite implements VACUUM via an internal ATTACH.
      internal('VACUUM');
      return { rowsAffected: 0, lastInsertId: 0 };
    }

    const statement = connection().prepare(sql);
    if (sql.slice(statement.sourceSQL.length).trim()) throw new Error('Expected a single SQLite statement');
    statement.setAllowUnknownNamedParameters(true);
    const values = Object.fromEntries(bindValues.map((value, index) => {
      const bound = typeof value === 'boolean' ? Number(value) : value ?? null;
      return [`$${index + 1}`, bound];
    }));
    if (read) return statement.all(values);
    const { changes, lastInsertRowid } = statement.run(values);
    return { rowsAffected: Number(changes), lastInsertId: Number(lastInsertRowid) };
  }

  handle('db:execute', (window, args) => query(window, args, false));
  handle('db:select', (window, args) => query(window, args, true));
  handle('db:batch', (window, { path, statements }) => {
    checkDatabase(path);
    if (migration) throw new Error('Database is upgrading');
    if (!Array.isArray(statements)) throw new Error('Invalid SQLite transaction');
    internal('BEGIN IMMEDIATE');
    try {
      for (const [sql, bindValues, expectedRows] of statements) {
        const result = query(window, { path, query: sql, bindValues }, false, true);
        if (expectedRows !== undefined && result.rowsAffected !== expectedRows) {
          throw new Error('SQLite write verification failed');
        }
      }
      internal('COMMIT');
    } catch (error) {
      if (connection().isTransaction) internal('ROLLBACK');
      throw error;
    }
  });

  return () => {
    if (migration) finish(false);
    db?.close();
    db = undefined;
  };
}

module.exports = { copyDatabase, registerDatabase };

let database;

function openDatabase() {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('opendraft-offline-cloud', 1);
    request.onupgradeneeded = () => {
      const scripts = request.result.createObjectStore('scripts', { keyPath: ['scope', 'projectId', 'scriptId'] });
      scripts.createIndex('queue', ['scope', 'state']);
      request.result.createObjectStore('catalog');
    };
    request.onsuccess = () => {
      const connection = request.result;
      const opened = database;
      const reset = () => { if (database === opened) database = undefined; };
      connection.onclose = reset;
      connection.onversionchange = () => {
        connection.close();
        reset();
      };
      resolve(connection);
    };
    request.onerror = () => reject(request.error);
  }).catch(error => {
    database = undefined;
    throw error;
  });
}

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completed(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Offline storage transaction aborted'));
  });
}

export async function readOfflineScript(key) {
  const db = await openDatabase();
  return result(db.transaction('scripts').objectStore('scripts').get(key));
}

export async function editOfflineScript(
  key,
  change,
) {
  const db = await openDatabase();
  const transaction = db.transaction('scripts', 'readwrite', { durability: 'strict' });
  const done = completed(transaction);
  const table = transaction.objectStore('scripts');
  const request = table.get(key);
  let row;
  let error;
  request.onsuccess = () => {
    // Keep the write in the original transaction's callback. Safari can
    // close the transaction as soon as the callback returns.
    try {
      row = change(request.result);
      if (row === undefined && request.result !== undefined) table.delete(key);
      if (row !== undefined && row !== request.result) table.put(row);
    } catch (cause) {
      error = cause;
      transaction.abort();
    }
  };
  await done.catch(cause => { throw error ?? cause; });
  return row;
}

export async function pendingOfflineScripts(scope) {
  const db = await openDatabase();
  return result(db.transaction('scripts').objectStore('scripts').index('queue').getAll([scope, 'pending']));
}

export async function unresolvedOfflineScripts(scope) {
  const db = await openDatabase();
  const index = db.transaction('scripts').objectStore('scripts').index('queue');
  const keys = await Promise.all(['pending', 'conflict', 'problem'].map(state => result(index.getAllKeys([scope, state]))));
  return keys.flat() ;
}

export async function readOfflineCatalog(scope, key) {
  const db = await openDatabase();
  return result(db.transaction('catalog').objectStore('catalog').get([scope, key]));
}

export async function cacheOfflineCatalog(scope, key, value, isCurrent) {
  const db = await openDatabase();
  if (!isCurrent()) return;
  const transaction = db.transaction('catalog', 'readwrite');
  const done = completed(transaction);
  transaction.objectStore('catalog').put(value, [scope, key]);
  return done;
}

function scopeRange(prefix) {
  return IDBKeyRange.bound(prefix, [...prefix, []]);
}

export async function removeOfflineScripts(scope, projectId, scriptId) {
  const db = await openDatabase();
  const transaction = db.transaction(['scripts', 'catalog'], 'readwrite', { durability: 'strict' });
  const done = completed(transaction);
  transaction.objectStore('scripts').delete(scriptId ? [scope, projectId, scriptId] : scopeRange([scope, projectId]));
  const catalog = transaction.objectStore('catalog');
  const removeFromList = (key, id) => {
    const request = catalog.get([scope, key]);
    request.onsuccess = () => {
      if (Array.isArray(request.result)) catalog.put(request.result.filter(item => item.id !== id), [scope, key]);
    };
  };
  if (scriptId) {
    removeFromList(`scripts:${projectId}:false`, scriptId);
    removeFromList(`scripts:${projectId}:true`, scriptId);
  } else {
    removeFromList('projects', projectId);
    catalog.delete([scope, `project:${projectId}`]);
    catalog.delete([scope, `scripts:${projectId}:false`]);
    catalog.delete([scope, `scripts:${projectId}:true`]);
  }
  return done;
}

/** Drop downloads and the catalogue on sign-out. Keep the upload queue. */
export async function clearSyncedOfflineData(scope) {
  const db = await openDatabase();
  const transaction = db.transaction(['scripts', 'catalog'], 'readwrite', { durability: 'strict' });
  const done = completed(transaction);
  transaction.objectStore('catalog').delete(scopeRange([scope]));
  const request = transaction.objectStore('scripts').openCursor(scopeRange([scope]));
  let retained = false;
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    if (cursor.value.state === 'synced') cursor.delete();
    else retained = true;
    cursor.continue();
  };
  await done;
  return retained;
}

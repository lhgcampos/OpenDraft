const filesInvokeChannels = Object.freeze([
  'path:libraryDirectory', 'path:documentsDirectory', 'path:join',
  'dialog:open', 'dialog:save', 'dialog:confirm',
  'libraryFile:exists', 'libraryFile:createDirectory', 'libraryFile:remove',
  'libraryFile:read', 'libraryFile:readText', 'libraryFile:write', 'libraryFile:writeText',
  'document:read', 'document:readText', 'document:write', 'document:writeText',
  'document:sameFile', 'document:stat', 'document:delete', 'document:rename',
  'document:reveal', 'document:openPrintFile',
  'directory:ensure', 'directory:probe', 'directory:list',
  'sourceBackup:list', 'sourceBackup:read',
]);

function createFilesBridge({ safeInvoke }) {
  return {
    getLibraryDirectory: () => safeInvoke('path:libraryDirectory'),
    getDocumentsDirectory: () => safeInvoke('path:documentsDirectory'),
    joinFilePath: payload => safeInvoke('path:join', payload),
    openFileDialog: payload => safeInvoke('dialog:open', payload),
    saveFileDialog: payload => safeInvoke('dialog:save', payload),
    confirmDialog: payload => safeInvoke('dialog:confirm', payload),
    libraryFileExists: payload => safeInvoke('libraryFile:exists', payload),
    createLibraryDirectory: payload => safeInvoke('libraryFile:createDirectory', payload),
    removeLibraryFile: payload => safeInvoke('libraryFile:remove', payload),
    readLibraryFile: payload => safeInvoke('libraryFile:read', payload),
    readLibraryText: payload => safeInvoke('libraryFile:readText', payload),
    writeLibraryFile: payload => safeInvoke('libraryFile:write', payload),
    writeLibraryText: payload => safeInvoke('libraryFile:writeText', payload),
    readDocument: payload => safeInvoke('document:read', payload),
    readDocumentText: payload => safeInvoke('document:readText', payload),
    writeDocument: payload => safeInvoke('document:write', payload),
    writeDocumentText: payload => safeInvoke('document:writeText', payload),
    isSameDocumentFile: payload => safeInvoke('document:sameFile', payload),
    statDocumentPath: payload => safeInvoke('document:stat', payload),
    ensureDocumentDirectory: payload => safeInvoke('directory:ensure', payload),
    probeDocumentDirectory: payload => safeInvoke('directory:probe', payload),
    listDocumentDirectory: payload => safeInvoke('directory:list', payload),
    deleteDocumentFile: payload => safeInvoke('document:delete', payload),
    renameDocumentPath: payload => safeInvoke('document:rename', payload),
    revealDocumentPath: payload => safeInvoke('document:reveal', payload),
    openPrintFile: payload => safeInvoke('document:openPrintFile', payload),
    listSourceBackups: () => safeInvoke('sourceBackup:list'),
    readSourceBackup: payload => safeInvoke('sourceBackup:read', payload),
  };
}

module.exports = { filesInvokeChannels, createFilesBridge };

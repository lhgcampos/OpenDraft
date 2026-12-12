const operations = [
  'ping', 'projectList', 'projectCreate', 'projectRead', 'projectUpdate', 'projectDelete', 'projectReorder',
  'scriptList', 'scriptRead', 'scriptCreate', 'scriptSave', 'scriptDelete', 'scriptReorder', 'scriptDuplicate',
  'versionCreate', 'versionList', 'versionScripts', 'versionRestore', 'versionDelete',
  'assetCatalog', 'assetList', 'assetRead', 'assetRecord', 'assetTags', 'assetRemove',
  'locationRead', 'locationWrite', 'locationScripts',
  'linkList', 'linkRecord', 'linkDelete', 'folderIgnores', 'folderIgnoreUpdate',
  'templateList', 'templateRecord', 'templateDelete',
  'syncBinding', 'syncBindings', 'syncEnable', 'syncDisable', 'syncPublished', 'syncRestart',
  'syncScriptBases', 'syncScriptBaseContent', 'syncRememberScriptBase', 'syncRememberTitle',
  'syncNoteUpload', 'syncTombstoneScript', 'syncForgetScript', 'syncReadDeviceContent',
  'syncPullDeviceContent', 'syncProjectBases', 'syncRememberProjectBases',
  'syncAttempts', 'syncWriteAttempt', 'syncClearAttempt',
];

const libraryInvokeChannels = operations.map(name => 'library:' + name);

function createLibraryBridge({ safeInvoke }) {
  return Object.fromEntries(operations.map(name => [
    'library' + name[0].toUpperCase() + name.slice(1),
    (payload = {}) => safeInvoke('library:' + name, payload),
  ]));
}

module.exports = { createLibraryBridge, libraryInvokeChannels };

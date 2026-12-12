; Add OpenDraft to Open With for external formats. Their existing defaults
; belong to the user or original editor.
!macro OpenDraftRegisterAlternate EXT DESCRIPTION
  WriteRegStr SHCTX "Software\Classes\OpenDraft.Alternate.${EXT}" "" "${DESCRIPTION}"
  WriteRegStr SHCTX "Software\Classes\OpenDraft.Alternate.${EXT}\DefaultIcon" "" '$INSTDIR\${APP_EXECUTABLE_FILENAME},0'
  WriteRegStr SHCTX "Software\Classes\OpenDraft.Alternate.${EXT}\shell\open\command" "" '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "OpenDraft.Alternate.${EXT}" ""
!macroend

!macro OpenDraftUnregisterAlternate EXT
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "OpenDraft.Alternate.${EXT}"
  DeleteRegKey SHCTX "Software\Classes\OpenDraft.Alternate.${EXT}"
!macroend

!macro customInstall
  !insertmacro OpenDraftRegisterAlternate fdx "Final Draft Screenplay"
  !insertmacro OpenDraftRegisterAlternate fountain "Fountain Screenplay"
  !insertmacro OpenDraftRegisterAlternate fadein "Fade In Screenplay"
  !insertmacro OpenDraftRegisterAlternate highland "Highland Screenplay"
  !insertmacro OpenDraftRegisterAlternate wdz "WriterDuet Screenplay"
  !insertmacro OpenDraftRegisterAlternate celtx "Celtx Project"
  !insertmacro OpenDraftRegisterAlternate osf "Open Screenplay Format"
!macroend

!macro customUnInstall
  !insertmacro OpenDraftUnregisterAlternate fdx
  !insertmacro OpenDraftUnregisterAlternate fountain
  !insertmacro OpenDraftUnregisterAlternate fadein
  !insertmacro OpenDraftUnregisterAlternate highland
  !insertmacro OpenDraftUnregisterAlternate wdz
  !insertmacro OpenDraftUnregisterAlternate celtx
  !insertmacro OpenDraftUnregisterAlternate osf
!macroend

; Remove only the exact command owned by this installation.
!macro NSIS_HOOK_PREUNINSTALL
  ; Preserve opt-in state when the updater replaces this installation in place.
  Push $0
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/UPDATE" $0
  ${Unless} ${Errors}
    Pop $0
    Goto naiwaKeepRegistration
  ${EndUnless}
  ClearErrors
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "NaiwaGlory"
  StrCmpS $0 '"$INSTDIR\naiwa-modern.exe"' 0 +2
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "NaiwaGlory"
  Pop $0
  naiwaKeepRegistration:
!macroend

; Tauri's COM update may leave an AppID-only link on a redirected desktop.
; Build and validate locally, then copy without replacing an existing shortcut.
!macro NSIS_HOOK_PREFINISHPAGE
  Var NaiwaDeferredLinks
  Function NaiwaDesktopLink
    ${If} $NoShortcutMode = 1
    ${OrIf} $UpdateMode = 1
      Return
    ${EndIf}
    InitPluginsDir
    CreateShortcut "$PLUGINSDIR\naiwa.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro SetLnkAppUserModelId "$PLUGINSDIR\naiwa.lnk"
    !insertmacro IsShortcutTarget "$PLUGINSDIR\naiwa.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $ShortcutTargetMatches
    ${If} $ShortcutTargetMatches = 1
      System::Call 'kernel32::CopyFileW(w "$PLUGINSDIR\naiwa.lnk", w "$DESKTOP\${PRODUCTNAME}.lnk", i 1) i.r0'
      ${If} $0 = 1
        Return
      ${EndIf}
    ${EndIf}
    DetailPrint "Desktop shortcut not created. Existing files are preserved."
  FunctionEnd
  !undef MUI_FINISHPAGE_SHOWREADME_FUNCTION
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION NaiwaDesktopLink
!macroend

; Passive and silent installs skip the finish page. Defer both shortcuts
; together, then call Tauri's normal Start Menu function once links are enabled.
; Leave /NS, updates and legacy WiX migrations on their original paths.
!macro NSIS_HOOK_PREINSTALL
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    ${If} $NoShortcutMode != 1
    ${AndIf} $UpdateMode != 1
    ${AndIf} $WixUninstallKey == ""
      StrCpy $NaiwaDeferredLinks 1
      StrCpy $NoShortcutMode 1
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $NaiwaDeferredLinks = 1
    StrCpy $NoShortcutMode 0
    ${If} $ShortcutMigrated != 1
      Call CreateOrUpdateStartMenuShortcut
    ${EndIf}
    Call NaiwaDesktopLink
  ${EndIf}
!macroend

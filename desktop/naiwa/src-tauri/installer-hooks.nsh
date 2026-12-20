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

; The Tauri checkbox only handles the bundle-ID folders. Never recursively
; remove the shared legacy profile, browser state, models or unknown files.
!macro NaiwaRemoveKnownFiles
  Push $0
  Push $1
  StrCpy $1 "$LOCALAPPDATA\NaiwaModern"
  System::Call 'kernel32::GetFileAttributesW(w r1) i.r0'
  IntCmp $0 -1 naiwaClearDone
  IntOp $0 $0 & 0x410
  IntCmp $0 0x10 naiwaClearHistory naiwaClearBlocked naiwaClearBlocked
  naiwaClearHistory:
    ClearErrors
    Delete "$1\history-v1.sqlite3"
    IfErrors naiwaClearBlocked
    Delete "$1\history-v1.sqlite3-wal"
    Delete "$1\history-v1.sqlite3-shm"
    Delete "$1\history-v1.sqlite3-journal"
    Delete "$1\appearance-v1.json"
    Delete "$1\shortcuts-v1.json"
    Delete "$1\window-policy-v1.json"
    IfErrors naiwaClearBlocked
    StrCpy $1 "$1\personalization"
    System::Call 'kernel32::GetFileAttributesW(w r1) i.r0'
    IntCmp $0 -1 naiwaClearDone
    IntOp $0 $0 & 0x410
    IntCmp $0 0x10 naiwaClearAvatar naiwaClearBlocked naiwaClearBlocked
  naiwaClearAvatar:
    Delete "$1\user-avatar.png"
    IfErrors naiwaClearBlocked naiwaClearDone
  naiwaClearBlocked:
    MessageBox MB_OK|MB_ICONEXCLAMATION "部分本机数据无法安全清除，可能有文件正在使用或目录是链接。请在退出所有版本后核对。" /SD IDOK
  naiwaClearDone:
    Pop $1
    Pop $0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
  ${AndIf} $PassiveMode <> 1
  ${AndIfNot} ${Silent}
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "还要永久删除新版助手的聊天记录、窗口与外观设置、快捷键和头像吗？此操作无法撤销。选择“否”保留这些数据。$\r$\n$\r$\n共享的 AI 设置、密钥、离线模型和独立浏览器资料会保留。请参阅使用说明。" /SD IDNO IDNO naiwaRetain
    !insertmacro NaiwaRemoveKnownFiles
    naiwaRetain:
  ${EndIf}
!macroend

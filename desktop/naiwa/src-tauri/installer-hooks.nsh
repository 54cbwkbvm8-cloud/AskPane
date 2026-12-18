; Remove only the exact command owned by this installation.
!macro NSIS_HOOK_PREUNINSTALL
  Push $0
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "NaiwaGlory"
  StrCmpS $0 '"$INSTDIR\naiwa-modern.exe"' 0 +2
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "NaiwaGlory"
  Pop $0
!macroend

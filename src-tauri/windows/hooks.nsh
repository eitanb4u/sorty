; Extra steps for the Sorty installer (NSIS).

!macro NSIS_HOOK_POSTUNINSTALL
  ; The standard uninstaller already removes Sorty's "Start with Windows"
  ; entry from the Run key. Windows also keeps an on/off flag for it under
  ; StartupApproved; remove that too so nothing is left behind.
  ; Skipped during updates, so Start with Windows keeps working.
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Sorty"
  ${EndIf}
!macroend

; Instalador de Windows de la app de escritorio, armado desde Linux sin wine.
; Empaqueta la carpeta win-unpacked (salida de electron-builder --dir) que se pasa en -DSRC.
; Lo usa scripts/armar-instalador.mjs, que también escribe latest.yml para la actualización
; automática (electron-updater corre este mismo instalador con /S --updated --force-run).
Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef APPNAME
  !define APPNAME "Genesis Campus"
!endif
!ifndef EXENAME
  !define EXENAME "Genesis Campus.exe"
!endif
!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!ifndef SRC
  !define SRC "..\release\win-unpacked"
!endif
!ifndef OUTFILE
  !define OUTFILE "..\release\Genesis-Campus-Setup-${VERSION}.exe"
!endif
!ifndef REGKEY
  !define REGKEY "GenesisCampusDesktop"
!endif
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${REGKEY}"

Name "${APPNAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${APPNAME}"
InstallDirRegKey HKCU "Software\${REGKEY}" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "Genesis"
VIAddVersionKey "FileDescription" "Instalador de ${APPNAME}"
VIAddVersionKey "LegalCopyright" "Genesis"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXENAME}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

; Si la app está abierta, esperá a que se cierre (en una actualización la app ya se está cerrando).
Function CerrarApp
  StrCpy $0 0
  loop:
    nsExec::ExecToStack 'cmd /c tasklist /FI "IMAGENAME eq ${EXENAME}" /NH | find /I "${EXENAME}"'
    Pop $1
    StrCmp $1 "0" 0 listo
    IntOp $0 $0 + 1
    IntCmp $0 20 forzar
    Sleep 500
    Goto loop
  forzar:
    nsExec::Exec 'taskkill /F /IM "${EXENAME}"'
    Sleep 800
  listo:
FunctionEnd

Section "Instalar"
  Call CerrarApp
  SetOutPath "$INSTDIR"
  ; Una actualización reemplaza todo: se borra lo viejo menos la carpeta de datos (que no está acá).
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  File /r "${SRC}\*.*"
  File "icon.ico"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\icon.ico"
  IfSilent +2
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\${REGKEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "Genesis"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" "$\"$INSTDIR\Desinstalar.exe$\""
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

; Después de una actualización silenciosa, la app vuelve a abrir sola.
Function .onInstSuccess
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--force-run" $R1
  IfErrors 0 abrir
  IfSilent 0 fin
  ${GetOptions} $R0 "--updated" $R1
  IfErrors fin abrir
  abrir:
    Exec '"$INSTDIR\${EXENAME}"'
  fin:
FunctionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\${REGKEY}"
SectionEnd

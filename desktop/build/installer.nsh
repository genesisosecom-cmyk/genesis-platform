; Windows guarda el nombre de cada .exe la primera vez que lo ve y no lo vuelve a leer: quien tuvo una de las
; primeras versiones de prueba seguía viendo "Electron" en la barra de tareas aunque el .exe ya dijera Genesis.
; Cada instalación o actualización borra ese nombre guardado (solo el de esta app) y Windows lo lee de nuevo.
!macro customInstall
  DeleteRegValue HKCU "Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache" "$INSTDIR\${APP_EXECUTABLE_FILENAME}.FriendlyAppName"
  DeleteRegValue HKCU "Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache" "$INSTDIR\${APP_EXECUTABLE_FILENAME}.ApplicationCompany"
!macroend

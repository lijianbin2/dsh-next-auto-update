' Start DSH NEXT without showing its window.
'
' The desktop app has no silent-start flag, so the hidden launcher starts it and
' then hides the main window through user32, leaving the tray icon in place. Run
' from the Run key as `wscript.exe "<this file>"`, which shows no console window.
'
' Set by the plugin's start-at-sign-in switch; see scripts/start-silent.ps1.

Option Explicit

Dim shell, scriptPath, fileSystem, here, command

Set shell = CreateObject("WScript.Shell")
Set fileSystem = CreateObject("Scripting.FileSystemObject")

here = fileSystem.GetParentFolderName(WScript.ScriptFullName)
scriptPath = fileSystem.BuildPath(here, "start-silent.ps1")

If Not fileSystem.FileExists(scriptPath) Then
  WScript.Quit 1
End If

command = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass" _
  & " -File """ & scriptPath & """"

' 0 hides the console window; False means do not wait for powershell.
shell.Run command, 0, False

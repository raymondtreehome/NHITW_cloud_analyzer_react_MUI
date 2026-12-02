@echo off
rem Chrome Native Messaging launcher for nhitw-report-writer.ps1
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0nhitw-report-writer.ps1" %*

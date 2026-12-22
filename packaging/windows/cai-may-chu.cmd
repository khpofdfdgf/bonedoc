@echo off
rem Chay boi IExpress: cai may chu Bonedoc (kich ban tu xin quyen quan tri).
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0cai-may-chu.ps1"
exit /b %errorlevel%

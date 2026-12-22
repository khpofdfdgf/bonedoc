@echo off
rem Chay boi IExpress: cai app khach Bonedoc (khong can quyen quan tri).
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0cai-may-khach.ps1"
exit /b %errorlevel%

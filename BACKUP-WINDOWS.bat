@echo off
chcp 65001 >nul
rem Clique duas vezes para salvar uma copia do banco de dados na pasta backups.
if not exist "%~dp0instalacao\backup-windows.ps1" (
  echo Extraia o arquivo .zip antes de usar este atalho.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalacao\backup-windows.ps1"

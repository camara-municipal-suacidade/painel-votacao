@echo off
rem Clique duas vezes para salvar uma copia do banco de dados na pasta backups.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalacao\backup-windows.ps1"

@echo off
rem Clique duas vezes neste arquivo para instalar o Plenario digital no Windows.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0instalacao\instalar-windows.ps1\"'"

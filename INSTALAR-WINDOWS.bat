@echo off
chcp 65001 >nul
rem Clique duas vezes neste arquivo para instalar o Plenario digital no Windows.
if not exist "%~dp0instalacao\instalar-windows.ps1" (
  echo.
  echo  ATENCAO: o arquivo .zip ainda nao foi extraido.
  echo.
  echo  1. Feche esta janela e o WinRAR.
  echo  2. Clique com o botao direito no arquivo plenario-digital-v*.zip
  echo     e escolha "Extrair tudo" ou "Extrair aqui".
  echo  3. Abra a pasta plenario-digital extraida e de dois cliques
  echo     em INSTALAR-WINDOWS.bat novamente.
  echo.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0instalacao\instalar-windows.ps1\"'"

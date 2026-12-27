@echo off
cd /d "%~dp0"
if not exist node_modules (
  call npm install
)

echo [1/3] Obfuscate...
call node src\sencenasulobf.js src\uwu.js uwu.obf.js
if errorlevel 1 (
  echo Obfuscate hatasi
  pause
  exit /b 1
)

echo [2/3] Eski dist temizleniyor...
if exist dist rmdir /s /q dist

echo [3/3] Build...
call npx electron-builder --win
if errorlevel 1 (
  echo Build hatasi
  pause
  exit /b 1
)

echo.
echo Cikti: dist\Roowii.exe
for %%F in (dist\Roowii.exe) do echo Boyut: %%~zF bayt
echo SHA256:
certutil -hashfile "dist\Roowii.exe" SHA256 | findstr /v "hash"
pause

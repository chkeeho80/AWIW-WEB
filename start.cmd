@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 or newer is required. Install Node.js and try again.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 (
  echo Node.js 24 or newer is required.
  pause
  exit /b 1
)
node --input-type=module -e "await import('@noble/hashes/blake3.js'); const sharp=(await import('sharp')).default; if (!sharp.versions.vips) process.exit(1)" >nul 2>nul
if errorlevel 1 (
  echo Installing AWIW dependencies...
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node server.mjs
if errorlevel 1 pause
endlocal

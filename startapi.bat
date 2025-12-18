@echo off
SETLOCAL ENABLEEXTENSIONS
title Translate Backend Starter (--env-file, no delayed expansion)

REM =========================================
REM 0) check .env settings
REM =========================================
if not exist "%cd%\.env.example" (
  echo.
  echo [ERROR] setting file .env.example not found, any key to exit.
  echo.
  pause
  exit
)

REM =========================================
REM 1) Basic settings (you can override)
REM =========================================
if "%PORT%"=="" set PORT=8083
if "%NODE_ENV%"=="" set NODE_ENV=development

echo.
echo [INFO] Starting backend (PORT=%PORT%, NODE_ENV=%NODE_ENV%)
echo.

REM =========================================
REM 2) Check Node.js; try to install via winget if missing
REM =========================================
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo [WARN] Node.js not found.
  call :install_node
)

where winget >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo [WARN] winget is not available.
  echo [ACTION] Opening Node.js download page. Please install LTS, then run this file again.
  echo https://nodejs.org/en/download
  pause
  exit /b 1
)

where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo [INFO] Installing Node.js LTS via winget ^(silent^)...
  winget install OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements

  echo.
  echo ============================================================
  echo  Node.js has been installed successfully.
  echo ------------------------------------------------------------
  echo.
  echo  Please close this window and run this file again so that
  echo  PATH changes take effect. Opening a new Command Prompt is enough.
  echo.
  echo  If you see this message repeatedly after multiple attempts,
  echo  please install Node.js manually from the official site:
  echo.
  echo    https://nodejs.org/en/download
  echo.
  echo  and then run this file again.
  echo.
  pause
  exit /b 1
)

REM =========================================
REM 3) Require Node ^>= 20.6.0 (for --env-file)
REM =========================================
for /f "tokens=1 delims=v" %%v in ('node -v') do set NODE_VER_STR=%%v
for /f "tokens=1-3 delims=." %%a in ("%NODE_VER_STR%") do (
  set NODE_MAJ=%%a
  set NODE_MIN=%%b
  set NODE_PAT=%%c
)

REM If major ^>= 21, OK. If major == 20 and minor ^>= 6, OK. Otherwise fail.
set _OK=0
if %NODE_MAJ% GEQ 21 set _OK=1
if %NODE_MAJ% EQU 20 if %NODE_MIN% GEQ 6 set _OK=1


if %_OK% EQU 0 (
  echo [ERROR] Detected Node v%NODE_MAJ%.%NODE_MIN%.%NODE_PAT%. --env-file requires ^>= 20.6.0.
  echo        Please upgrade Node ^(winget upgrade OpenJS.NodeJS.LTS^) and run again.
  pause
  exit /b 1
)

REM =========================================
REM 4) Guard: require package.json in current folder
REM =========================================
if not exist "package.json" (
  echo [ERROR] package.json not found in this folder.
  echo This does not look like a Node.js project yet.
  echo Please create a package.json first, then run this script again.
  echo
  echo Quick options:
  echo   [1] Initialize a new project:
  echo      npm init -y
  echo
  echo   [2] Or copy your existing project files ^(including package.json^) here.
  echo
  pause
  exit /b 1
)

REM =========================================
REM 5) Install dependencies (first run or missing node_modules)
REM =========================================
if not exist node_modules (
  echo [INFO] Installing dependencies...
  if exist package-lock.json (
    call npm ci
  ) else (
    call npm install
  )
)
REM Ensure required packages exist
call npm ls express >nul 2>nul || call npm install express
call npm ls cors >nul 2>nul || call npm install cors
call npm ls dotenv >nul 2>nul || call npm install dotenv
call npm ls @google/genai >nul 2>nul || call npm install @google/genai
call npm ls openai >nul 2>nul || call npm install openai

REM =========================================
REM 6) Check .env and required keys
REM =========================================
if not exist ".env" (
  echo [WARN] .env not found.
  if exist ".env.example" (
    echo [INFO] Copy .env.example to .env ...
    copy /Y ".env.example" ".env" >nul
  ) else (
    echo [ACTION] Creating a blank .env. Please edit it with real keys.
    echo GEMINI_API_KEY=>> .env
    echo VALID_API_KEY=>> .env
  )
)

REM Must have at least one character after '='
findstr /R /C:"^VALID_API_KEY=." ".env" >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [ERROR] .env is missing VALID_API_KEY or it is empty.
  echo         Please open .env and set: VALID_API_KEY=your_private_client_key
  echo.
  pause
  exit /b 1
)

REM =========================================
REM 7) Launch server with --env-file
REM =========================================
echo [INFO] Launching server with .env...
echo.
node --env-file=.env index.js

echo.
echo [INFO] Server stopped.
echo.
pause
endlocal
exit


:install_node
echo.
echo ============================================================
echo  Node.js is not installed on this system.
echo ------------------------------------------------------------
echo.
echo  This program requires Node.js to run.
echo  You can choose to:
echo    [1] Install Node.js LTS automatically from Microsoft Store
echo        via winget [official and safe source], or
echo.
echo    [2] Install manually from https://nodejs.org/en/download
echo        and then re-run this file after installation.
echo.
echo ============================================================
echo.
choice /C YN /N /M "Press [Y] to install automatically, or [N] to cancel and install manually: "

if errorlevel 2 (
  echo.
  echo [CANCELLED] User chose manual installation.
  echo Please download and install Node.js manually from the official website:
  echo https://nodejs.org/en/download
  pause
  exit
)

echo.
echo [INFO] Proceeding with automatic installation via winget...
goto :eof
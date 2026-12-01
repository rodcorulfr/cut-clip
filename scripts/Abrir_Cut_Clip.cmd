@echo off
setlocal
cd /d "%~dp0.."
set "CUT_CLIP_NODE=%CD%\.runtime\node.exe"
if exist "%CUT_CLIP_NODE%" goto check_node
set "CUT_CLIP_NODE=%ProgramFiles%\nodejs\node.exe"
if exist "%CUT_CLIP_NODE%" goto check_node
set "CUT_CLIP_NODE=node.exe"
:check_node
"%CUT_CLIP_NODE%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
    echo Instale o Node.js 24 LTS em https://nodejs.org/ e tente novamente.
    pause
    exit /b 1
)
"%CUT_CLIP_NODE%" "%CD%\src\server.cjs" --open
if errorlevel 1 pause

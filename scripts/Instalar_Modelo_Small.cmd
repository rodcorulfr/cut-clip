@echo off
setlocal
cd /d "%~dp0.."
set "CUT_CLIP_NODE=%CD%\.runtime\node.exe"
if not exist "%CUT_CLIP_NODE%" set "CUT_CLIP_NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%CUT_CLIP_NODE%" set "CUT_CLIP_NODE=node.exe"
"%CUT_CLIP_NODE%" "%~dp0configurar-captura.cjs" --modelo-small
if errorlevel 1 (
    echo A instalacao precisa de atencao. Consulte a mensagem acima.
    pause
    exit /b 1
)
echo Modelo small instalado. Reinicie o Cut Clip para usar.
pause

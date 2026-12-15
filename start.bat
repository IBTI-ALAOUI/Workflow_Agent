@echo off
setlocal
cd /d "%~dp0"

where docker >nul 2>nul
if errorlevel 1 (
  echo Docker Desktop is not installed or is not available in PATH.
  exit /b 1
)

if not exist .env (
  echo Missing .env file. Copy .env.example to .env and fill in the required secrets first.
  exit /b 1
)

docker compose up --build -d
if errorlevel 1 exit /b %errorlevel%

docker compose ps
echo.
echo Frontend: http://localhost:5173
echo Backend:  http://localhost:3001/health
echo ML API:   http://localhost:8001/health

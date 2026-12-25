@echo off
setlocal
powershell -NoProfile -Command "$port = 3845; $cfg = Join-Path '%~dp0' 'data\config.json'; if (Test-Path $cfg) { try { $j = Get-Content $cfg -Raw | ConvertFrom-Json; if ($j.port) { $port = [int]$j.port } } catch {} }; $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue; if ($conns) { $pids = $conns.OwningProcess | Select-Object -Unique; $stopped = 0; foreach ($p in $pids) { $proc = Get-Process -Id $p -ErrorAction SilentlyContinue; if ($proc -and ($proc.ProcessName -match 'node|electron')) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue; $stopped++ } }; if ($stopped -gt 0) { Write-Host \"MuseWall background server stopped (port $port).\" } else { Write-Host \"Port $port is used by a non-MuseWall process.\" } } else { Write-Host \"MuseWall server is not running (port $port).\" }"
timeout /t 2 /nobreak >nul
exit /b 0

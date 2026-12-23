@echo off
setlocal
powershell -NoProfile -Command "$conns = Get-NetTCPConnection -LocalPort 3845 -State Listen -ErrorAction SilentlyContinue; if ($conns) { $pids = $conns.OwningProcess | Select-Object -Unique; foreach ($p in $pids) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }; Write-Host 'MuseWall background server stopped.' } else { Write-Host 'MuseWall server is not running.' }"
timeout /t 2 /nobreak >nul
exit /b 0

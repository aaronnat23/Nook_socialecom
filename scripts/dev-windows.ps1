# Starts the local database, API and website on Windows. Close the two new windows to stop them.
$root = Split-Path -Parent $PSScriptRoot
$pg = Join-Path $root '.local\pgbin\package\native\bin\pg_ctl.exe'
if (-not (Test-Path $pg)) { $pg = (Get-Command pg_ctl -ErrorAction Stop).Source }
& $pg -D "$root\.local\postgres" status | Out-Null
if ($LASTEXITCODE -ne 0) {
  & $pg -D "$root\.local\postgres" -l "$root\.local\postgres.log" -o '-p 55432 -h 127.0.0.1' -w start
}
Start-Process powershell -WorkingDirectory "$root\apps\api" -ArgumentList '-NoExit', '-Command', '..\..\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --reload'
Start-Process powershell -WorkingDirectory $root -ArgumentList '-NoExit', '-Command', 'pnpm dev:web'
Write-Host 'Nook is starting at http://127.0.0.1:3000'

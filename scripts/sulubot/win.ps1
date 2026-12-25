# The SuluBot .bat files all come here. Runs SuluBot in Docker Desktop, next to SuluClip on this computer.
param([Parameter(Mandatory)][ValidateSet('setup','start','stop','startall','test','build','package','bridge')][string]$Do)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $Root
$EnvFile = Join-Path $Root '.env'
$Compose = @('compose','--env-file','.env','-f','docker-compose.sulubot.yml','-f','docker-compose.sulubot-home.yml')
function Stop-Here($t) { Write-Host "`n  $t`n" -ForegroundColor Yellow; exit 1 }
function Has($n) { [bool](Get-Command $n -ErrorAction SilentlyContinue) }
function Need-Docker {
  if (-not (Has docker)) {
    Write-Host '  Docker Desktop is needed to run SuluBot on this computer. It is free for personal use.'
    if ((Has winget) -and (Read-Host '  Install it now? Windows will ask for permission. (yes/no)') -eq 'yes') { winget install -e --id Docker.DockerDesktop; Stop-Here 'When it is installed, restart the computer, open Docker Desktop once, then run this again.' }
    Stop-Here 'Nothing was installed.'
  }
  docker info *> $null; if ($LASTEXITCODE) { Stop-Here 'Open Docker Desktop, wait until it says it is running, then try again.' }
}
function Read-Env { $h = @{}; if (Test-Path .env) { foreach ($l in [IO.File]::ReadAllLines($EnvFile)) { if ($l -match '^([A-Z_]+)=(.*)$') { $h[$Matches[1]] = $Matches[2] } } }; $h }
function New-Secret { $b = New-Object byte[] 32; $r = [Security.Cryptography.RandomNumberGenerator]::Create(); $r.GetBytes($b); $r.Dispose(); -join ($b | ForEach-Object { $_.ToString('x2') }) }
function Need-Setup { if (-not (Read-Env)['SULUBOT_SECRET']) { Stop-Here 'Run SETUP-SULUBOT.bat first.' } }
function Answers { try { (Invoke-RestMethod 'http://127.0.0.1:8788/healthz' -TimeoutSec 4) } catch { $null } }
function Find-Python { foreach ($p in '.venv\Scripts\python.exe','python\python.exe') { if (Test-Path $p) { return @((Resolve-Path $p).Path) } }; if (Has py) { return @('py','-3') }; if (Has python) { return @('python') }; Stop-Here 'Python was not found. Start SuluClip.bat once: it sets Python up.' }

switch ($Do) {
  'setup' {
    Need-Docker
    $have = Read-Env; $new = @()
    foreach ($k in 'SULUBOT_SECRET','SULUBOT_KEY','SULUBOT_DB_PASSWORD') { if (-not $have[$k]) { $new += "$k=$(New-Secret)" } }
    if (-not $have['SULUBOT_URL']) { $new += 'SULUBOT_URL=http://127.0.0.1:8788' }
    if ($new.Count) {
      if (Test-Path .env) { Copy-Item .env (".env.before-sulubot-" + (Get-Date -Format yyyyMMdd-HHmmss)) }
      $old = if (Test-Path .env) { [IO.File]::ReadAllText($EnvFile).TrimEnd() + "`n`n" } else { '' }
      [IO.File]::WriteAllText($EnvFile, $old + "# SuluBot`n" + ($new -join "`n") + "`n", (New-Object Text.UTF8Encoding $false))
      Write-Host "  Made SuluBot's own keys and added them to .env. Nothing else in it was changed."
    }
    Write-Host '  Building SuluBot. The first time takes a few minutes.'
    docker @Compose build; if ($LASTEXITCODE) { Stop-Here 'It could not be built. The reason is above.' }
    Write-Host "`n  Ready. Now START-SULUBOT.bat, then close SuluClip and open it again." -ForegroundColor Green
  }
  'start' {
    Need-Setup; Need-Docker
    docker @Compose up -d; if ($LASTEXITCODE) { Stop-Here 'SuluBot did not start. The reason is above.' }
    for ($i = 0; $i -lt 40; $i++) { $a = Answers; if ($a -and $a.ok -and $a.bot -and $a.jobs) { Write-Host "`n  SuluBot is running. Open SuluClip and look for SuluBot in the menu." -ForegroundColor Green; exit 0 }; Start-Sleep 2 }
    docker @Compose logs --tail 25; Stop-Here 'SuluBot is slow to start. Its last messages are above.'
  }
  'stop' { Need-Docker; docker @Compose stop; Write-Host '  SuluBot is stopped. Its data stays.' }
  'startall' { & $PSCommandPath -Do start; if ($LASTEXITCODE) { exit 1 }; if (-not (Test-Path SuluClip.bat)) { Stop-Here 'SuluClip.bat is not here.' }; Start-Process cmd -ArgumentList '/c','SuluClip.bat' -WorkingDirectory $Root }
  'test' {
    $py = Find-Python; $rest = @($py | Select-Object -Skip 1); & $py[0] @rest tests\test_sulubot.py; $bad = $LASTEXITCODE
    if (Has pnpm) { Push-Location services\sulubot; pnpm install --frozen-lockfile; if (-not $LASTEXITCODE) { pnpm generate; pnpm check }; $bad += $LASTEXITCODE; pnpm vitest run test/plain.test.ts test/platforms.test.ts; $bad += $LASTEXITCODE; Pop-Location; Write-Host '  (The database tests run on GitHub: they need PostgreSQL and Redis.)' } else { Write-Host '  SuluBot''s own tests need Node.js and pnpm: skipped.' }
    if ($bad) { Stop-Here 'Something failed. See above.' }; Write-Host '  All good.' -ForegroundColor Green
  }
  'build' { Need-Setup; Need-Docker; docker @Compose build; if ($LASTEXITCODE) { Stop-Here 'It could not be built.' }; Write-Host '  Built.' -ForegroundColor Green }
  'package' {
    if (-not (Has git)) { Stop-Here 'Git is needed to make the package.' }
    New-Item -ItemType Directory -Force release | Out-Null; $f = "release\SuluClip-SuluBot-$(git rev-parse --short HEAD).zip"
    git archive --format=zip -o $f HEAD; if ($LASTEXITCODE) { Stop-Here 'The package was not made.' }          # only what is in git: never .env, keys or videos
    $h = (Get-FileHash $f -Algorithm SHA256).Hash.ToLower(); [IO.File]::WriteAllText((Join-Path $Root "$f.sha256"), "$h  $(Split-Path $f -Leaf)`n"); Write-Host "  $f`n  SHA-256 $h"
  }
  'bridge' { $py = Find-Python; $rest = @($py | Select-Object -Skip 1); & $py[0] @rest integrations\obs\bridge.py }
}

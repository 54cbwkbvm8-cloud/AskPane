param([switch]$ExportProduction)
$ErrorActionPreference='Stop'
$source=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$workspace=Join-Path $env:USERPROFILE 'work/codex-naiwa'
$m5=Join-Path $workspace 'm5'
$m41=Join-Path $workspace 'm4.1'
$exe=Join-Path $workspace 'm1/target/x86_64-pc-windows-msvc/release/naiwa-modern.exe'
$identity=(Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant()
foreach ($mode in @('production','workspace')) {
    if ($mode -eq 'production') {
        $sourceSidecars=Join-Path $source 'vendor/m4.1/release-payload/sidecars'
        $worker=Join-Path $sourceSidecars 'python/naiwa-ai.exe'
        if ((Get-FileHash -LiteralPath $worker).Hash.ToLowerInvariant() -ne '33ceb190c90c55006525ce831e3a1120a01d9f2288704dd2fb1a4846c2f6ec49') {
            throw 'The M4 rollback Worker does not match its release receipt'
        }
    } else {
        $old=Get-Content -LiteralPath (Join-Path $m41 "$mode-receipt.json") -Raw -Encoding UTF8 | ConvertFrom-Json
        $sourceSidecars=Join-Path $old.bundle 'sidecars'
    }
    $bundle=Join-Path $m5 "runs/$identity/$mode-payload"
    New-Item -ItemType Directory -Force -Path $bundle | Out-Null
    Copy-Item -LiteralPath $exe -Destination $bundle -Force
    & robocopy.exe $sourceSidecars (Join-Path $bundle 'sidecars') /E /NFL /NDL /NJH /NJS /NC /NS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw 'M5 sidecar staging failed' }
    @{bundle=$bundle;image_sha256=$identity} | ConvertTo-Json -Compress | Set-Content -LiteralPath (Join-Path $m5 "$mode-receipt.json") -Encoding UTF8
    if ($ExportProduction -and $mode -eq 'production') {
        $export=Join-Path $source "vendor/m5/releases/$identity"
        & robocopy.exe $bundle $export /E /NFL /NDL /NJH /NJS /NC /NS /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { throw 'M5 production export failed' }
    }
}
"WINDOWS_AMD64_STAGED=$identity"

param([switch]$Checks, [switch]$Format)
$ErrorActionPreference='Stop'
$source=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$root=Join-Path $env:USERPROFILE 'work/codex-naiwa'
$workspace=Join-Path $root 'm1'
$m5=Join-Path $root 'm5'
$desktop=Join-Path $source 'desktop/naiwa'
$project=Join-Path $m5 'source/desktop/naiwa'
$old=Join-Path $root 'm4/source-production/desktop/naiwa'
New-Item -ItemType Directory -Force -Path $project | Out-Null
foreach($tree in @('src','src-tauri','tests','tools','public')) {
    $inputTree=Join-Path $desktop $tree
    if (!(Test-Path -LiteralPath $inputTree)) { continue }
    & robocopy.exe $inputTree (Join-Path $project $tree) /E /XD gen target __pycache__ /NFL /NDL /NJH /NJS /NC /NS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Could not stage the M5 source tree $tree" }
}
Get-ChildItem -LiteralPath $desktop -File | Where-Object { $_.Name -match '^(package.*\.json|index\.html|tsconfig.*\.json|vite\.config\.ts|eslint\.config\.js)$' } | Copy-Item -Destination $project -Force
$tokens='app/src/ai_quiz_overlay/ui/design/tokens.json'
$tokenTarget=Join-Path $m5 "source/$tokens"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $tokenTarget) | Out-Null
Copy-Item -LiteralPath (Join-Path $source $tokens) -Destination $tokenTarget -Force
$modules=Join-Path $project 'node_modules'
if (!(Test-Path -LiteralPath $modules)) {
    if (!(Test-Path -LiteralPath (Join-Path $old 'node_modules'))) { throw 'The verified M4.1 frontend dependencies are unavailable' }
    New-Item -ItemType Junction -Path $modules -Target (Join-Path $old 'node_modules') | Out-Null
}
$env:APPDATA=Join-Path $m5 'isolation/Roaming'
$env:LOCALAPPDATA=Join-Path $m5 'isolation/Local'
$env:VITE_M3_PREVIEW=''
if ($Checks) {
    $receipt=Get-Content -LiteralPath (Join-Path $m5 'production-receipt.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $env:NAIWA_M1_PET_FIXTURE=Join-Path $receipt.bundle 'sidecars/pet/奶蛙桌宠.exe'
    $env:NAIWA_M1_PYTHON_FIXTURE=Join-Path $workspace 'stage/sidecars/python/m1-python.exe'
    $env:NAIWA_M1_PYTHON_DIAGNOSTIC=Join-Path $workspace 'pyinstaller/m1-python-diagnostic/m1-python-diagnostic.exe'
    foreach ($fixture in @($env:NAIWA_M1_PET_FIXTURE,$env:NAIWA_M1_PYTHON_FIXTURE,$env:NAIWA_M1_PYTHON_DIAGNOSTIC)) {
        if (!(Test-Path -LiteralPath $fixture -PathType Leaf)) { throw 'Required Windows regression fixture is missing' }
    }
    $env:NAIWA_PET_TEST_PROFILE=Join-Path $m5 ('isolation/rust-pet-'+[Guid]::NewGuid().ToString('n'))
}
if ($Format) {
    $env:RUSTUP_TOOLCHAIN='1.100.1-x86_64-pc-windows-msvc'
    $env:CARGO_HOME=Join-Path $workspace 'toolchain/cargo'
    $env:RUSTUP_HOME=Join-Path $workspace 'toolchain/rustup'
    Push-Location $project
    try {
        & (Join-Path $env:CARGO_HOME 'bin/cargo.exe') fmt --all --manifest-path src-tauri/Cargo.toml
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        $export=Join-Path $source 'vendor/m5/formatted'
        & robocopy.exe (Join-Path $project 'src-tauri/src') $export '*.rs' /E /NFL /NDL /NJH /NJS /NC /NS /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { throw 'Could not return formatted Rust sources' }
    } finally { Pop-Location }
    exit 0
}
& (Join-Path $project 'tools/build-windows.ps1') -Workspace $workspace -CompileOnly -Checks:$Checks
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if (!$Checks) {
    $exe=Join-Path $workspace 'target/x86_64-pc-windows-msvc/release/naiwa-modern.exe'
    $identity=(Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant()
    "WINDOWS_AMD64_REBUILT=$identity"
}

param([Parameter(Mandatory)][string]$Manifest,[Parameter(Mandatory)][string]$Output)
$ErrorActionPreference = 'Stop'
# Run after assemble-runtime. Only trusted build inputs are embedded in the installer.
$rows = Get-Content -Raw -Encoding UTF8 -LiteralPath $Manifest | ConvertFrom-Json
if ($rows.Count -lt 3 -or 'AskPane.exe' -notin $rows.file) {throw 'Invalid release manifest'}
$tsv = foreach ($item in $rows) {
    if ($item.sha256 -notmatch '^[0-9a-f]{64}$' -or $item.file -match '[\x00-\x1f:]') {throw 'Invalid entry'}
    "$($item.file)`t$($item.sha256)"
}
$dir = Split-Path -Parent $Output
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$plan = Join-Path $dir "release.tsv"
[IO.File]::WriteAllLines($plan,[string[]]$tsv,[Text.UTF8Encoding]::new($false))
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize+ /target:winexe /platform:x64 "/out:$Output" "/resource:$PSScriptRoot\rc1-installed.tsv,known" "/resource:$PSScriptRoot\rc2-installed.tsv,known_rc2" "/resource:$PSScriptRoot\rc3-installed.tsv,known_rc3" "/resource:$PSScriptRoot\rc4-installed.tsv,known_rc4" "/resource:$PSScriptRoot\rc120-1-installed.tsv,known_rc120_1" "/resource:$plan,release" "$PSScriptRoot\Guard.cs"
if ($LASTEXITCODE) { throw 'Cannot compile installer guard' }

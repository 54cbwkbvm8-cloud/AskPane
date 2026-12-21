# Compile only the cleanup macro with a synthetic root. No real installer or user profile.
param([Parameter(Mandatory)][string]$MakeNSIS)
$ErrorActionPreference = 'Stop'
$root = Join-Path ([IO.Path]::GetTempPath()) ("naiwa-uninstall-" + [guid]::NewGuid())
$folder = Join-Path $root 'NaiwaModern'
$outside = Join-Path $root 'other'
New-Item -ItemType Directory -Path $folder,$outside | Out-Null
$source = Get-Content "$PSScriptRoot\..\src-tauri\installer-hooks.nsh" -Raw -Encoding UTF8
$macro = [regex]::Match($source, '(?s)!macro NaiwaRemoveKnownFiles\s+.*?!macroend').Value
if (!$macro.Contains('$LOCALAPPDATA\NaiwaModern')) {throw 'Cannot isolate macro'}
$macro = $macro.Replace('$LOCALAPPDATA\NaiwaModern','$EXEDIR\NaiwaModern')
if ($macro -match 'APPDATA|RMDir|INSTDIR') {throw 'Unisolated data path'}
$test = @'
Unicode true
RequestExecutionLevel user
Name "Synthetic cleanup test"
OutFile "probe.exe"
SilentInstall silent
Section
!insertmacro NaiwaRemoveKnownFiles
SectionEnd
'@
Set-Content (Join-Path $root 'probe.nsi') ($macro + [Environment]::NewLine + $test) -Encoding UTF8
& $MakeNSIS /V2 "$root\probe.nsi"
if($LASTEXITCODE) {throw 'Could not compile synthetic cleanup test'}
function Invoke-SyntheticRemoval {
    $job = Start-Process "$root\probe.exe" -PassThru -Wait
    if($job.ExitCode) {throw 'Synthetic removal failed'}
}
New-Item -ItemType Directory "$folder\personalization" | Out-Null
$files=@('history-v1.sqlite3','history-v1.sqlite3-wal','history-v1.sqlite3-shm',
    'history-v1.sqlite3-journal','appearance-v1.json','window-policy-v1.json',
    'shortcuts-v1.json','personalization\user-avatar.png','personalization\assistant-avatar.png','personalization\chat-style-v1.json')
foreach($name in $files){Set-Content "$folder\$name" 'sample'}
Set-Content "$folder\other.txt" 'untouched'
Invoke-SyntheticRemoval
foreach($name in $files){if(Test-Path "$folder\$name"){throw 'Owned item not removed'}}
if((Get-Content "$folder\other.txt") -ne 'untouched'){throw 'Unexpected deletion'}
# Keep the sentinel intact on a directory junction and on a repeated removal.
Rename-Item "$folder\personalization" 'empty'
Set-Content "$outside\assistant-avatar.png" 'outside'
Set-Content "$outside\user-avatar.png" 'outside'
New-Item -ItemType Junction -Path "$folder\personalization" -Target $outside | Out-Null
Invoke-SyntheticRemoval
if((Get-Content "$outside\assistant-avatar.png") -ne 'outside'){throw 'Junction was followed'}
if((Get-Content "$outside\user-avatar.png") -ne 'outside'){throw 'Junction was followed'}
Write-Output 'PASS fixed files, unrelated file, repeated request and junction protection'

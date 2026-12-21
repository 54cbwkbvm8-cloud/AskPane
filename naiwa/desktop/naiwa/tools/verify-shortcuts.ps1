# Read-only check for a fresh default NSIS current-user installation.
param(
    [Parameter(Mandatory=$true)][string]$InstallDirectory,
    [switch]$AfterUninstall,
    [switch]$Candidate
)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $InstallDirectory 'naiwa-modern.exe'
$shell = New-Object -ComObject WScript.Shell
if ((Test-Path -LiteralPath $exe -PathType Leaf) -eq [bool]$AfterUninstall) {
    throw 'Unexpected application installation state'
}
foreach ($folder in @('Programs', 'DesktopDirectory')) {
    $root = [Environment]::GetFolderPath($folder)
    if (!$root) { throw "Missing known folder: $folder" }
    $path = Join-Path $root $(if ($Candidate) { '奶蛙的荣光 RC.lnk' } else { '奶蛙的荣光.lnk' })
    if ($AfterUninstall) {
        if (Test-Path -LiteralPath $path) { throw "Shortcut remains: $folder" }
    } else {
        if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing shortcut: $folder" }
        $link = $shell.CreateShortcut($path)
        if (!$link.TargetPath -or $link.TargetPath -ine $exe -or $link.Arguments) {
            throw "Invalid shortcut target or arguments: $folder"
        }
    }
    "PASS $folder afterUninstall=$([bool]$AfterUninstall)"
}

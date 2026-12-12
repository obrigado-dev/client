# The Windows build, driven the way Claude Code drives a status line (A46).
#
#   pwsh scripts/windows-smoke.ps1 -Binary dist/binaries/obrigado-windows-x64.exe
#   pwsh scripts/windows-smoke.ps1 -Runtime dist/binaries/obrigado-runtime-windows-x64.exe -Script dist/binaries/obrigado-windows-x64.js
#
# The first is the compiled binary. It is signed with a throwaway certificate first, to show a
# signature leaves it runnable. The second is the release as a script and the Bun that runs it
# (A56), laid out as install.ps1 lays it out; there the runtime must carry a signature Windows
# itself calls valid, which is the whole reason that form exists.
#
# Either is then installed into the settings of a scratch profile, with the program off PATH as
# the installer leaves it, then rendered from the command it wrote through each shell Claude Code
# uses: Git Bash, Windows PowerShell and PowerShell 7, each handed the session's JSON on stdin. A
# render names its session's state file after the `session_id` it read, so that file proves the
# shell found the program and passed the JSON through. Then uninstalled. All of it twice: under a
# plain profile folder, and under one with a space in its name, which a command has to be written
# differently for. CI's `windows` job runs it.
param(
    [string]$Binary,
    [string]$Runtime,
    [string]$Script
)
$ErrorActionPreference = 'Stop'
if (-not $Binary -and -not ($Runtime -and $Script)) { throw 'give -Binary, or -Runtime and -Script' }
$failures = 0
function Check([string]$name, [bool]$ok, [string]$detail = '') {
    if ($ok) { Write-Host "ok   $name" } else { Write-Host "FAIL $name`n$detail"; $script:failures++ }
}

# A server that is not there, and no CI: under CI the renderer stays quiet by design, and these
# are the variables it reads that from (`CI_VARIABLES` in api.ts).
$env:OBRIGADO_API_ORIGIN = 'http://127.0.0.1:9'
foreach ($name in 'CI', 'CONTINUOUS_INTEGRATION', 'BUILD_NUMBER', 'GITHUB_ACTIONS', 'TF_BUILD', 'OBRIGADO_STATUSLINE_COMMAND') {
    Remove-Item "env:$name" -ErrorAction SilentlyContinue
}
# Windows Terminal's mark, which a person's session would carry and a runner's does not.
$env:WT_SESSION = 'windows-smoke'

if ($Runtime) {
    # What Smart App Control asks of a program it has never seen: a signature that chains to a
    # certificate authority Windows trusts. Bun's release has one, and a copy of it still does.
    $signature = Get-AuthenticodeSignature -FilePath $Runtime
    Check 'the runtime carries a signature Windows calls valid' ($signature.Status -eq 'Valid') "$($signature.Status) $($signature.StatusMessage)"
    Write-Host "     signed by $($signature.SignerCertificate.Subject)"
}

function Smoke([string]$folder) {
    Write-Host ''
    Write-Host "under $folder"
    # The long name: the runner's own temp folder is given in its short form, `RUNNER~1`.
    $temp = (Get-Item -LiteralPath ([IO.Path]::GetTempPath())).FullName
    $profileDir = Join-Path $temp $folder
    $bin = Join-Path $profileDir '.local\bin'
    New-Item -ItemType Directory -Force -Path $bin | Out-Null
    # A home of its own.
    $env:USERPROFILE = $profileDir
    $env:HOME = $profileDir
    $home_ = $profileDir -replace '\\', '/'

    if ($Runtime) {
        $lib = Join-Path $bin 'obrigado-runtime'
        New-Item -ItemType Directory -Force -Path $lib | Out-Null
        Copy-Item -LiteralPath $Runtime -Destination (Join-Path $lib 'bun.exe')
        Copy-Item -LiteralPath $Script -Destination (Join-Path $lib 'obrigado.js')
        $run = @((Join-Path $lib 'bun.exe'), (Join-Path $lib 'obrigado.js'))
        $scriptPath = "$home_/.local/bin/obrigado-runtime/obrigado.js"
        if ($scriptPath -match ' ') { $scriptPath = "`"$scriptPath`"" }
        $expected = "~/.local/bin/obrigado-runtime/bun.exe $scriptPath statusline --agent claude-code"
    } else {
        Copy-Item -LiteralPath $Binary -Destination (Join-Path $bin 'obrigado.exe')
        $run = @((Join-Path $bin 'obrigado.exe'))
        $expected = '~/.local/bin/obrigado.exe statusline --agent claude-code'
    }
    function Obrigado { & $run[0] @($run | Select-Object -Skip 1) @args }

    $version = (Obrigado version | Out-String).Trim()
    Check 'reports its version' ($version -match '^\d+\.\d+\.\d+$') $version

    if ($Binary) {
        # Authenticode appends a signature to the file, and the program has to go on finding its
        # own code inside it. A throwaway certificate stands in for the release's: what is under
        # test is that the signed copy still runs, not that Windows trusts who signed it.
        $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject 'CN=obrigado smoke test' -CertStoreLocation Cert:\CurrentUser\My
        try {
            $signed = Join-Path $profileDir 'signed.exe'
            Copy-Item -LiteralPath $run[0] -Destination $signed
            Set-AuthenticodeSignature -FilePath $signed -Certificate $cert -HashAlgorithm SHA256 | Out-Null
            $signature = Get-AuthenticodeSignature -FilePath $signed
            Check 'takes an Authenticode signature' ($null -ne $signature.SignerCertificate -and $signature.SignerCertificate.Thumbprint -eq $cert.Thumbprint) "$($signature.Status) $($signature.StatusMessage)"
            $signedVersion = (& $signed version | Out-String).Trim()
            Check '  and still runs once signed' ($signedVersion -eq $version) $signedVersion
        } finally {
            Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($cert.Thumbprint)" -ErrorAction SilentlyContinue
        }
    }

    $said = Obrigado install --agent claude-code --no-input 2>&1 | Out-String
    Obrigado config auto_update false | Out-Null
    $settingsPath = Join-Path $profileDir '.claude\settings.json'
    $command = (Get-Content -Raw $settingsPath | ConvertFrom-Json).statusLine.command
    Check 'writes a command every shell can read' ($command -eq $expected) "$command`nexpected`n$expected`n$said"

    function SessionFile([string]$id) {
        $sha = [Security.Cryptography.SHA256]::Create()
        $hex = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($id)) | ForEach-Object { $_.ToString('x2') })
        Join-Path $profileDir ".obrigado\sessions\claude-code\$($hex.Substring(0, 32)).json"
    }

    $shells = [ordered]@{
        'Git Bash' = @('C:\Program Files\Git\bin\bash.exe', '-c')
        'Windows PowerShell' = @('powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command')
        'PowerShell 7' = @('pwsh.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command')
    }
    foreach ($shell in $shells.Keys) {
        $id = "smoke-$($shell -replace ' ', '-')"
        $payload = "{`"session_id`":`"$id`",`"workspace`":{`"current_dir`":`"C:/smoke`"},`"version`":`"2.1.302`"}"
        $argv = $shells[$shell]
        $out = $payload | & $argv[0] @($argv[1..($argv.Length - 1)] + $command) 2>&1 | Out-String
        $code = $LASTEXITCODE
        Check "renders through $shell" ($code -eq 0) "exit $code`n$out"
        Check "  with the session's JSON on stdin" (Test-Path (SessionFile $id)) $out
    }

    $said = Obrigado uninstall --agent claude-code 2>&1 | Out-String
    $settings = Get-Content -Raw $settingsPath | ConvertFrom-Json
    Check 'uninstall takes the line back out' ($null -eq $settings.PSObject.Properties['statusLine']) $said

    Remove-Item -Recurse -Force $profileDir -ErrorAction SilentlyContinue
}

$id = [guid]::NewGuid()
Smoke "obrigado-smoke-$id"
Smoke "obrigado smoke $id"

Write-Host ''
Write-Host "$failures failed"
if ($failures -gt 0) { exit 1 }

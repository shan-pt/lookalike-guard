<#
.SYNOPSIS
  Runs Foundry (forge, cast, anvil, chisel) inside Docker, so nothing has to be installed on Windows.

.EXAMPLE
  .\foundry.cmd forge test
  .\foundry.cmd cast wallet import <name> --interactive
  .\foundry.cmd forge script script/DeployGuard.s.sol --rpc-url lasna --account <name> --broadcast

.NOTES
  Why Docker: Windows Smart App Control can block the native forge.exe.
  Your ENCRYPTED keystore is kept in the Docker volume "lookalike-guard-keystores" - never in this folder or in git.
#>
$ErrorActionPreference = 'Stop'
# Pinned version. The image's "stable" tag was stuck at 1.5.1 (Dec 2025), whose gas rules are too old for today's
# Ethereum Sepolia (contract creation ran out of gas).
$Image = 'ghcr.io/foundry-rs/foundry:v1.10.0'
$KeystoreVolume = 'lookalike-guard-keystores' # encrypted keystore(s) created with `cast wallet import`
$SvmVolume = 'lookalike-guard-svm'            # cache of downloaded Solidity compilers (faster builds)

if ($args.Count -eq 0) {
    Write-Host 'Usage: .\foundry.cmd <forge|cast|anvil|chisel> [arguments]'
    exit 1
}

# Docker Desktop must be running.
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Docker is not running. Open Docker Desktop, wait until it shows "Engine running", then try again.'
    exit 1
}

# Quote every argument for the container's shell, so values like addContact(address) survive.
$quoted = foreach ($a in $args) { "'" + ([string]$a -replace "'", "'\''") + "'" }
$command = 'git config --global --add safe.directory /app; ' + ($quoted -join ' ')

# Pass through the optional settings used by our scripts and tests.
$envArgs = @()
foreach ($name in 'FORK_TESTS', 'GUARD', 'GUARD_BALANCE', 'GUARD_RESERVE', 'VAULT_CALLBACK_FUNDS') {
    if (Test-Path "env:$name") { $envArgs += @('-e', $name) }
}

# Interactive terminal when a person runs it (needed for password prompts); plain input when automated.
$tty = if ([Console]::IsInputRedirected) { '-i' } else { '-it' }

# Runs as the container's root user (inside the container only), so the keystore and cache volumes are always
# writable. Nothing on Windows gets admin rights.
docker run $tty --rm --user root -e HOME=/root `
    -v "${PSScriptRoot}:/app" -w /app `
    -v "${KeystoreVolume}:/root/.foundry/keystores" `
    -v "${SvmVolume}:/root/.svm" `
    @envArgs `
    $Image $command
exit $LASTEXITCODE

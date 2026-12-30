param([string]$Dotnet="dotnet",[switch]$Updates)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$env:MD_WINUI_TEST_PROFILE='1'
$fixture=Join-Path $PWD artifacts/rc01/FixtureClient.cs
(Get-Content ReleaseClient.cs -Raw -Encoding utf8).Replace('VersionName="2.0.0-rc01"','VersionName="2.0.0-beta01"') | Set-Content $fixture -Encoding utf8
$test=if($Updates){'--updates'}else{'--recovery'}
& $Dotnet run --project tests/MediaChecks.csproj "-p:FixtureClient=$fixture" -- ../../desktop/tools-bin artifacts/rc01/test $test
if($LASTEXITCODE){throw "Test failed"}
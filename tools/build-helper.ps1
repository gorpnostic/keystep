# Builds helper\keystep-input.exe with the C# compiler that ships with Windows (.NET Framework 4).
$root = Split-Path $PSScriptRoot -Parent
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /optimize+ /target:winexe /platform:x64 /out:"$root\helper\keystep-input.exe" "$root\helper\RawInput.cs"
exit $LASTEXITCODE

@echo off
rem BattleSync installer: finds World of Tanks, downloads the current mod from the TankPulse site
rem and puts it into mods\<game version>, replacing older BattleSync versions.
chcp 65001 >nul
set "BS_SELF=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = [IO.File]::ReadAllText($env:BS_SELF, [Text.Encoding]::UTF8); iex $s.Substring($s.IndexOf('#PS' + 'START'))"
echo.
pause
exit /b

#PSSTART
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$site = if ($env:BS_BASE) { $env:BS_BASE } else { 'https://asdevius-ai.github.io/tankpulse/' }

function Test-Game($dir) { $dir -and (Test-Path -LiteralPath (Join-Path $dir 'WorldOfTanks.exe')) -and (Test-Path -LiteralPath (Join-Path $dir 'version.xml')) }

function Find-Games {
    $found = @()
    if ($env:BS_GAME) { return @($env:BS_GAME) }
    # Wargaming Game Center keeps each installed game's folder in a small file.
    $apps = Join-Path $env:ProgramData 'Wargaming.net\GameCenter\apps'
    if (Test-Path -LiteralPath $apps) {
        Get-ChildItem -LiteralPath $apps -Directory -Filter 'wot*' | Get-ChildItem -File | ForEach-Object {
            $p = (Get-Content -LiteralPath $_.FullName -TotalCount 1).Trim()
            if (Test-Game $p) { $found += $p }
        }
    }
    # Usual folders on every drive.
    foreach ($d in (Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Root -match '^[A-Z]:\\$' })) {
        foreach ($rel in 'Games\World_of_Tanks_EU', 'Games\World_of_Tanks', 'World_of_Tanks_EU', 'World_of_Tanks', 'Program Files (x86)\World_of_Tanks_EU', 'Wargaming.net\World_of_Tanks_EU') {
            $p = Join-Path $d.Root $rel
            if (Test-Game $p) { $found += $p }
        }
    }
    $found | ForEach-Object { (Resolve-Path -LiteralPath $_).Path.TrimEnd('\') } | Sort-Object -Unique
}

try {
    Write-Host 'BattleSync: встановлення мода' -ForegroundColor Yellow
    $games = @(Find-Games)
    while (-not $games) {
        Write-Host 'Не знайшов папку гри. Вставте шлях до папки, де лежить WorldOfTanks.exe (наприклад, D:\Games\World_of_Tanks_EU):'
        $p = (Read-Host).Trim('" ')
        if (Test-Game $p) { $games = @($p) } else { Write-Host 'У цій папці немає WorldOfTanks.exe.' -ForegroundColor Red }
    }

    while (Get-Process -Name 'WorldOfTanks' -ErrorAction SilentlyContinue) {
        Write-Host 'Гра зараз запущена. Закрийте її й натисніть Enter.' -ForegroundColor Red
        [void](Read-Host)
    }

    Write-Host 'Беру поточну версію мода з сайту...'
    $mods = Invoke-RestMethod -UseBasicParsing -Uri ($site + 'data/mods.json')
    $mod = $mods.mods | Where-Object { $_.id -eq 'battlesync' } | Select-Object -First 1
    if (-not $mod) { throw 'На сайті немає мода BattleSync.' }
    $name = Split-Path $mod.url -Leaf
    $tmp = Join-Path $env:TEMP $name
    Invoke-WebRequest -UseBasicParsing -Uri ($site + $mod.url) -OutFile $tmp
    if ((Get-Item -LiteralPath $tmp).Length -lt 1000) { throw 'Файл мода завантажився неповністю.' }

    foreach ($game in $games) {
        $xml = Get-Content -LiteralPath (Join-Path $game 'version.xml') -Raw
        if ($xml -notmatch 'v\.(\d+(\.\d+)+)') { throw "Не зміг прочитати версію гри в $game\version.xml" }
        $ver = $Matches[1]
        $dir = Join-Path $game "mods\$ver"
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
        Get-ChildItem -LiteralPath $dir -Filter 'asdev1us.battlesync_*.wotmod' | Remove-Item -Force
        Copy-Item -LiteralPath $tmp -Destination (Join-Path $dir $name) -Force
        Write-Host "Готово: BattleSync $($mod.version) -> $dir" -ForegroundColor Green
        if ($mod.game -and $mod.game -ne $ver) { Write-Host "Увага: мод зібрано для клієнта $($mod.game), а у вас $ver." -ForegroundColor Yellow }
    }
    Remove-Item -LiteralPath $tmp -Force
    Write-Host ''
    Write-Host 'Запустіть гру. Після бою в «Центрі повідомлень» з''явиться «BattleSync: бій відправлено».'
    Write-Host 'Якщо там буде «сайт тебе ще не відстежує», попросіть адміністратора додати вас на сайт.'
} catch {
    Write-Host ''
    Write-Host ('Помилка: ' + $_.Exception.Message) -ForegroundColor Red
    Write-Host 'Можна встановити вручну: скачайте файл мода на сайті й покладіть його в папку гри mods\<версія гри>.'
}

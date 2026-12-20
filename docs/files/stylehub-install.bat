@echo off
rem StyleHub installer: finds World of Tanks, downloads the current StyleHub archive named on the TankPulse site
rem and unpacks it into the game folder (mods and res_mods of the game's version), replacing older StyleHub files.
chcp 65001 >nul
set "SH_SELF=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = [IO.File]::ReadAllText($env:SH_SELF, [Text.Encoding]::UTF8); iex $s.Substring($s.IndexOf('#PS' + 'START'))"
echo.
pause
exit /b

#PSSTART
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression.FileSystem
$site = if ($env:SH_BASE) { $env:SH_BASE } else { 'https://asdevius-ai.github.io/tankpulse/' }

function Test-Game($dir) { $dir -and (Test-Path -LiteralPath (Join-Path $dir 'WorldOfTanks.exe')) -and (Test-Path -LiteralPath (Join-Path $dir 'version.xml')) }

function Find-Games {
    $found = @()
    if ($env:SH_GAME) { return @($env:SH_GAME) }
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

function Get-FreeBytes($path) {
    $root = [IO.Path]::GetPathRoot((Resolve-Path -LiteralPath $path).Path)
    (New-Object IO.DriveInfo $root).AvailableFreeSpace
}

function Format-Size($b) { '{0:N1} ГБ' -f ($b / 1GB) }

function Get-Archive($url, $out, $size) {
    if ((Test-Path -LiteralPath $out) -and (Get-Item -LiteralPath $out).Length -eq $size) {
        Write-Host 'Архів уже скачано раніше, беру його.'
        return
    }
    Write-Host "Скачую архів ($(Format-Size $size)), це може тривати кілька хвилин..."
    $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
    if (Test-Path -LiteralPath $curl) {
        # curl shows progress and continues a download that was interrupted earlier.
        & $curl -L --fail --retry 3 -C - -o $out $url
        if ($LASTEXITCODE -ne 0) { throw "Не вдалося скачати архів (curl, код $LASTEXITCODE)." }
    } else {
        $ProgressPreference = 'SilentlyContinue'
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $out
    }
    if ($size -and (Get-Item -LiteralPath $out).Length -ne $size) {
        Remove-Item -LiteralPath $out -Force
        throw 'Архів завантажився неповністю. Запустіть установник ще раз.'
    }
}

try {
    Write-Host 'StyleHub: встановлення мода' -ForegroundColor Yellow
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
    $mod = $mods.mods | Where-Object { $_.id -eq 'stylehub' } | Select-Object -First 1
    if (-not $mod) { throw 'На сайті немає мода StyleHub.' }
    $url = if ($mod.url -match '^https?:') { $mod.url } else { $site + $mod.url }
    $size = [long]$mod.size
    $tmp = Join-Path $env:TEMP (Split-Path $mod.url -Leaf)

    if ((Get-FreeBytes $env:TEMP) -lt $size + 50MB) { throw "Замало місця на диску з папкою TEMP: потрібно $(Format-Size ($size + 50MB))." }
    Get-Archive $url $tmp $size

    $zip = [IO.Compression.ZipFile]::OpenRead($tmp)
    try {
        $files = @($zip.Entries | Where-Object { $_.Name -and $_.FullName -match '^(mods|res_mods)/[^/]+/' })
        if (-not $files) { throw 'В архіві немає папок mods і res_mods.' }
        $total = ($files | Measure-Object -Property Length -Sum).Sum

        foreach ($game in $games) {
            $xml = Get-Content -LiteralPath (Join-Path $game 'version.xml') -Raw
            if ($xml -notmatch 'v\.(\d+(\.\d+)+)') { throw "Не зміг прочитати версію гри в $game\version.xml" }
            $ver = $Matches[1]
            if ((Get-FreeBytes $game) -lt $total + 100MB) { throw "Замало місця на диску з грою ($game): потрібно $(Format-Size ($total + 100MB))." }

            # Old StyleHub files of this game version, so two versions never load at once.
            $modsDir = Join-Path $game "mods\$ver"
            if (Test-Path -LiteralPath $modsDir) { Get-ChildItem -LiteralPath $modsDir -Filter 'asdev1us.stylehub*.wotmod' | Remove-Item -Force }
            $ui = Join-Path $game "res_mods\$ver\stylehub"
            if (Test-Path -LiteralPath $ui) { Remove-Item -LiteralPath $ui -Recurse -Force }

            Write-Host "Розпаковую в $game ..."
            $done = 0
            foreach ($e in $files) {
                # mods/<archive version>/... -> mods/<game version>/...
                $rel = ($e.FullName -replace '^(mods|res_mods)/[^/]+/', "`$1/$ver/") -replace '/', '\'
                $dest = Join-Path $game $rel
                New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
                [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $dest, $true)
                $done += $e.Length
                Write-Progress -Activity 'StyleHub: розпакування' -Status $e.Name -PercentComplete ([int](100 * $done / [Math]::Max($total, 1)))
            }
            Write-Progress -Activity 'StyleHub: розпакування' -Completed
            Write-Host "Готово: StyleHub $($mod.version) -> $game (mods\$ver, res_mods\$ver)" -ForegroundColor Green
            if ($mod.game -and $mod.game -ne $ver) { Write-Host "Увага: мод зібрано для клієнта $($mod.game), а у вас $ver. Він може не працювати, поки не вийде нова версія." -ForegroundColor Yellow }
        }
    } finally {
        $zip.Dispose()
    }
    Remove-Item -LiteralPath $tmp -Force
    Write-Host ''
    Write-Host 'Запустіть гру. StyleHub відкривається з кнопки «Зовнішній вигляд» в ангарі.'
} catch {
    Write-Host ''
    Write-Host ('Помилка: ' + $_.Exception.Message) -ForegroundColor Red
    Write-Host 'Можна встановити вручну: скачайте архів на сайті й розпакуйте його в папку гри, де лежить WorldOfTanks.exe.'
}

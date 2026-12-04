# Builds data/bosses.js: this month's raid bosses (from Leek Duck via ScrapedDuck) with stats and
# raid moves (from the PokeMiners game master). Run via update-bosses.cmd in the project folder.
param([int]$DaysAhead = 35)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root = Split-Path -Parent $PSScriptRoot
$outFile = Join-Path $root 'data\bosses.js'
$tmp = Join-Path ([IO.Path]::GetTempPath()) 'raid-sim-update'
New-Item -ItemType Directory -Force $tmp | Out-Null

function Get-Json([string]$url, [string]$name) {
  $file = Join-Path $tmp $name
  Write-Host "Downloading $name ..."
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $file
  return [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8) | ConvertFrom-Json
}

$raids  = Get-Json 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/raids.json' 'raids.json'
$events = Get-Json 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/events.json' 'events.json'
$gm     = Get-Json 'https://raw.githubusercontent.com/PokeMiners/game_masters/master/latest/latest.json' 'gamemaster.json'

Write-Host 'Indexing game master ...'
$pokemon = @{}; $moves = @{}; $numMoves = @{}
foreach ($e in $gm) {
  $d = $e.data
  if (-not $d) { continue }
  if ($d.pokemonSettings -and $e.templateId -match '^V\d{4}_POKEMON_(.+)$') { $pokemon[$Matches[1]] = $d.pokemonSettings }
  elseif ($d.moveSettings -and $e.templateId -notmatch '^VN_BM') {
    $id = $d.moveSettings.movementId
    if ($id -isnot [string]) { $name = $e.templateId -replace '^V\d+_MOVE_', ''; $numMoves["$id"] = $name; $id = $name }
    $moves[$id] = $d.moveSettings
  }
}

$textInfo = (Get-Culture).TextInfo
function Format-Name([string]$id) { $textInfo.ToTitleCase(($id -replace '_FAST$', '' -replace '_', ' ').ToLower()) }
function Get-Type($t) { if ($t) { $t.Replace('POKEMON_TYPE_', '').ToLower() } }
function Get-Move($ref) {
  $id = if ($ref -is [string]) { $ref } else { $numMoves["$ref"] }
  $m = $moves[$id]
  if (-not $m) { return $null }
  $kind = if ($id -match '_FAST$') { 'fast' } else { 'charged' }
  [ordered]@{
    name = Format-Name $id; type = Get-Type $m.pokemonType; kind = $kind
    power = [double]$(if ($m.power) { $m.power } else { 0 })
    energy = [math]::Abs([int]$m.energyDelta)
    duration = [double]$m.durationMs / 1000
    window = [double]$m.damageWindowStartMs / 1000
  }
}
function ConvertTo-Id([string]$s) { (($s.ToUpper() -replace '[^A-Z0-9]+', '_') -replace '_+', '_').Trim('_') }

$regions = @{ 'Alolan' = 'ALOLA'; 'Galarian' = 'GALARIAN'; 'Hisuian' = 'HISUIAN'; 'Paldean' = 'PALDEA' }

function Resolve-Boss([string]$name) {
  $s = $name.Trim(); $shadow = $false; $evo = $null; $form = $null
  if ($s -match '^Shadow\s+(.+)$') { $shadow = $true; $s = $Matches[1] }
  if ($s -match '^Primal\s+(.+)$') { $evo = 'PRIMAL'; $s = $Matches[1] }
  elseif ($s -match '^Mega\s+(.+?)(?:\s+([XY]))?$') { $s = $Matches[1]; $evo = if ($Matches[2]) { "MEGA_$($Matches[2])" } else { 'MEGA' } }
  if ($s -match '^\s*(.+?)\s*\((.+)\)\s*$') { $s = $Matches[1]; $form = ConvertTo-Id ($Matches[2] -replace '\s*Forme?$', '') }
  foreach ($r in $regions.Keys) { if ($s -match "^$r\s+(.+)$") { $s = $Matches[1]; $form = $regions[$r] } }
  $speciesId = ConvertTo-Id $s
  $ps = $null
  if ($form) { $ps = $pokemon["${speciesId}_$form"] }
  if (-not $ps) { $ps = $pokemon[$speciesId] }
  if (-not $ps) { $ps = $pokemon["${speciesId}_NORMAL"] }
  if (-not $ps) { $k = $pokemon.Keys | Where-Object { $_ -like "${speciesId}_*" } | Sort-Object | Select-Object -First 1; if ($k) { $ps = $pokemon[$k] } }
  if (-not $ps) { Write-Warning "No game data found for '$name' - skipped"; return $null }

  $types = @((Get-Type $ps.type), (Get-Type $ps.type2)) | Where-Object { $_ }
  $atk = $ps.stats.baseAttack; $def = $ps.stats.baseDefense; $sta = $ps.stats.baseStamina
  if ($evo) {
    $ov = $ps.tempEvoOverrides | Where-Object { $_.tempEvoId -eq "TEMP_EVOLUTION_$evo" -and $_.stats } | Select-Object -First 1
    if (-not $ov) { Write-Warning "No $evo stats for '$name' - skipped"; return $null }
    $atk = $ov.stats.baseAttack; $def = $ov.stats.baseDefense; $sta = $ov.stats.baseStamina
    $types = @((Get-Type $ov.typeOverride1), (Get-Type $ov.typeOverride2)) | Where-Object { $_ }
  }
  # Raid bosses use their normal move pool (no elite/legacy moves)
  $fast = @($ps.quickMoves | ForEach-Object { Get-Move $_ } | Where-Object { $_ })
  $charged = @($ps.cinematicMoves | ForEach-Object { Get-Move $_ } | Where-Object { $_ })
  $legendary = $ps.pokemonClass -match 'LEGENDARY|MYTHIC|ULTRA_BEAST'
  [ordered]@{ name = $name; shadow = $shadow; legendary = [bool]$legendary; mega = [bool]$evo
    types = @($types); atk = $atk; def = $def; sta = $sta; fastMoves = $fast; chargedMoves = $charged }
}

function Get-Tier([string]$label, $b) {
  $mega = $label -match 'Mega|Primal' -or $b.mega
  if ($label -match 'Elite') { return 'elite' }
  if ($mega) { if ($b.legendary) { return 'megaleg' } else { return 'mega' } }
  $star = if ($label -match '(\d)-Star') { [int]$Matches[1] } elseif ($label -match '5-star|Legendary') { 5 } elseif ($b.legendary) { 5 } else { 3 }
  $t = switch ($star) { 1 { '1' } 2 { '1' } 3 { '3' } 4 { '3' } default { '5' } }
  if ($b.shadow) { return "shadow$t" } else { return "t$t" }
}

$now = Get-Date
$until = $now.AddDays($DaysAhead)
$bosses = [ordered]@{}
function Add-Boss([string]$name, [string]$label, $start, $end, [bool]$current, [bool]$forceShadow) {
  $b = Resolve-Boss $name
  if (-not $b) { return }
  if ($forceShadow -and -not $b.shadow) { $b.shadow = $true; $b.name = "Shadow $($b.name)" }
  $tier = Get-Tier $label $b
  $key = "$($b.name)|$tier"
  if (-not $bosses.Contains($key)) {
    $b.tier = $tier; $b.current = $false; $b.windows = New-Object System.Collections.ArrayList
    $bosses[$key] = $b
  }
  if ($current) { $bosses[$key].current = $true }
  if ($start) { [void]$bosses[$key].windows.Add([ordered]@{ start = $start; end = $end }) }
}

foreach ($r in $raids) { Add-Boss $r.name $r.tier $null $null $true $false }
foreach ($e in $events) {
  $rb = $e.extraData.raidbattles
  if ($e.eventType -ne 'raid-battles' -or -not $rb) { continue }
  if (-not $e.start -or -not $e.end) { continue }
  $start = [datetime]$e.start; $end = [datetime]$e.end
  if ($end -lt $now -or $start -gt $until) { continue }
  foreach ($b in $rb.bosses) { Add-Boss $b.name $e.name $e.start $e.end $false ($e.name -match 'Shadow') }
}

$data = [ordered]@{
  generated = $now.ToString('yyyy-MM-dd HH:mm')
  source = 'Raid list: Leek Duck (via ScrapedDuck). Stats and moves: PokeMiners game master.'
  bosses = @($bosses.Values)
}
New-Item -ItemType Directory -Force (Split-Path $outFile) | Out-Null
$json = $data | ConvertTo-Json -Depth 8
[IO.File]::WriteAllText($outFile, "/* Generated by tools/update-bosses.ps1 - do not edit by hand. */`nwindow.BOSS_DATA = $json;`n", (New-Object Text.UTF8Encoding $false))
Write-Host ""
Write-Host "Saved $($bosses.Count) raid bosses to $outFile"
$bosses.Values | ForEach-Object { Write-Host ("  {0,-9} {1}" -f $_.tier, $_.name) }

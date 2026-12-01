<#
.SYNOPSIS
  Validate research-atlas seed data / assets and synchronize ?v=<sha256[:10]> cache stamps in index.html.
.PARAMETER CheckOnly
  Report mismatches without rewriting index.html.
#>
param(
  [switch]$CheckOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$indexPath = Join-Path $root 'index.html'
$dataPath = Join-Path $root 'data.js'

$errors = [System.Collections.Generic.List[string]]::new()
$warnings = [System.Collections.Generic.List[string]]::new()

Write-Host '=== 1. Checking index.html asset references & cache hashes ==='
$html = Get-Content -Path $indexPath -Raw -Encoding UTF8
$pattern = '(href|src)="([^"?]+\.(?:css|js))(?:\?v=([a-f0-9]+))?"'
$matches = [regex]::Matches($html, $pattern)
$updatedHtml = $html
$staleCount = 0

foreach ($m in $matches) {
  $attr = $m.Groups[1].Value
  $rel = $m.Groups[2].Value
  $oldVer = $m.Groups[3].Value
  $fullPath = Join-Path $root $rel
  if (-not (Test-Path -LiteralPath $fullPath)) {
    $errors.Add("Missing referenced asset: $rel")
    continue
  }
  $hash = (Get-FileHash -LiteralPath $fullPath -Algorithm SHA256).Hash.ToLower().Substring(0, 10)
  if ($oldVer -ne $hash) {
    $staleCount++
    if ($CheckOnly) {
      $warnings.Add("Outdated hash for ${rel}: index.html has '$oldVer', expected '$hash'")
    } else {
      $oldToken = $m.Value
      $newToken = '{0}="{1}?v={2}"' -f $attr, $rel, $hash
      $updatedHtml = $updatedHtml.Replace($oldToken, $newToken)
      Write-Host ("  Updated {0} -> ?v={1}" -f $rel, $hash)
    }
  } else {
    Write-Host ("  OK      {0} (?v={1})" -f $rel, $hash)
  }
}

if (-not $CheckOnly -and $staleCount -gt 0) {
  [System.IO.File]::WriteAllText($indexPath, $updatedHtml, [System.Text.UTF8Encoding]::new($false))
  Write-Host "Wrote updated cache hashes to index.html ($staleCount updated)."
}

Write-Host ''
Write-Host '=== 2. Checking data.js structural integrity & sky assets ==='
$dataText = Get-Content -Path $dataPath -Raw -Encoding UTF8

# Extract section blocks from data.js
$peopleStart = $dataText.IndexOf('people:')
$papersStart = $dataText.IndexOf('papers:')
if ($peopleStart -lt 0 -or $papersStart -lt 0 -or $papersStart -le $peopleStart) {
  $errors.Add('Unable to locate people/papers sections in data.js')
} else {
  $auditBlock = $dataText.Substring(0, $peopleStart)
  $peopleBlock = $dataText.Substring($peopleStart, $papersStart - $peopleStart)
  $papersBlock = $dataText.Substring($papersStart)

  # Collect people IDs and names
  $personIds = [System.Collections.Generic.HashSet[string]]::new()
  $hanPeople = [System.Collections.Generic.HashSet[string]]::new()
  $intlPeople = [System.Collections.Generic.HashSet[string]]::new()
  $unverifiedPeople = [System.Collections.Generic.HashSet[string]]::new()
  foreach ($pm in [regex]::Matches($peopleBlock, "\{id:'([^']+)',\s*name:'([^']+)'([^\n]+)")) {
    $pidVal = $pm.Groups[1].Value
    $pname = $pm.Groups[2].Value
    $rest = $pm.Groups[3].Value
    if (-not $personIds.Add($pidVal)) {
      $errors.Add("Duplicate person id in data.js: $pidVal")
    }
    if ($pname -match '[\u4e00-\u9fff]') {
      [void]$hanPeople.Add($pidVal)
    }
    if ($rest -match 'international:true') {
      [void]$intlPeople.Add($pidVal)
    }
    if ($rest -match 'chineseNameUnverified:true') {
      [void]$unverifiedPeople.Add($pidVal)
    }
  }

  # Collect nameAudit reviewedByDate & sources keys
  $reviewedIds = [System.Collections.Generic.HashSet[string]]::new()
  $sourcesStart = $auditBlock.IndexOf('sources:')
  if ($sourcesStart -gt 0) {
    $reviewedPart = $auditBlock.Substring(0, $sourcesStart)
    $sourcesPart = $auditBlock.Substring($sourcesStart)
    foreach ($rm in [regex]::Matches($reviewedPart, "'([a-z0-9-]+)'")) {
      $v = $rm.Groups[1].Value
      if ($v -notmatch '^\d{4}-\d{2}-\d{2}$') { [void]$reviewedIds.Add($v) }
    }
    $sourceIds = [System.Collections.Generic.HashSet[string]]::new()
    foreach ($sm in [regex]::Matches($sourcesPart, "(?m)^\s*(?:'([a-z0-9-]+)'|([a-z0-9-]+)):\s*\[")) {
      $sid = if ($sm.Groups[1].Success) { $sm.Groups[1].Value } else { $sm.Groups[2].Value }
      [void]$sourceIds.Add($sid)
    }
    foreach ($pidVal in $personIds) {
      if (-not $reviewedIds.Contains($pidVal)) { $warnings.Add("Person not in reviewedByDate: $pidVal") }
      if ($hanPeople.Contains($pidVal) -and -not $sourceIds.Contains($pidVal)) {
        $errors.Add("Chinese name without nameAudit.sources entry: $pidVal")
      }
      if (-not $hanPeople.Contains($pidVal) -and $sourceIds.Contains($pidVal)) {
        $errors.Add("Non-Chinese name has nameAudit.sources entry: $pidVal")
      }
      if ($hanPeople.Contains($pidVal) -and $unverifiedPeople.Contains($pidVal)) {
        $errors.Add("Chinese name marked chineseNameUnverified: $pidVal")
      }
      if ($intlPeople.Contains($pidVal) -and ($hanPeople.Contains($pidVal) -or $unverifiedPeople.Contains($pidVal))) {
        $errors.Add("International author has conflicting Han/unverified flag: $pidVal")
      }
    }
    foreach ($sid in $sourceIds) {
      if (-not $personIds.Contains($sid)) { $errors.Add("Unknown person id in nameAudit.sources: $sid") }
    }
  }

  # Collect papers and member references
  $paperIds = [System.Collections.Generic.List[string]]::new()
  foreach ($m in [regex]::Matches($papersBlock, "id:'([^']+)',\s*short:'([^']+)'")) {
    $paperIds.Add($m.Groups[1].Value)
  }
  $usedPeople = [System.Collections.Generic.HashSet[string]]::new()
  foreach ($mm in [regex]::Matches($papersBlock, "\{id:'([^']+)',\s*role:'([^']+)'")) {
    $mid = $mm.Groups[1].Value
    [void]$usedPeople.Add($mid)
    if (-not $personIds.Contains($mid)) {
      $errors.Add("Paper member references missing person id: $mid")
    }
  }
  foreach ($pidVal in $personIds) {
    if (-not $usedPeople.Contains($pidVal)) {
      $warnings.Add("Unused person in data.js: $pidVal")
    }
  }

  # Verify curated sky images for galaxy and each seed paper
  $skyTargets = @('galaxy') + $paperIds
  foreach ($sid in $skyTargets) {
    foreach ($preset in @('nebula', 'field')) {
      $skyFile = Join-Path $root "assets\skies\$sid-$preset.webp"
      if (-not (Test-Path -LiteralPath $skyFile)) {
        $warnings.Add("Missing curated sky image: assets/skies/$sid-$preset.webp")
      }
    }
  }

  Write-Host ("  Seed papers : {0}" -f $paperIds.Count)
  Write-Host ("  Seed people : {0} ({1} verified Han, {2} international, {3} unverified)" -f $personIds.Count, $hanPeople.Count, $intlPeople.Count, $unverifiedPeople.Count)
}

Write-Host ''
if ($warnings.Count -gt 0) {
  Write-Host 'Warnings:' -ForegroundColor Yellow
  foreach ($w in $warnings) { Write-Host "  - $w" -ForegroundColor Yellow }
}
if ($errors.Count -gt 0) {
  Write-Host 'Errors:' -ForegroundColor Red
  foreach ($e in $errors) { Write-Host "  - $e" -ForegroundColor Red }
  exit 1
}
Write-Host 'All checks passed.' -ForegroundColor Green

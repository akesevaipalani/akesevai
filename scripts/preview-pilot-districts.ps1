# Read-only preview for the five approved Tamil Nadu pilot district sources.
# Requires an existing AK E-Sevai Admin session token. The token is prompted securely,
# kept only in process memory, and is never written to the report or console.
# All requests are pinned to the staging API and use strict dry-run mode.

$ErrorActionPreference = 'Stop'

if ($PSVersionTable.PSVersion.Major -lt 5) {
    throw 'PowerShell 5.1 or newer is required.'
}

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$apiUrl = 'https://akesevai-staging-api-jqp2.onrender.com/api/notifications/ingest-job'
$sourceKeys = @(
    'dist_dindigul_collectorate',
    'dist_chennai_collectorate',
    'dist_coimbatore_collectorate',
    'dist_tiruchirappalli_collectorate',
    'dist_madurai_collectorate'
)

$secureToken = Read-Host 'Enter your existing AK E-Sevai Admin token (input is hidden)' -AsSecureString
if (-not $secureToken -or $secureToken.Length -eq 0) {
    throw 'Admin token is required.'
}

$adminToken = [System.Net.NetworkCredential]::new('', $secureToken).Password
$headers = @{
    'x-admin-token' = $adminToken
    'Accept' = 'application/json'
}

$reportDir = Join-Path $env:TEMP ('akesevai-district-preview-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $reportDir -Force | Out-Null
$summaryRows = @()

try {
    foreach ($sourceKey in $sourceKeys) {
        Write-Host ("Previewing {0} ..." -f $sourceKey)

        $body = @{
            sourceKey = $sourceKey
            includeDistricts = $true
            dryRun = $true
            previewDisabledSources = $true
            maxSources = 1
        } | ConvertTo-Json -Compress

        try {
            $response = Invoke-RestMethod -Uri $apiUrl -Method Post -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec 90
            $sourceResult = $null
            if ($response.summary -and $response.summary.sourceResults) {
                $property = $response.summary.sourceResults.PSObject.Properties[$sourceKey]
                if ($property) { $sourceResult = $property.Value }
            }

            $report = [ordered]@{
                checkedAtIst = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
                sourceKey = $sourceKey
                success = [bool]$response.success
                dryRun = [bool]$response.dryRun
                readOnly = [bool]$response.readOnly
                persisted = [bool]$response.persisted
                status = $response.summary.status
                sourcesAttempted = $response.summary.sourcesAttempted
                sourcesSucceeded = $response.summary.sourcesSucceeded
                sourcesFailed = $response.summary.sourcesFailed
                itemsFound = $sourceResult.itemsFound
                sourceResult = $sourceResult
                errors = $response.summary.errors
            }

            $reportPath = Join-Path $reportDir ($sourceKey + '.json')
            $report | ConvertTo-Json -Depth 20 | Set-Content -Path $reportPath -Encoding UTF8

            $summaryRows += [pscustomobject]@{
                Source = $sourceKey
                Status = $response.summary.status
                Attempted = $response.summary.sourcesAttempted
                Succeeded = $response.summary.sourcesSucceeded
                Failed = $response.summary.sourcesFailed
                ItemsFound = $sourceResult.itemsFound
                Persisted = $response.persisted
                Report = $reportPath
            }

            Write-Host ("  Status={0}; Items={1}; Persisted={2}" -f $response.summary.status, $sourceResult.itemsFound, $response.persisted)
        }
        catch {
            $message = $_.Exception.Message
            $summaryRows += [pscustomobject]@{
                Source = $sourceKey
                Status = 'request_failed'
                Attempted = 0
                Succeeded = 0
                Failed = 1
                ItemsFound = 0
                Persisted = 'not_confirmed'
                Report = $message
            }
            Write-Warning ("{0}: {1}" -f $sourceKey, $message)

            if ($message -match '\b(401|403)\b') {
                throw 'Admin authorization failed. No further district requests were sent.'
            }
        }

        Start-Sleep -Seconds 2
    }

    $summaryPath = Join-Path $reportDir 'summary.csv'
    $summaryRows | Export-Csv -Path $summaryPath -NoTypeInformation -Encoding UTF8
    Write-Host ''
    $summaryRows | Format-Table -AutoSize
    Write-Host ("Reports saved to: {0}" -f $reportDir)
    Write-Host 'Confirm every row reports Persisted=False before using any extracted notice.'
}
finally {
    $headers.Clear()
    $adminToken = $null
    $secureToken.Dispose()
}

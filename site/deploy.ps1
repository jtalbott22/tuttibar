<#
  Publishes the built site to S3 and refreshes CloudFront.

    .\deploy.ps1              upload the new site, leave old files alone
    .\deploy.ps1 -RemoveOld   also delete the old WordPress files (after a backup)
    .\deploy.ps1 -DryRun      show what would happen, change nothing

  Needs the AWS CLI, signed in to the account that owns the site (aws login).
#>
param([string]$Domain = 'tuttibar.com', [string]$Bucket, [string]$DistributionId, [switch]$RemoveOld, [switch]$DryRun, [switch]$Yes)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Invoke-Aws { $out = aws @args; if ($LASTEXITCODE) { throw "aws $($args[0..1] -join ' ') failed" }; $out }

# Only these are ever deleted: folders and files that WordPress wrote.
$old = 'wp-content/', 'wp-includes/', 'wp-json/', 'wp-admin/', 'comments/', 'feed/', 'xmlrpc.php'

if (-not $DistributionId -or -not $Bucket) {
  $dists = (Invoke-Aws cloudfront list-distributions --output json | Out-String | ConvertFrom-Json).DistributionList.Items
  $dist = $dists | Where-Object { $_.Aliases.Items -contains $Domain } | Select-Object -First 1
  if (-not $dist) { throw "No CloudFront distribution in this account serves $Domain. Is this the right AWS account?" }
  $DistributionId = $dist.Id
  if (-not $Bucket) { $Bucket = ($dist.Origins.Items[0].DomainName -split '\.s3[.-]')[0] }
}
Write-Host "Site:   $Domain`nBucket: $Bucket`nCDN:    $DistributionId"

npm run build; if ($LASTEXITCODE) { throw 'Build failed' }

if ($DryRun) {
  Invoke-Aws s3 sync dist "s3://$Bucket" --dryrun
  if ($RemoveOld) { foreach ($p in $old) { Invoke-Aws s3 rm "s3://$Bucket/$p" --recursive --dryrun } }
  Write-Host 'Dry run only. Nothing changed.'; return
}

$what = if ($RemoveOld) { 'replace the live site AND delete the old WordPress files' } else { 'replace the live site' }
if (-not $Yes -and (Read-Host "This will $what. A backup is saved first. Type yes to go on") -ne 'yes') { Write-Host 'Stopped.'; return }

# Backup goes outside the repo so it can never be committed.
$backup = Join-Path (Resolve-Path ..\..) "backup-$Domain-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory $backup | Out-Null
Invoke-Aws s3 ls "s3://$Bucket" --recursive | Set-Content "$backup-files.txt"
Invoke-Aws s3 sync "s3://$Bucket" $backup --only-show-errors
Write-Host "Backup: $backup"

# Fingerprinted files can be cached for good. Everything else is checked often.
Invoke-Aws s3 sync dist/assets "s3://$Bucket/assets" --cache-control 'public,max-age=31536000,immutable' --only-show-errors
Invoke-Aws s3 sync dist "s3://$Bucket" --exclude 'assets/*' --exclude '*.glb' --cache-control 'public,max-age=300' --only-show-errors
Invoke-Aws s3 cp dist/models "s3://$Bucket/models" --recursive --exclude '*' --include '*.glb' --content-type model/gltf-binary --cache-control 'public,max-age=3600' --only-show-errors

if ($RemoveOld) { foreach ($p in $old) { Invoke-Aws s3 rm "s3://$Bucket/$p" --recursive --only-show-errors } }

Invoke-Aws cloudfront create-invalidation --distribution-id $DistributionId --paths '/*' | Out-Null
Write-Host "Done. https://$Domain will show the new site in a minute or two."

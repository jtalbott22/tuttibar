<#
  Publishes the built site to S3 and refreshes CloudFront.

    .\deploy.ps1              upload the new site, leave old files alone
    .\deploy.ps1 -RemoveOld   also delete the old WordPress files (after a backup)
    .\deploy.ps1 -DryRun      show what would happen, change nothing

  Needs the AWS CLI, signed in to the account that owns the site (aws login).
  PowerShell 7.
#>
param([string]$Domain = 'tuttibar.com', [string]$Bucket, [string]$DistributionId, [switch]$RemoveOld, [switch]$DryRun, [switch]$Yes)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Invoke-Aws { $out = aws @args; if ($LASTEXITCODE) { throw "aws $($args[0..1] -join ' ') failed" }; $out }

# Only keys WordPress wrote are ever deleted. Anything else in the bucket is left alone and listed.
$wordpress = '^(wp-(content|includes|json|admin)|comments|feed|author|brand|category|product|product-category|shop|about|blog|cart|checkout|my-account|refund_returns|privacy-policy-2|hello-world|patent-pending|install-instructions-how-to|setup-installation-instructions|ride-with-tuttibar-dont-get-hit-by-trains|this-bar-wont-drop-stuff|what-is-a-tuttibar|why-cyclists-hate-bike-speakers-and-when-they-actually-make-sense)/|^index\.html\?p=\d+\.html$|^xmlrpc\.php'

if (-not $DistributionId -or -not $Bucket) {
  $dists = (Invoke-Aws cloudfront list-distributions --output json | Out-String | ConvertFrom-Json).DistributionList.Items
  $dist = $dists | Where-Object { $_.Aliases.Items -contains $Domain } | Select-Object -First 1
  if (-not $dist) { throw "No CloudFront distribution in this account serves $Domain. Is this the right AWS account?" }
  $DistributionId = $dist.Id
  if (-not $Bucket) { $Bucket = ($dist.Origins.Items[0].DomainName -split '\.s3[.-]')[0] }
}
Write-Host "Site:   $Domain`nBucket: $Bucket`nCDN:    $DistributionId"

npm run build; if ($LASTEXITCODE) { throw 'Build failed' }

# What is there now, and what the new site consists of. Pages in folders are stored twice,
# as "about/index.html" and as "about/", because the CDN asks S3 for exactly the path it was given.
$have = @((Invoke-Aws s3api list-objects-v2 --bucket $Bucket --query 'Contents[].{Key:Key,Size:Size}' --output json | Out-String | ConvertFrom-Json))
$root = (Resolve-Path dist).Path.Length + 1
$new = Get-ChildItem dist -Recurse -File | ForEach-Object { $_.FullName.Substring($root).Replace('\', '/') }
$pages = $new | Where-Object { $_ -like '*/index.html' } | ForEach-Object { $_ -replace 'index\.html$', '' }
$stale = @($have.Key | Where-Object { $_ -notin $new -and $_ -notin $pages })
$delete = @($stale | Where-Object { $_ -cmatch $wordpress }); $keep = @($stale | Where-Object { $_ -cnotmatch $wordpress })
Write-Host "In the bucket: $($have.Count) files. New site: $($new.Count) files plus $($pages.Count) folder pages."
if ($RemoveOld) { Write-Host "Old WordPress files to delete: $($delete.Count)" }
if ($keep) { Write-Host "Not part of the site and left alone:`n  $($keep -join "`n  ")" }

if ($DryRun) { if ($RemoveOld) { $delete }; Write-Host 'Dry run only. Nothing changed.'; return }

$what = if ($RemoveOld) { "replace the live site AND delete $($delete.Count) old WordPress files" } else { 'replace the live site' }
if (-not $Yes -and (Read-Host "This will $what. A backup is saved first. Type yes to go on") -ne 'yes') { Write-Host 'Stopped.'; return }

# Backup goes outside the repo so it can never be committed. Windows can't store names with "?" or a
# trailing "/", so those are saved under numbered names with a manifest of their real keys.
$backup = Join-Path (Resolve-Path ..\..) "backup-$Domain-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory "$backup\files", "$backup\special" | Out-Null
Invoke-Aws s3 sync "s3://$Bucket" "$backup\files" --exclude '*[?]*' --only-show-errors
$n = 0; $special = @($have | Where-Object { $_.Key -match '[?]|/$' } | ForEach-Object { [pscustomobject]@{ File = '{0:d4}.bin' -f $n++; Key = $_.Key; Size = $_.Size } })
$special | ForEach-Object -ThrottleLimit 8 -Parallel { aws s3api get-object --bucket $using:Bucket --key $_.Key "$using:backup\special\$($_.File)" | Out-Null }
$have | ConvertTo-Json | Set-Content "$backup\all-keys.json"; $special | ConvertTo-Json | Set-Content "$backup\special.json"
$bad = @($have | Where-Object {
  $k = $_; $f = ($special | Where-Object Key -ceq $k.Key).File
  $p = if ($f) { "$backup\special\$f" } else { "$backup\files\$($k.Key)" }
  -not (Test-Path -LiteralPath $p -PathType Leaf) -or (Get-Item -LiteralPath $p).Length -ne $k.Size })
if ($bad) { throw "Backup is missing or damaged for $($bad.Count) files, so nothing was changed. First: $($bad[0].Key)" }
Write-Host "Backup complete and checked, $($have.Count) files: $backup"

# Fingerprinted files can be cached for good. Everything else is checked often.
$types = @{ js = 'text/javascript'; css = 'text/css'; woff2 = 'font/woff2'; glb = 'model/gltf-binary'; webp = 'image/webp'; svg = 'image/svg+xml'; json = 'application/json'; html = 'text/html; charset=utf-8'; mp4 = 'video/mp4'; jpg = 'image/jpeg'; txt = 'text/plain; charset=utf-8'; xml = 'application/xml' }
$unknown = $new | ForEach-Object { [IO.Path]::GetExtension($_).TrimStart('.') } | Sort-Object -Unique | Where-Object { -not $types[$_] }
if ($unknown) { throw "Add a content type for: $unknown" }
# html goes last, so no page ever points at files that aren't there yet
foreach ($ext in @($types.Keys | Where-Object { $_ -ne 'html' }) + 'html') {
  Invoke-Aws s3 cp dist "s3://$Bucket" --recursive --exclude '*' --include "*.$ext" --exclude 'assets/*' --content-type $types[$ext] --cache-control 'public,max-age=300' --only-show-errors
  if ($ext -ne 'html') { Invoke-Aws s3 cp dist/assets "s3://$Bucket/assets" --recursive --exclude '*' --include "*.$ext" --content-type $types[$ext] --cache-control 'public,max-age=31536000,immutable' --only-show-errors }
}
foreach ($p in $pages) { Invoke-Aws s3api put-object --bucket $Bucket --key $p --body "dist/${p}index.html" --content-type $types.html --cache-control 'public,max-age=300' | Out-Null }

if ($RemoveOld -and $delete) {
  for ($i = 0; $i -lt $delete.Count; $i += 500) {
    $batch = Join-Path $backup "deleted-$i.json"
    @{ Quiet = $true; Objects = @($delete[$i..([math]::Min($i + 499, $delete.Count - 1))] | ForEach-Object { @{ Key = $_ } }) } | ConvertTo-Json -Depth 4 | Set-Content $batch
    $r = Invoke-Aws s3api delete-objects --bucket $Bucket --delete "file://$batch" | Out-String
    if ($r -match '"Errors"') { throw "Some files could not be deleted: $r" }
  }
  Write-Host "Deleted $($delete.Count) old WordPress files."
}

Invoke-Aws cloudfront create-invalidation --distribution-id $DistributionId --paths '/*' | Out-Null
Write-Host "Done. https://$Domain will show the new site in a minute or two."

# Làm sạch CSDL staging và dựng dữ liệu hội đồng, chạy từ laptop.
#
#   .\scripts\reset-defense.ps1                     # hỏi xác nhận rồi làm sạch + dựng dữ liệu
#   .\scripts\reset-defense.ps1 -RealPrices         # giữ giá của seed gốc thay vì giá demo 5.000đ
#   .\scripts\reset-defense.ps1 -Check              # chỉ kiểm kịch bản, không đổi dữ liệu
#   .\scripts\reset-defense.ps1 -Restore /home/azureuser/backup-before-defense-....sql.gz
#
# Chép hai file infra/staging/reset-defense.sh và scripts/seed-defense.ts lên VM rồi chạy, nên dùng được cả
# khi bản đang deploy chưa có chúng. Chi tiết: docs/DEPLOY_STAGING.md mục "Chuẩn bị dữ liệu hội đồng".
param(
  [switch]$Check,
  [switch]$RealPrices,
  [string]$Restore,
  [string]$VmHost = 'azureuser@104.208.90.228',
  [string]$KeyFile = "$HOME\.ssh\scentstation_key.pem"
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$repo = Split-Path $PSScriptRoot -Parent
$remoteDir = 'scentstation-defense'
$ssh = @('-i', $KeyFile, '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=20')

$remoteArgs = @()
if ($Check) { $remoteArgs += '--check' }
if ($RealPrices) { $remoteArgs += '--real-prices' }
if ($Restore) {
  if ($Restore -notmatch '^[\w./~-]+$') { throw "Duong dan ban sao luu khong hop le: $Restore" }
  $remoteArgs += @('--restore', $Restore)
}

& ssh @ssh $VmHost "mkdir -p $remoteDir"
if ($LASTEXITCODE -ne 0) { throw 'Khong ket noi duoc VM. Kiem tra mang va file khoa SSH.' }
& scp -q @ssh (Join-Path $repo 'infra\staging\reset-defense.sh') (Join-Path $repo 'scripts\seed-defense.ts') "${VmHost}:$remoteDir/"
if ($LASTEXITCODE -ne 0) { throw 'Khong chep duoc script len VM.' }

# Git tren Windows co the checkout CRLF; bash tren VM khong chay duoc file co ky tu CR.
$command = "sed -i 's/\r`$//' $remoteDir/reset-defense.sh && bash $remoteDir/reset-defense.sh $($remoteArgs -join ' ')"
& ssh -t @ssh $VmHost $command
exit $LASTEXITCODE

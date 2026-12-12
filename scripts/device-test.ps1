param(
  [string]$Port,
  [switch]$List
)

$ErrorActionPreference = 'Stop'
$ports = @([System.IO.Ports.SerialPort]::GetPortNames() | Sort-Object)
if ($List) {
  if ($ports.Count -eq 0) { Write-Host 'Khong tim thay cong COM.' }
  else { $ports | ForEach-Object { Write-Output $_ } }
  return
}
if (-not $Port) {
  if ($ports.Count -ne 1) {
    throw "Hay chon cong: npm run device:test -- -Port COM5. Cong hien co: $($ports -join ', ')"
  }
  $Port = $ports[0]
}
if ($Port -notmatch '^COM[0-9]+$') { throw 'Cong phai co dang COM5.' }
if ([Console]::IsInputRedirected) { throw 'Can chay trong terminal tuong tac.' }

$serial = New-Object System.IO.Ports.SerialPort $Port, 115200, None, 8, One
$serial.DtrEnable = $false
$serial.RtsEnable = $false
$serial.NewLine = "`n"
$serial.WriteTimeout = 1000
$line = ''
try {
  $serial.Open()
  Write-Host "Da mo $Port, 115200 baud. Dong Serial Monitor Arduino neu cong dang ban."
  Write-Host 'Lenh: I2CSCAN | WIFI | WIFISCAN | TEST ON | CYCLE 1 2000 | LIGHT 1 1000 | SET 1 500 | RUN 1 | PRIME 1 10000 | SHOW | STOP | TEST OFF'
  Write-Host 'CYCLE 1 2000: den cho, nha roi nhan dung nut 1 de chay bom/van 2 giay, mot lan.'
  Write-Host 'FLOW 1 30: tong 30 giay bom ON theo nhip 2s, nghi 0.5s. FLOW 1 FOREVER: lap den STOP.'
  Write-Host 'REPEAT 1: bom/van slot 1 lap theo thoi gian slot (mac dinh 0.1s), nghi 0.5s, dem luot den STOP.'
  Write-Host 'REPEAT 1 250: moi luot bom 250 ms, nghi 0.5s, lap va dem den STOP; khong doi cau hinh slot.'
  Write-Host 'LIGHT chi thu den (1-3000 ms). RUN/PRIME chay bom va van cung kenh. EXIT hoac Esc de thoat.'
  Write-Host 'Mot so board reset khi mo COM: cho thong bao khoi dong roi gui TEST ON.'
  while ($true) {
    $received = $serial.ReadExisting()
    if ($received) { [Console]::Write($received) }
    if ([Console]::KeyAvailable) {
      $key = [Console]::ReadKey($true)
      if ($key.Key -eq [ConsoleKey]::Escape) { break }
      if ($key.Key -eq [ConsoleKey]::Enter) {
        [Console]::WriteLine()
        $command = $line.Trim().ToUpperInvariant()
        $line = ''
        if ($command -eq 'EXIT') { break }
        if ($command -match '^(TEST (ON|OFF)|I2CSCAN|WIFI|WIFISCAN|SHOW|STOP|RUN [1-5]|REPEAT [1-5]( ([1-9][0-9]{0,2}|[12][0-9]{3}|3[0-4][0-9]{2}))?|FLOW [1-5] ([0-9]{1,7}|FOREVER)|CYCLE [1-5] [0-9]{1,4}|LIGHT [1-5] [0-9]{1,4}|SET [1-5] [0-9]{1,4}|PRIME [1-5] [0-9]{1,5})$') {
          $serial.WriteLine($command)
        } elseif ($command) {
          Write-Host 'Lenh khong hop le. Vi du: TEST ON, CYCLE 1 2000, LIGHT 1 1000, RUN 1, STOP, EXIT.'
        }
      } elseif ($key.Key -eq [ConsoleKey]::Backspace) {
        if ($line.Length -gt 0) {
          $line = $line.Substring(0, $line.Length - 1)
          [Console]::Write("`b `b")
        }
      } elseif (-not [char]::IsControl($key.KeyChar) -and $line.Length -lt 63) {
        $line += $key.KeyChar
        [Console]::Write($key.KeyChar)
      }
    }
    Start-Sleep -Milliseconds 20
  }
} finally {
  if ($serial.IsOpen) {
    try {
      # Best effort only: firmware/hardware timeout remains necessary on USB loss.
      $serial.WriteLine('STOP')
      $serial.WriteLine('TEST OFF')
    } catch { Write-Warning 'Khong gui duoc STOP; kiem tra bom tai thiet bi.' }
    $serial.Close()
  }
  $serial.Dispose()
}

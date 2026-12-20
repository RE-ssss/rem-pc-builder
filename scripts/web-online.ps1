param(
  [int]$Port = 4180
)
$ErrorActionPreference = 'Continue'
$Project = Split-Path -Parent $PSScriptRoot
$Node = "C:\Users\Administrator.DESKTOP-04EQQUP\.dsh\dsh-runtimes\dsh-next-primary-runtime\dependencies\node\bin\node.exe"
$Ssh = "C:\WINDOWS\System32\OpenSSH\ssh.exe"
$Desktop = [Environment]::GetFolderPath('Desktop')
$Shortcut = Join-Path $Desktop 'Rem装机参谋-在线网页版.url'
$Tools = Join-Path $Project 'tools'
New-Item -ItemType Directory -Force -Path $Tools | Out-Null
$Log = Join-Path $Tools 'web-online.log'

function Write-Log([string]$Message) {
  $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  Add-Content -Path $Log -Value "[$ts] $Message" -Encoding UTF8
}

function Test-PortOpen([int]$p) {
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $iar = $client.BeginConnect('127.0.0.1', $p, $null, $null)
    if (-not $iar.AsyncWaitHandle.WaitOne(800, $false)) { $client.Close(); return $false }
    $client.EndConnect($iar)
    $client.Close()
    return $true
  } catch { return $false }
}

function Start-WebServer {
  if (Test-PortOpen $Port) { Write-Log "web server already listening on $Port"; return }
  $so = Join-Path $Tools 'web-server.log'
  $se = Join-Path $Tools 'web-server.err.log'
  $env:PORT = "$Port"
  Start-Process -FilePath $Node -ArgumentList @((Join-Path $Project 'scripts\serve-web.mjs'), "$Port") -WorkingDirectory $Project -RedirectStandardOutput $so -RedirectStandardError $se -PassThru -WindowStyle Hidden | Out-Null
  Write-Log "web server started on $Port"
  Start-Sleep -Seconds 2
}

function Start-Tunnel {
  $out = Join-Path $Tools 'tinyfi_out.log'
  $err = Join-Path $Tools 'tinyfi_err.log'
  Remove-Item $out, $err -ErrorAction SilentlyContinue
  $args = @('-tt','-o','StrictHostKeyChecking=no','-o','UserKnownHostsFile=NUL','-o','ConnectTimeout=15','-o','ServerAliveInterval=20','-o','ExitOnForwardFailure=yes','-R',"80:127.0.0.1:$Port",'tinyfi.sh')
  $p = Start-Process -FilePath $Ssh -ArgumentList $args -RedirectStandardOutput $out -RedirectStandardError $err -PassThru -WindowStyle Hidden
  Set-Content -Path (Join-Path $Tools 'tinyfi.pid') -Value $p.Id -Encoding ASCII
  $url = $null
  for ($i = 0; $i -lt 40 -and -not $url; $i++) {
    Start-Sleep -Milliseconds 500
    if ($p.HasExited) { break }
    if (Test-Path $out) {
      $raw = Get-Content $out -Raw -ErrorAction SilentlyContinue
      if ($raw) {
        $m = [regex]::Match($raw, 'https://[a-z0-9-]+\.tinyfi\.sh')
        if ($m.Success) { $url = $m.Value }
      }
    }
  }
  if ($url) {
    Write-Log "tunnel url $url"
    $sc = "[InternetShortcut]`r`nURL=$url/`r`nIconIndex=0`r`n"
    Set-Content -Path $Shortcut -Value $sc -Encoding ASCII
  } else {
    Write-Log "tunnel started (pid=$($p.Id)) but url not ready yet"
  }
  return $p
}

Start-WebServer
$tunnel = Start-Tunnel

while ($true) {
  Start-Sleep -Seconds 5
  if (-not (Test-PortOpen $Port)) {
    Write-Log "web server stopped; restarting"
    Start-WebServer
  }
  if ($null -eq $tunnel -or $tunnel.HasExited) {
    Write-Log "tunnel exited; restarting"
    Start-Sleep -Seconds 2
    $tunnel = Start-Tunnel
  }
}


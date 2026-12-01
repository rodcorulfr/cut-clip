param([Parameter(Mandatory)][string]$Url)
# Updates the Webhook URL of the user's Kick app on kick.com/settings/developer.
# Kick has no API for it. Cut Clip opens Chrome normally (its own kick-chrome profile, without remote
# debugging, which Cloudflare and Google block) and fills the form through Windows UI Automation.
# It never solves challenges or types credentials: when Kick asks for login or a challenge, it stops.
# Prints one JSON line: {"ok":true} or {"ok":false,"reason":"login|challenge|layout|browser","error":"..."}.

$ErrorActionPreference = 'Stop'
if ($Url -notmatch '^https://[a-z0-9.-]+/webhook/kick$') { throw 'URL invalida.' }

function Out-Result($ok, $reason, $message) {
  $o = [ordered]@{ ok = $ok }
  if ($reason) { $o.reason = $reason; $o.error = $message }
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress))
}

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$Scope = [System.Windows.Automation.TreeScope]
$Types = [System.Windows.Automation.ControlType]
$Any = [System.Windows.Automation.Condition]::TrueCondition

$project = Split-Path -Parent $PSScriptRoot
$profileDir = Join-Path $project 'dados\kick-chrome'
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (!$chrome) { Out-Result $false 'browser' 'Instale o Google Chrome.'; exit 1 }

function Get-KickWindow {
  $cond = New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty, 'Chrome_WidgetWin_1')
  $A::RootElement.FindAll($Scope::Children, $cond) | Where-Object { $_.Current.Name -match '^(Developer - KICK|Um momento|Just a moment|KICK)' } | Select-Object -First 1
}
function Find-Named($root, $name, $type) {
  $root.FindAll($Scope::Descendants, $Any) | Where-Object { $_.Current.Name -eq $name -and $_.Current.ControlType -eq $type } | Select-Object -First 1
}
function Wait-For([scriptblock]$probe, [int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  do { $r = & $probe; if ($r) { return $r }; Start-Sleep -Milliseconds 500 } while ((Get-Date) -lt $deadline)
}
# The page re-renders while loading, so a click can hit a stale element; try a few times.
function Invoke-Element($e) {
  # A button below the visible part of the page cannot be clicked; scroll to it first.
  try { $e.GetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView(); Start-Sleep -Milliseconds 400 } catch { }
  for ($i = 0; $i -lt 4; $i++) {
    try { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); return } catch { Start-Sleep -Milliseconds 700 }
  }
  # Last resort: focus the button and press Enter, like the keyboard would.
  Add-Type -AssemblyName System.Windows.Forms
  $e.SetFocus(); Start-Sleep -Milliseconds 300
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
}
function Get-Value($e) { $e.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value }

# Opens centered on the second monitor (the primary one when there is only one), so errors are easy to see.
Add-Type -AssemblyName System.Windows.Forms
$screen = [System.Windows.Forms.Screen]::AllScreens | Sort-Object Primary | Select-Object -First 1
$area = $screen.WorkingArea
$width = [Math]::Min(1280, $area.Width); $height = [Math]::Max(600, $area.Height - 60)
$left = $area.X + [int](($area.Width - $width) / 2); $top = $area.Y + [int](($area.Height - $height) / 2)
Start-Process $chrome -ArgumentList "--user-data-dir=$profileDir", '--no-first-run', '--no-default-browser-check',
  '--force-renderer-accessibility', '--new-window', "--window-position=$left,$top", "--window-size=$width,$height",
  'https://kick.com/settings/developer'

$window = $null
try {
  $view = Wait-For {
    $w = Get-KickWindow
    if ($w) { $script:window = $w; Find-Named $w 'Ver' $Types::Button }
  } 45
  if (!$view) {
    if ($window -and $window.Current.Name -match 'momento|moment') { Out-Result $false 'challenge' 'A Kick pediu uma verificacao de seguranca. Abra o Chrome do Cut Clip e conclua.'; exit 3 }
    if ($window -and (Find-Named $window 'Entrar' $Types::Button)) { Out-Result $false 'login' 'Entre na Kick no Chrome do Cut Clip.'; exit 2 }
    Out-Result $false 'layout' 'A pagina Developer da Kick nao mostrou o app.'; exit 4
  }
  # A click before the page finishes loading is ignored, so click again until the app opens.
  $edit = $null
  for ($try = 0; $try -lt 6 -and !$edit; $try++) {
    $view = Find-Named $window 'Ver' $Types::Button
    if ($view) { $step = 'Ver'; Invoke-Element $view }
    $edit = Wait-For { Find-Named $window 'Editar' $Types::Button } 4
  }
  if (!$edit) { Out-Result $false 'layout' 'Botao Editar nao encontrado.'; exit 4 }
  # Already saved (Kick keeps "Salvar" inactive when nothing changed).
  $current = Find-Named $window 'https://webhookurl.com' $Types::Edit
  if ($current -and (Get-Value $current) -eq $Url) { Out-Result $true; exit 0 }
  $step = 'Editar'; Invoke-Element $edit
  # The view mode shows the same field read-only; wait for the editable one.
  $field = Wait-For {
    $f = Find-Named $window 'https://webhookurl.com' $Types::Edit
    if ($f -and !$f.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.IsReadOnly) { $f }
  } 15
  if (!$field) { Out-Result $false 'layout' 'Campo Webhook URL nao encontrado.'; exit 4 }
  $toggle = Find-Named $window 'Ativar webhooks' $Types::Button
  try {
    $tp = $toggle.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
    if ($tp.Current.ToggleState -ne 'On') { $tp.Toggle() }
  } catch { }
  $field.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($Url)
  if ((Get-Value $field) -ne $Url) {
    # The page ignored the direct value; paste it like a person would, then restore the clipboard.
    Add-Type -AssemblyName System.Windows.Forms
    $previous = $null
    try { $previous = Get-Clipboard -Raw } catch { }
    Set-Clipboard -Value $Url
    $field.SetFocus()
    Start-Sleep -Milliseconds 300
    [System.Windows.Forms.SendKeys]::SendWait('^a')
    [System.Windows.Forms.SendKeys]::SendWait('^v')
    Start-Sleep -Milliseconds 500
    if ($null -ne $previous) { Set-Clipboard -Value $previous } else { Set-Clipboard -Value $null }
  }
  if ((Get-Value $field) -ne $Url) { Out-Result $false 'layout' 'Nao foi possivel preencher a Webhook URL.'; exit 4 }
  $save = Find-Named $window "Salvar altera$([char]0xE7)$([char]0xF5)es" $Types::Button
  if (!$save) { Out-Result $false 'layout' 'Botao Salvar alteracoes nao encontrado.'; exit 4 }
  $step = 'Salvar'; Invoke-Element $save
  # Back in view mode, the saved value shows in the same field.
  $saved = Wait-For {
    if (Find-Named $window 'Editar' $Types::Button) {
      $f = Find-Named $window 'https://webhookurl.com' $Types::Edit
      if ($f -and (Get-Value $f) -eq $Url) { $true }
    }
  } 20
  if (!$saved) { Out-Result $false 'layout' 'A Kick nao confirmou a nova Webhook URL.'; exit 4 }
  Out-Result $true
  exit 0
} catch {
  Out-Result $false 'layout' ('Falha ao preencher a pagina da Kick (' + $step + '): ' + $_.Exception.Message)
  exit 4
} finally {
  if ($window) { try { $window.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).Close() } catch { } }
}

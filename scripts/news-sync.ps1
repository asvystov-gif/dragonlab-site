# Weekly run of the news-sync agent (registered in Windows Task Scheduler as "DragonLab news-sync").
# Requires: this PC on, Chrome open with the Claude in Chrome extension connected, gh logged in.
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo
$logDir = Join-Path $repo 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("news-sync-{0:yyyy-MM-dd}.log" -f (Get-Date))

$allowed = @(
  'Read', 'Write', 'Edit', 'Glob', 'Grep', 'ToolSearch',
  'mcp__claude-in-chrome__*',
  'Bash(git checkout:*)', 'Bash(git pull:*)', 'Bash(git switch:*)', 'Bash(git add:*)',
  'Bash(git commit:*)', 'Bash(git push -u origin news-sync/*)', 'Bash(git status:*)', 'Bash(git diff:*)',
  'Bash(gh pr create:*)', 'Bash(gh pr list:*)',
  'Bash(python scripts/build_news.py:*)', 'Bash(mv:*)', 'Bash(ls:*)', 'Bash(mkdir:*)'
) -join ','

& "$env:USERPROFILE\.local\bin\claude.exe" -p `
  --agent news-sync `
  --allowedTools $allowed `
  "Онови стрічку новин сайту DragonLab за інструкцією агента news-sync. Наприкінці дай короткий підсумок." `
  *>&1 | Tee-Object -FilePath $log

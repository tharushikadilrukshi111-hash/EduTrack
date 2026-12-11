$base = "http://localhost:5000"
$script:pass = 0
$script:fail = 0

$cfg = @{}
Get-Content .env | ForEach-Object {
  if ($_ -match '^\s*([^#=\s]+)\s*=\s*(.*)$') { $cfg[$matches[1]] = $matches[2].Trim().Trim('"') }
}
if (-not $cfg['SEED_ADMIN_EMAIL'] -or -not $cfg['SEED_ADMIN_PASSWORD']) {
  "Add SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD to .env, then run: npm run seed"
  exit 1
}

function Login($role, $identifier, $password) {
  Invoke-RestMethod -Method Post -Uri "$base/api/auth/login" -ContentType "application/json" -Body (@{ role=$role; identifier=$identifier; password=$password } | ConvertTo-Json)
}
function Call($method, $path, $headers, $body) {
  if ($null -ne $body) {
    Invoke-RestMethod -Method $method -Uri "$base$path" -Headers $headers -ContentType "application/json" -Body ($body | ConvertTo-Json -Depth 5)
  } else {
    Invoke-RestMethod -Method $method -Uri "$base$path" -Headers $headers
  }
}
function AuthHeader($token) { @{ Authorization = "Bearer $token" } }
function Check($label, $ok) {
  if ($ok) { $script:pass++; "PASS - $label" } else { $script:fail++; "FAIL - $label" }
}
function ExpectStatus($label, $status, $block) {
  $got = "no error"
  try { & $block | Out-Null } catch {
    if ($_.Exception.Response) { $got = [int]$_.Exception.Response.StatusCode } else { $got = $_.Exception.Message }
  }
  Check "$label (expected $status, got $got)" ($got -eq $status)
}

try {
  $a = Login "admin" $cfg['SEED_ADMIN_EMAIL'] $cfg['SEED_ADMIN_PASSWORD']
  $t = Login "teacher" $cfg['SEED_TEACHER_EMAIL'] $cfg['SEED_TEACHER_PASSWORD']
} catch {
  "Login failed. Is the server running, and did you run npm run seed? " + $_.Exception.Message
  exit 1
}
$ah = AuthHeader $a.token
$th = AuthHeader $t.token
$stamp = Get-Date -Format "yyyyMMddHHmmss"
$email = "statstest$stamp@example.com"
$roles = @("student", "teacher", "parent", "admin")
# The server counts months in Sri Lanka time (UTC+05:30)
$thisMonth = [DateTime]::UtcNow.AddMinutes(330).ToString("yyyy-MM")

$s = Call Get "/api/admin/users/stats" $ah $null
Check "1. admin gets stats (not read as a user id)" ($null -ne $s.byRole -and $null -ne $s.months)

$roleSum = 0
foreach ($r in $roles) { $roleSum += $s.byRole.$r }
Check "2. counts for all four roles add up to the total" ($roleSum -eq $s.total)
Check "3. active + inactive = total" (($s.active + $s.inactive) -eq $s.total)

$months = @($s.months)
Check "4. six months, oldest first, ending with this month" ($months.Count -eq 6 -and $months[5].month -eq $thisMonth -and $months[0].month -lt $months[5].month)
$monthsOk = $true
foreach ($m in $months) {
  $sum = 0
  foreach ($r in $roles) { $sum += $m.$r }
  if ($sum -ne $m.total) { $monthsOk = $false }
}
Check "5. every month has all roles (0 when empty) and a matching total" $monthsOk

$all = Call Get "/api/admin/users" $ah $null
$teachers = Call Get "/api/admin/users?role=teacher" $ah $null
$off = Call Get "/api/admin/users?active=false" $ah $null
Check "6. numbers match the user list" ($all.total -eq $s.total -and $teachers.total -eq $s.byRole.teacher -and $off.total -eq $s.inactive)

# A new teacher shows up in the role count and in this month
$new = Call Post "/api/admin/users" $ah @{ name="Stats Teacher $stamp"; email=$email; role="teacher" }
$s2 = Call Get "/api/admin/users/stats" $ah $null
Check "7. new teacher counted in total and teachers" ($s2.total -eq ($s.total + 1) -and $s2.byRole.teacher -eq ($s.byRole.teacher + 1))
Check "8. new teacher counted in this month" ($s2.months[5].teacher -eq ($s.months[5].teacher + 1))

Call Patch "/api/admin/users/$($new.user.id)/status" $ah @{ isActive=$false } | Out-Null
$s3 = Call Get "/api/admin/users/stats" $ah $null
Check "9. deactivating moves one account from active to inactive" ($s3.inactive -eq ($s2.inactive + 1) -and $s3.active -eq ($s2.active - 1))

ExpectStatus "10. teacher cannot read stats" 403 { Call Get "/api/admin/users/stats" $th $null }
ExpectStatus "11. no token rejected" 401 { Call Get "/api/admin/users/stats" @{} $null }

# The test teacher stays deactivated, like in test-admin-users.ps1

""
"Result: $script:pass passed, $script:fail failed"

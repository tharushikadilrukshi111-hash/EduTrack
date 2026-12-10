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
$ah = @{ Authorization = "Bearer $($a.token)" }
$th = @{ Authorization = "Bearer $($t.token)" }
$stamp = Get-Date -Format "yyyyMMddHHmmss"
$email = "admintest$stamp@example.com"

Check "1. admin logs in" ($a.user.role -eq "admin")

$list = Call Get "/api/admin/users" $ah $null
Check "2. admin lists users" ($list.total -ge 2)

$teachers = Call Get "/api/admin/users?role=teacher" $ah $null
Check "3. role filter returns only teachers" ($teachers.count -ge 1 -and @($teachers.users | Where-Object { $_.role -ne "teacher" }).Count -eq 0)

$new = Call Post "/api/admin/users" $ah @{ name="Test Teacher $stamp"; email=$email; role="teacher" }
$id = $new.user.id
Check "4. admin creates teacher with temporary password" ($new.user.isActive -and $new.temporaryPassword.Length -ge 8)

$found = Call Get "/api/admin/users?search=$email" $ah $null
Check "5. search finds the new user" ($found.count -eq 1 -and $found.users[0].id -eq $id)

ExpectStatus "6. duplicate email rejected" 409 { Call Post "/api/admin/users" $ah @{ name="Dup"; email=$email; role="parent" } }
ExpectStatus "7. student role rejected here" 400 { Call Post "/api/admin/users" $ah @{ name="S"; email="s$email"; role="student" } }

$edited = Call Patch "/api/admin/users/$id" $ah @{ name="Edited Teacher" }
Check "8. admin edits name" ($edited.user.name -eq "Edited Teacher")

$newPassword = [Guid]::NewGuid().ToString("N")
Call Patch "/api/admin/users/$id" $ah @{ password=$newPassword } | Out-Null
$n = Login "teacher" $email $newPassword
$nh = @{ Authorization = "Bearer $($n.token)" }
Check "9. login works after password reset" ($n.user.id -eq $id)
ExpectStatus "10. old password rejected" 401 { Login "teacher" $email $new.temporaryPassword }

$off = Call Patch "/api/admin/users/$id/status" $ah @{ isActive=$false }
Check "11. admin deactivates user" ($off.user.isActive -eq $false)
ExpectStatus "12. deactivated user cannot log in" 403 { Login "teacher" $email $newPassword }
ExpectStatus "13. old token stops working at once" 401 { Call Get "/api/auth/me" $nh $null }

Call Patch "/api/admin/users/$id/status" $ah @{ isActive=$true } | Out-Null
Check "14. reactivated user can log in" ((Login "teacher" $email $newPassword).user.id -eq $id)

ExpectStatus "15. admin cannot deactivate own account" 400 { Call Patch "/api/admin/users/$($a.user.id)/status" $ah @{ isActive=$false } }
ExpectStatus "16. teacher cannot use admin APIs" 403 { Call Get "/api/admin/users" $th $null }
ExpectStatus "17. no token rejected" 401 { Call Get "/api/admin/users" @{} $null }
ExpectStatus "18. invalid id rejected" 400 { Call Get "/api/admin/users/abc" $ah $null }

# Leave the test account deactivated
Call Patch "/api/admin/users/$id/status" $ah @{ isActive=$false } | Out-Null

""
"Result: $script:pass passed, $script:fail failed"

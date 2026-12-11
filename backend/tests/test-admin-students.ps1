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
function Approve($id, $headers) { Call Post "/api/students/$id/approval" $headers @{} }
function FindStudent($list, $id) { @($list.students | Where-Object { $_.id -eq $id })[0] }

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
$codeShape = '^[A-Za-z0-9_-]{22}$'

# --- Admin registers, lists and views
$byAdmin = (Call Post "/api/students" $ah @{ name="Admin Student $stamp"; email="adminstudent$stamp@example.com"; dateOfBirth="2012-05-04"; phone="+94771234567" }).student
Check "1. admin registers a pending student with a registration number" ($byAdmin.activationStatus -eq "pending" -and $byAdmin.registrationNumber -match '^EDU-\d{4}-\d{4,}$' -and $byAdmin.canApprove)
ExpectStatus "2. same email again is refused" 409 { Call Post "/api/students" $ah @{ name="Duplicate"; email="adminstudent$stamp@example.com" } }

$byTeacher = (Call Post "/api/students" $th @{ name="Teacher Student $stamp"; email="teacherstudent$stamp@example.com" }).student
$adminList = Call Get "/api/students?search=$($byTeacher.registrationNumber)" $ah $null
Check "3. admin sees the teacher's student and may issue its code" ((FindStudent $adminList $byTeacher.id).canApprove -eq $true)
$one = Call Get "/api/students/$($byTeacher.id)" $ah $null
Check "4. admin views one student" ($one.student.registrationNumber -eq $byTeacher.registrationNumber -and $one.student.canApprove)

# --- Teacher rules are unchanged
$teacherView = Call Get "/api/students/$($byAdmin.id)" $th $null
Check "5. teacher cannot issue a code for a student they did not register" ($teacherView.student.canApprove -eq $false)
ExpectStatus "6. teacher approval of the admin's student is refused" 403 { Approve $byAdmin.id $th }
$own = (Call Post "/api/students" $th @{ name="Teacher Own $stamp" }).student
$ownCode = Approve $own.id $th
Check "7. teacher still issues a code for their own student" ($ownCode.code -match $codeShape)

# --- Admin issues codes for any pending or approved student
$first = Approve $byTeacher.id $ah
Check "8. admin issues a one-time code for the teacher's student" ($first.code -match $codeShape -and [DateTime]$first.expiresAt -gt (Get-Date).AddHours(23))
$second = Approve $byTeacher.id $ah
Check "9. asking again (approved student) gives a new code" ($second.code -match $codeShape -and $second.code -ne $first.code)
$afterApprove = Call Get "/api/students/$($byTeacher.id)" $ah $null
Check "10. the student is now approved" ($afterApprove.student.activationStatus -eq "approved")
$mine = Approve $byAdmin.id $ah
Check "11. admin issues a code for the student they registered" ($mine.code -match $codeShape)

# The newest code activates the account; the older one no longer works
$studentPassword = [Guid]::NewGuid().ToString("N")
ExpectStatus "12. the replaced code is refused" 403 { Call Post "/api/auth/student-activation" @{} @{ registrationNumber=$byTeacher.registrationNumber; code=$first.code; password=$studentPassword } }
$activated = Call Post "/api/auth/student-activation" @{} @{ registrationNumber=$byTeacher.registrationNumber; code=$second.code; password=$studentPassword }
Check "13. the student activates with the admin's code" ($activated.code -eq "activated")
ExpectStatus "14. no code for an activated student" 403 { Approve $byTeacher.id $ah }

# --- Other roles
$sl = Login "student" $byTeacher.registrationNumber $studentPassword
$sh = AuthHeader $sl.token
ExpectStatus "15. student cannot list students" 403 { Call Get "/api/students" $sh $null }
ExpectStatus "16. student cannot issue codes" 403 { Approve $byAdmin.id $sh }
$p = Call Post "/api/admin/users" $ah @{ name="Students Parent $stamp"; email="studentsparent$stamp@example.com"; role="parent" }
$pl = Login "parent" "studentsparent$stamp@example.com" $p.temporaryPassword
$ph = AuthHeader $pl.token
ExpectStatus "17. parent cannot list students" 403 { Call Get "/api/students" $ph $null }
ExpectStatus "18. parent cannot register students" 403 { Call Post "/api/students" $ph @{ name="Not allowed" } }
ExpectStatus "19. no token rejected" 401 { Call Get "/api/students" @{} $null }

# Test accounts stay in the database, like in test-admin-users.ps1

""
"Result: $script:pass passed, $script:fail failed"

$base = "http://localhost:5000"
$ErrorActionPreference = "Stop"

$cfg = @{}
Get-Content .env | ForEach-Object {
  if ($_ -match '^\s*([^#=\s]+)\s*=\s*(.*)$') { $cfg[$matches[1]] = $matches[2].Trim().Trim('"') }
}

function PostJson($path, $body, $headers = @{}) {
  Invoke-RestMethod -Method Post -Uri "$base$path" -Headers $headers -ContentType "application/json" -Body (ConvertTo-Json -InputObject $body)
}

function ExpectStatus($status, [scriptblock]$action) {
  try { & $action | Out-Null } catch {
    if ([int]$_.Exception.Response.StatusCode -eq $status) { return }
    throw
  }
  throw "Expected HTTP $status but the request succeeded."
}

$teacher = PostJson "/api/auth/login" @{ role="teacher"; identifier=$cfg['SEED_TEACHER_EMAIL']; password=$cfg['SEED_TEACHER_PASSWORD'] }
$headers = @{ Authorization = "Bearer $($teacher.token)" }
$legacy = PostJson "/api/auth/login" @{ role="student"; identifier=$cfg['SEED_STUDENT_REG']; password=$cfg['SEED_STUDENT_PASSWORD'] }
$studentHeaders = @{ Authorization = "Bearer $($legacy.token)" }
$email = "activation-$([Guid]::NewGuid().ToString('N'))@example.test"
$identity = @{ name="Activation test student"; email=$email; dateOfBirth="2010-05-14"; phone="+94771234567" }

"--- 1. register pending and verify legacy sign-ins"
$created = PostJson "/api/students" $identity $headers
$student = $created.student
if ($student.activationStatus -ne "pending" -or -not $student.canApprove -or $created.temporaryPassword) {
  throw "Registration did not return a pending profile without credentials."
}
$approvalPath = "/api/students/$($student.id)/approval"
$activationPath = "/api/auth/student-activation"
$password = [Guid]::NewGuid().ToString("N")
$activation = @{ registrationNumber=$student.registrationNumber; code=("A" * 22); password=$password }

"--- 2. reject duplicate email and teacher-supplied passwords"
ExpectStatus 409 { PostJson "/api/students" $identity $headers }
ExpectStatus 400 { PostJson "/api/students" @{ name="Unsupported password"; password=$password } $headers }

"--- 3. reject pending activation and login"
ExpectStatus 403 { PostJson $activationPath $activation }
ExpectStatus 401 { PostJson "/api/auth/login" @{ role="student"; identifier=$student.registrationNumber; password=$password } }

"--- 4. reject anonymous and Student approvals and Student registration"
ExpectStatus 401 { PostJson $approvalPath @{} }
ExpectStatus 403 { PostJson $approvalPath @{} $studentHeaders }
ExpectStatus 403 { PostJson "/api/students" $identity $studentHeaders }

if ($env:EDUTRACK_SECOND_TEACHER_EMAIL -and $env:EDUTRACK_SECOND_TEACHER_PASSWORD) {
  "--- 5. reject approval by another Teacher"
  $otherTeacher = PostJson "/api/auth/login" @{ role="teacher"; identifier=$env:EDUTRACK_SECOND_TEACHER_EMAIL; password=$env:EDUTRACK_SECOND_TEACHER_PASSWORD }
  $otherHeaders = @{ Authorization = "Bearer $($otherTeacher.token)" }
  ExpectStatus 403 { PostJson $approvalPath @{} $otherHeaders }
}

"--- 6. approve, verify list state, and rotate the activation code"
$first = PostJson $approvalPath @{} $headers
$students = Invoke-RestMethod -Uri "$base/api/students?search=$($student.registrationNumber)" -Headers $headers
if ($students.students[0].activationStatus -ne "approved" -or -not $students.students[0].canApprove -or
    ($students | ConvertTo-Json -Depth 8).Contains($first.code)) { throw "Unexpected approved list response." }
$second = PostJson $approvalPath @{} $headers
if ($first.code -eq $second.code -or [DateTimeOffset]::Parse($second.expiresAt) -le [DateTimeOffset]::UtcNow) {
  throw "Approval did not return a new, expiring code."
}
$activation.code = $first.code
ExpectStatus 403 { PostJson $activationPath $activation }

"--- 7. activate with the new code and reject reuse or reapproval"
$activation.code = $second.code
$completed = PostJson $activationPath $activation
if ($completed.code -ne "activated") { throw "Activation did not complete." }
ExpectStatus 403 { PostJson $activationPath $activation }
ExpectStatus 403 { PostJson $approvalPath @{} $headers }

"--- 8. sign in and verify activated profile"
$activated = PostJson "/api/auth/login" @{ role="student"; identifier=$student.registrationNumber; password=$password }
$detail = Invoke-RestMethod -Uri "$base/api/students/$($student.id)" -Headers $headers
if (-not $activated.token -or $detail.student.activationStatus -ne "activated" -or $detail.student.canApprove) {
  throw "Activated account or Teacher detail is incorrect."
}

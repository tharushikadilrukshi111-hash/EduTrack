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
    Invoke-RestMethod -Method $method -Uri "$base$path" -Headers $headers -ContentType "application/json" -Body ($body | ConvertTo-Json -Depth 6)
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
function Row($day, $id) { @($day.students | Where-Object { $_.studentId -eq $id })[0] }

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
# Attendance days follow Sri Lanka time (UTC+05:30)
$now = [DateTime]::UtcNow.AddMinutes(330)
$today = $now.ToString("yyyy-MM-dd")
$yesterday = $now.AddDays(-1).ToString("yyyy-MM-dd")
$tomorrow = $now.AddDays(1).ToString("yyyy-MM-dd")

# --- Setup: a class with three students, one student outside it, a student login and a parent
$cls = (Call Post "/api/classes" $th @{ name="Attendance $stamp"; subject="Mathematics"; fee=1000 }).class
$students = @()
foreach ($n in 1..4) {
  $students += (Call Post "/api/students" $th @{ name="Attendance Student $n $stamp"; email="att$n$stamp@example.com" }).student
}
$s1, $s2, $s3, $outsider = $students
foreach ($s in @($s1, $s2, $s3)) {
  Call Post "/api/classes/$($cls.id)/students" $th @{ registrationNumber=$s.registrationNumber } | Out-Null
}
$code = (Call Post "/api/students/$($s1.id)/approval" $th @{}).code
$studentPassword = [Guid]::NewGuid().ToString("N")
Call Post "/api/auth/student-activation" @{} @{ registrationNumber=$s1.registrationNumber; code=$code; password=$studentPassword } | Out-Null
$sh = AuthHeader (Login "student" $s1.registrationNumber $studentPassword).token
$p = Call Post "/api/parents" $th @{ name="Attendance Parent $stamp"; email="attparent$stamp@example.com"; registrationNumbers=@($s1.registrationNumber) }
$ph = AuthHeader (Login "parent" "attparent$stamp@example.com" $p.temporaryPassword).token
$classPath = "/api/attendance/classes/$($cls.id)"

# --- Marking a whole class
$first = Call Post "$classPath/sessions" $th @{ date=$yesterday; records=@(
  @{ studentId=$s1.id; status="present" },
  @{ studentId=$s2.id; status="absent"; note="Sick" },
  @{ studentId=$s3.id; status="late" }
) }
Check "1. teacher marks a whole class (3 new records)" ($first.created -eq 3 -and $first.summary.present -eq 1 -and $first.summary.absent -eq 1 -and $first.summary.late -eq 1)

$again = Call Post "$classPath/sessions" $th @{ date=$yesterday; records=@(
  @{ studentId=$s2.id; status="excused" },
  @{ studentId=$s3.id; status="present" }
) }
$day = Call Get "$classPath`?date=$yesterday" $th $null
Check "2. marking again updates instead of adding" ($again.created -eq 0 -and $again.updated -eq 2 -and $day.summary.total -eq 3 -and (Row $day $s2.id).status -eq "excused" -and -not (Row $day $s2.id).note)
ExpectStatus "3. a future date is refused" 400 { Call Post "$classPath/sessions" $th @{ date=$tomorrow; records=@(@{ studentId=$s1.id; status="present" }) } }
ExpectStatus "4. a student outside the class is refused" 400 { Call Post "$classPath/sessions" $th @{ date=$yesterday; records=@(@{ studentId=$outsider.id; status="present" }) } }

# --- QR marking (today)
$typed = Call Post "$classPath/qr" $th @{ registrationNumber=$s1.registrationNumber.ToLower() }
Check "5. QR by registration number marks present today" ($typed.status -eq "present" -and $typed.date -eq $today -and $typed.method -eq "manual" -and -not $typed.alreadyPresent)
$qrPayload = (Call Get "/api/qr/student/$($s2.id)" $th $null).payload
$scanned = Call Post "$classPath/qr" $th @{ qrPayload=$qrPayload }
Check "6. a scanned QR code marks present with method qr" ($scanned.method -eq "qr" -and $scanned.student.id -eq $s2.id)
$twice = Call Post "$classPath/qr" $th @{ registrationNumber=$s1.registrationNumber }
Check "7. scanning again keeps one record" ($twice.alreadyPresent -eq $true)
ExpectStatus "8. QR for a student outside the class is refused" 400 { Call Post "$classPath/qr" $th @{ registrationNumber=$outsider.registrationNumber } }
ExpectStatus "9. a tampered QR code is refused" 400 { Call Post "$classPath/qr" $th @{ qrPayload=($qrPayload.Substring(0, $qrPayload.Length - 1) + "x") } }

# --- Day view and history
$todayView = Call Get $classPath $th $null
Check "10. day view: every student, unmarked ones shown as not marked" ($todayView.date -eq $today -and $todayView.summary.total -eq 3 -and $todayView.summary.present -eq 2 -and $todayView.summary.notMarked -eq 1 -and (Row $todayView $s3.id).marked -eq $false)
$history = Call Get "$classPath/history?from=$yesterday&to=$today" $th $null
Check "11. history from yesterday to today has 5 records" ($history.count -eq 5 -and $history.records[0].date -eq $yesterday)
$from91 = $now.AddDays(-91).ToString("yyyy-MM-dd")
$from92 = $now.AddDays(-92).ToString("yyyy-MM-dd")
$ok92 = Call Get "$classPath/history?from=$from91&to=$today" $th $null
Check "12. a 92-day range is allowed" ($ok92.count -eq 5)
ExpectStatus "13. a 93-day range is refused" 400 { Call Get "$classPath/history?from=$from92&to=$today" $th $null }
$adminView = Call Get "$classPath`?date=$yesterday" $ah $null
Check "14. admin can read any class" ($adminView.summary.total -eq 3)
ExpectStatus "15. admin cannot mark" 403 { Call Post "$classPath/sessions" $ah @{ date=$today; records=@(@{ studentId=$s3.id; status="present" }) } }

# --- Student and parent views
$me = Call Get "/api/attendance/me" $sh $null
Check "16. student sees own records with a summary" ($me.summary.total -eq 2 -and $me.summary.present -eq 2 -and $me.summary.percentage -eq 100 -and @($me.classes).Count -eq 1 -and $me.records[0].className -eq $cls.name)
$child = Call Get "/api/parent/children/$($s1.id)/attendance" $ph $null
Check "17. parent sees the same report for their child" (($child | ConvertTo-Json -Depth 6) -eq ($me | ConvertTo-Json -Depth 6))
$filtered = Call Get "/api/attendance/me?from=$yesterday&to=$yesterday&classId=$($cls.id)" $sh $null
Check "18. from, to and classId filters work" ($filtered.summary.total -eq 1 -and $filtered.records[0].date -eq $yesterday)
ExpectStatus "19. parent cannot see a child who is not theirs" 403 { Call Get "/api/parent/children/$($s2.id)/attendance" $ph $null }

# --- Wrong roles
ExpectStatus "20. student cannot read a class day" 403 { Call Get $classPath $sh $null }
ExpectStatus "21. parent cannot mark" 403 { Call Post "$classPath/qr" $ph @{ registrationNumber=$s1.registrationNumber } }
ExpectStatus "22. teacher cannot use the student view" 403 { Call Get "/api/attendance/me" $th $null }
ExpectStatus "23. student cannot use the parent view" 403 { Call Get "/api/parent/children/$($s1.id)/attendance" $sh $null }
ExpectStatus "24. no token rejected" 401 { Call Get $classPath @{} $null }

# --- Parent attendance statistics (EDU-105): s1 was present yesterday and today
$statsPath = "/api/parent/children/$($s1.id)/attendance/stats"
$thisMonth = $now.ToString("yyyy-MM")
$stats = Call Get $statsPath $ph $null
$statsClass = @($stats.classes)[0]
Check "25. stats: 3 months by default, up to today, overall 2 present (100%)" ($stats.months -eq 3 -and $stats.to -eq $today -and $stats.from -eq ($now.AddMonths(-2).ToString("yyyy-MM") + "-01") -and $stats.summary.total -eq 2 -and $stats.summary.present -eq 2 -and $stats.summary.percentage -eq 100)
Check "26. stats: one entry per month, oldest first, ending with this month" (@($stats.monthly).Count -eq 3 -and @($stats.monthly)[2].month -eq $thisMonth -and @($stats.monthly)[0].month -eq $now.AddMonths(-2).ToString("yyyy-MM"))
Check "27. stats: one class with its name, counts and percentage" (@($stats.classes).Count -eq 1 -and $statsClass.className -eq $cls.name -and $statsClass.total -eq 2 -and $statsClass.percentage -eq 100)
$six = Call Get "$statsPath`?months=6" $ph $null
$one = Call Get "$statsPath`?months=1" $ph $null
Check "28. stats: ?months=6 lists 6 months and ?months=1 lists only this month" (@($six.monthly).Count -eq 6 -and $six.summary.total -eq 2 -and @($one.monthly).Count -eq 1 -and @($one.monthly)[0].month -eq $thisMonth -and $one.from -eq "$thisMonth-01")
ExpectStatus "29. stats: months=0 is refused" 400 { Call Get "$statsPath`?months=0" $ph $null }
ExpectStatus "30. stats: months=7 is refused" 400 { Call Get "$statsPath`?months=7" $ph $null }
ExpectStatus "31. stats: parent cannot see a child who is not theirs" 403 { Call Get "/api/parent/children/$($s2.id)/attendance/stats" $ph $null }
ExpectStatus "32. stats: student cannot use the parent stats" 403 { Call Get $statsPath $sh $null }
ExpectStatus "33. stats: no token rejected" 401 { Call Get $statsPath @{} $null }

# Test accounts, the class and its records stay in the database, like in the other scripts

""
"Result: $script:pass passed, $script:fail failed"

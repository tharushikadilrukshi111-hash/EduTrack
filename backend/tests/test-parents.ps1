$base = "http://localhost:5000"

$cfg = @{}
Get-Content .env | ForEach-Object {
  if ($_ -match '^\s*([^#=\s]+)\s*=\s*(.*)$') { $cfg[$matches[1]] = $matches[2].Trim().Trim('"') }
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
function Expect($label, $block) {
  try { & $block | Out-Null; "FAIL (no error): $label" } catch { "ok - ${label}: " + $_.ErrorDetails.Message }
}

$t = Login "teacher" $cfg['SEED_TEACHER_EMAIL'] $cfg['SEED_TEACHER_PASSWORD']
$th = @{ Authorization = "Bearer $($t.token)" }
"Teacher: $($t.user.name)"

$stamp = Get-Date -Format "HHmmss"

# two students: one for the parent, one for someone else
$s1 = Call Post "/api/students" $th @{ name = "Child One $stamp"; email = "child1$stamp@example.com" }
$s2 = Call Post "/api/students" $th @{ name = "Child Two $stamp"; email = "child2$stamp@example.com" }
$reg1 = $s1.student.registrationNumber
$reg2 = $s2.student.registrationNumber
"Students: $reg1 and $reg2"

"--- 1. teacher creates parent linked to child one (expect 201 + temporaryPassword)"
$pEmail = "parent$stamp@example.com"
$p = Call Post "/api/parents" $th @{ name = "Parent $stamp"; email = $pEmail; registrationNumbers = @($reg1) }
$p | ConvertTo-Json -Depth 5

"--- 2. same email again (expect 409)"
Expect "duplicate email" { Call Post "/api/parents" $th @{ name = "Dup"; email = $pEmail } }

"--- 3. child one linked to another parent (expect 409)"
Expect "already linked" { Call Post "/api/parents" $th @{ name = "Other"; email = "other$stamp@example.com"; registrationNumbers = @($reg1) } }

"--- 4. unknown registration number (expect 404)"
Expect "unknown student" { Call Post "/api/parents" $th @{ name = "Other"; email = "x$stamp@example.com"; registrationNumbers = @("NOPE-0000") } }

"--- 5. invalid email (expect 400)"
Expect "invalid email" { Call Post "/api/parents" $th @{ name = "Bad"; email = "not-an-email" } }

"--- 6. parent logs in"
$pl = Login "parent" $pEmail $p.temporaryPassword
$ph = @{ Authorization = "Bearer $($pl.token)" }
"Parent login OK: $($pl.user.name) ($($pl.user.role))"

"--- 7. session check works for parent (expect role parent)"
(Call Get "/api/auth/me" $ph $null).user.role

"--- 8. parent sees only own children (expect count 1)"
$kids = Call Get "/api/parent/children" $ph $null
$kids.count
$childId = $kids.children[0].id

"--- 9. results of own child (expect 200, count 0 with no quizzes yet)"
(Call Get "/api/parent/children/$childId/results" $ph $null) | ConvertTo-Json -Depth 4

"--- 10. payments of own child (expect 200, count 0 with no payments yet)"
(Call Get "/api/parent/children/$childId/payments" $ph $null) | ConvertTo-Json -Depth 4

"--- 11. someone else's child (expect 403)"
Expect "other child results" { Call Get "/api/parent/children/$($s2.student.id)/results" $ph $null }

"--- 12. invalid student id (expect 400)"
Expect "invalid id" { Call Get "/api/parent/children/abc/results" $ph $null }

"--- 13. teacher cannot use parent routes (expect 403)"
Expect "teacher on parent route" { Call Get "/api/parent/children" $th $null }

"--- 14. parent cannot create parents (expect 403)"
Expect "parent creating parent" { Call Post "/api/parents" $ph @{ name = "x"; email = "y$stamp@example.com" } }

"--- 15. no token (expect 401)"
Expect "no token" { Call Get "/api/parent/children" @{} $null }

"--- 16. teacher links child two to the parent (expect 2 children)"
(Call Post "/api/parents/$($p.parent.id)/children" $th @{ registrationNumber = $reg2 }).children.Count

"--- 17. teacher unlinks child two (expect 1 child)"
(Call Delete "/api/parents/$($p.parent.id)/children/$($s2.student.id)" $th $null).children.Count

"--- 18. teacher lists parents"
(Call Get "/api/parents" $th $null).count
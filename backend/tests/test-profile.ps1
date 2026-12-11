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
# Windows PowerShell 5.1 has no -Form, so the multipart body is built by hand
function UploadPhoto($headers, [byte[]]$bytes, $fileName, $type) {
  $boundary = [Guid]::NewGuid().ToString("N")
  $head = [Text.Encoding]::ASCII.GetBytes("--$boundary`r`nContent-Disposition: form-data; name=`"photo`"; filename=`"$fileName`"`r`nContent-Type: $type`r`n`r`n")
  $tail = [Text.Encoding]::ASCII.GetBytes("`r`n--$boundary--`r`n")
  $body = New-Object byte[] ($head.Length + $bytes.Length + $tail.Length)
  [Array]::Copy($head, 0, $body, 0, $head.Length)
  [Array]::Copy($bytes, 0, $body, $head.Length, $bytes.Length)
  [Array]::Copy($tail, 0, $body, $head.Length + $bytes.Length, $tail.Length)
  Invoke-RestMethod -Method Put -Uri "$base/api/profile/photo" -Headers $headers -ContentType "multipart/form-data; boundary=$boundary" -Body $body
}
function FakeImage([byte[]]$start, $size) {
  $bytes = New-Object byte[] $size
  [Array]::Copy($start, $bytes, $start.Length)
  $bytes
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

# A new parent linked to a new student, so the test never changes the seed accounts
$child = (Call Post "/api/students" $th @{ name="Profile Child $stamp" }).student
$parentEmail = "profileparent$stamp@example.com"
$p = Call Post "/api/parents" $th @{ name="Profile Parent $stamp"; email=$parentEmail; registrationNumbers=@($child.registrationNumber) }
$parentLogin = Login "parent" $parentEmail $p.temporaryPassword
$ph = AuthHeader $parentLogin.token
$parentId = $parentLogin.user.id

# --- Profile details
$me = (Call Get "/api/profile" $ph $null).profile
Check "1. parent reads own profile with linked children" ($me.role -eq "parent" -and $me.email -eq $parentEmail -and @($me.children).Count -eq 1 -and $me.children[0].registrationNumber -eq $child.registrationNumber -and $me.hasPhoto -eq $false)
$teacherMe = (Call Get "/api/profile" $th $null).profile
Check "2. teacher profile has no children list" ($teacherMe.role -eq "teacher" -and $null -eq $teacherMe.children)

$edited = (Call Patch "/api/profile" $ph @{ name="Profile Parent Edited $stamp"; phone="+94771234567" }).profile
Check "3. name and phone are updated" ($edited.name -eq "Profile Parent Edited $stamp" -and $edited.phone -eq "+94771234567")
ExpectStatus "4. an invalid phone is refused" 400 { Call Patch "/api/profile" $ph @{ phone="123" } }
ExpectStatus "5. role cannot be changed here" 400 { Call Patch "/api/profile" $ph @{ role="admin" } }
ExpectStatus "6. email cannot be changed here" 400 { Call Patch "/api/profile" $ph @{ email="other$stamp@example.com" } }
$still = (Call Get "/api/profile" $ph $null).profile
Check "7. role and email are unchanged" ($still.role -eq "parent" -and $still.email -eq $parentEmail)
$cleared = (Call Patch "/api/profile" $ph @{ phone="" }).profile
Check "8. an empty phone removes it" ($null -eq $cleared.phone)

# --- Photo
$jpeg = FakeImage ([byte[]](0xFF, 0xD8, 0xFF, 0xE0)) 2048
$saved = UploadPhoto $ph $jpeg "me.jpg" "image/jpeg"
Check "9. a JPEG photo is saved" ($saved.hasPhoto -eq $true)
Check "10. the profile now says hasPhoto" ((Call Get "/api/profile" $ph $null).profile.hasPhoto -eq $true)
$image = Invoke-WebRequest -UseBasicParsing -Uri "$base/api/profile/photo/$parentId" -Headers $ph
Check "11. the owner gets the image back" ($image.StatusCode -eq 200 -and $image.Headers["Content-Type"] -eq "image/jpeg" -and $image.RawContentLength -eq $jpeg.Length)
$adminImage = Invoke-WebRequest -UseBasicParsing -Uri "$base/api/profile/photo/$parentId" -Headers $ah
Check "12. an admin can open the photo" ($adminImage.StatusCode -eq 200)
ExpectStatus "13. a teacher cannot open someone else's photo" 403 { Invoke-WebRequest -UseBasicParsing -Uri "$base/api/profile/photo/$parentId" -Headers $th }
$png = FakeImage ([byte[]](0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) 1024
UploadPhoto $ph $png "me.png" "image/png" | Out-Null
$replaced = Invoke-WebRequest -UseBasicParsing -Uri "$base/api/profile/photo/$parentId" -Headers $ph
Check "14. a new upload replaces the photo" ($replaced.Headers["Content-Type"] -eq "image/png")
ExpectStatus "15. a text file named .jpg is refused" 400 { UploadPhoto $ph ([Text.Encoding]::ASCII.GetBytes("not really a photo")) "me.jpg" "image/jpeg" }
ExpectStatus "16. a photo over 2 MB is refused" 413 { UploadPhoto $ph (FakeImage ([byte[]](0xFF, 0xD8, 0xFF, 0xE0)) (2 * 1024 * 1024 + 1)) "big.jpg" "image/jpeg" }
$removed = Call Delete "/api/profile/photo" $ph $null
Check "17. the photo is removed" ($removed.removed -eq $true)
ExpectStatus "18. no photo gives 404" 404 { Invoke-WebRequest -UseBasicParsing -Uri "$base/api/profile/photo/$parentId" -Headers $ph }

# --- Password (EDU-72), using the parent's one-time temporary password as the current one
$newPassword = [Guid]::NewGuid().ToString("N")
ExpectStatus "19. a wrong current password is refused" 400 { Call Post "/api/profile/password" $ph @{ currentPassword=[Guid]::NewGuid().ToString("N"); newPassword=$newPassword } }
$stillOld = Login "parent" $parentEmail $p.temporaryPassword
Check "20. after a wrong attempt the old password still works" ($null -ne $stillOld.token)
ExpectStatus "21. a too-short new password is refused" 400 { Call Post "/api/profile/password" $ph @{ currentPassword=$p.temporaryPassword; newPassword="short" } }
ExpectStatus "22. the new password must differ from the old one" 400 { Call Post "/api/profile/password" $ph @{ currentPassword=$p.temporaryPassword; newPassword=$p.temporaryPassword } }
$changed = Call Post "/api/profile/password" $ph @{ currentPassword=$p.temporaryPassword; newPassword=$newPassword }
Check "23. the password is changed" ($changed.message -eq "Password changed.")
Check "24. the new password signs in" ($null -ne (Login "parent" $parentEmail $newPassword).token)
ExpectStatus "25. the old password no longer signs in" 401 { Login "parent" $parentEmail $p.temporaryPassword }

ExpectStatus "26. no token rejected" 401 { Call Get "/api/profile" @{} $null }

# The test student and parent stay in the database, like in the other scripts

""
"Result: $script:pass passed, $script:fail failed"

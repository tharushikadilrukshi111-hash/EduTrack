# Student account activation

1. A Teacher registers a student in Student Management. The existing registration number, student profile, user ID, and optional email are created as before. The account appears as **Pending approval**.
2. The registering Teacher selects **Approve and issue code**. The response shows the code once. The Teacher verifies the recipient's identity and shares the code and registration number privately. The code expires after 24 hours. Issuing another code invalidates the previous one.
3. The Student uses **First visit? Activate your student account** on the Student sign-in screen, enters the registration number and code, and sets a password. They then sign in with the existing login flow.

## API and deployment

- `POST /api/students` still creates the profile and returns `201`. New records include `activationStatus: "pending"` and `canApprove`. The route no longer issues a temporary login password or accepts a Teacher-supplied password. Deploy the backend before releasing the updated mobile client.
- `POST /api/students/:id/approval` requires the registering Teacher's bearer token. Existing class enrollment and student lookup permissions do not grant approval rights. The server returns the code and expiration only when issuing it.
- `POST /api/auth/student-activation` takes `registrationNumber`, `code`, and `password`. A missing, unapproved, expired, incorrect, or used code returns the same unavailable response for well-formed requests. A successful request consumes the code and sets the bcrypt password hash in one update. Sign-in continues to use `POST /api/auth/login`.
- Use HTTPS in production. Avoid logging request bodies and approval responses. The backend stores only a digest of the high-entropy code and the password hash. The mobile app does not persist activation credentials.

## Database compatibility

No backfill or destructive migration is needed. The optional `User.studentActivation` subdocument holds the Teacher owner and status for new registrations. Existing users without the subdocument are treated as activated. Their passwords, profile IDs, class links, and sessions are retained. Existing unique registration, identifier, and email indexes are reused. There is no automatic reassignment of approval ownership.

Run `backend/tests/test-students.ps1` from the backend directory against a seeded local test database. Set `EDUTRACK_SECOND_TEACHER_EMAIL` and `EDUTRACK_SECOND_TEACHER_PASSWORD` for a second seeded Teacher to exercise the non-owner restriction.

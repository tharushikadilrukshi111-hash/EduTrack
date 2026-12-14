// Set EDUTRACK_PROFILE_TEST_MONGO to run against an isolated, temporary MongoDB database.
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const sharp = require('sharp');
const User = require('../models/User');
const Student = require('../models/Student');
const profile = require('../routes/studentProfile');

const uri = process.env.EDUTRACK_PROFILE_TEST_MONGO;
test('student profile authentication, persistence, validation and photo lifecycle', {
  skip: !uri && 'Set EDUTRACK_PROFILE_TEST_MONGO to a test MongoDB server',
}, async t => {
  process.env.JWT_SECRET = randomUUID();
  await mongoose.connect(uri, { dbName: `edutrack_profile_test_${randomUUID()}`, serverSelectionTimeoutMS: 4000 });
  t.after(async () => {
    try { await mongoose.connection.dropDatabase(); }
    finally { await mongoose.disconnect(); }
  });

  const [student, other, teacher, inactive] = await User.create([
    { name: 'Anjali Silva', role: 'student', identifier: 'EDU-1', email: 'student@example.test', passwordHash: 'test-only' },
    { name: 'Other Student', role: 'student', identifier: 'EDU-2', passwordHash: 'test-only' },
    { name: 'Teacher', role: 'teacher', identifier: 'teacher', passwordHash: 'test-only' },
    { name: 'Inactive', role: 'student', identifier: 'inactive', passwordHash: 'test-only', isActive: false },
  ]);
  await Student.create([
    { userId: student.id, registrationNumber: 'EDU-1' },
    { userId: other.id, registrationNumber: 'EDU-2' },
  ]);

  const app = express();
  app.use(express.json({ limit: '20kb' }));
  app.use('/api/student/profile', profile);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/student/profile`;
  const session = account => jwt.sign({ sub: account.id, role: account.role }, process.env.JWT_SECRET, {
    expiresIn: '2m', jwtid: randomUUID(),
  });
  const token = session(student);
  const request = (path = '', authorized = token, { json, form, ...options } = {}) => fetch(url + path, {
    ...options,
    headers: {
      ...(authorized && { Authorization: `Bearer ${authorized}` }),
      ...(json && { 'Content-Type': 'application/json' }),
    },
    body: json ? JSON.stringify(json) : form,
  });
  const patch = (json, authorized) => request('', authorized, { method: 'PATCH', json });

  assert.equal((await request('', null)).status, 401);
  assert.equal((await request('', 'invalid')).status, 401);
  assert.equal((await request('', session(inactive))).status, 401);
  assert.equal((await patch({ name: 'Denied' }, session(teacher))).status, 403);
  const initial = await request();
  assert.equal(initial.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await initial.json(), {
    name: 'Anjali Silva', role: 'student', email: 'student@example.test',
    registrationNumber: 'EDU-1', status: 'active', photo: null,
  });
  for (const fields of [
    { name: ' ' }, { name: 'a'.repeat(101) }, { phone: '123' }, { phone: {} },
    { name: 'Allowed', userId: other.id }, { role: 'admin' }, { registrationNumber: 'EDU-2' },
    { isActive: false }, { email: 'changed@example.test' }, { studentActivation: { status: 'activated' } },
  ]) assert.equal((await patch(fields)).status, 400);
  assert.equal((await request(`/${other.id}`, token, { method: 'PATCH' })).status, 404);

  const saved = await patch({ name: ' අංජලී සිල්වා ', phone: ' +94771234567 ' });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).name, 'අංජලී සිල්වා');
  assert.equal((await User.findById(student.id)).name, 'අංජලී සිල්වා');
  assert.equal((await Student.findOne({ userId: student.id })).phone, '+94771234567');
  assert.equal((await request('', session(student)).then(res => res.json())).phone, '+94771234567');
  assert.equal((await patch({ phone: '' })).status, 200);
  assert.equal((await Student.findOne({ userId: student.id })).phone, undefined);

  function putPhoto(bytes, type, authorized = token) {
    const form = new FormData();
    form.append('photo', new Blob([bytes], { type }), 'test-photo');
    return request('/photo', authorized, { method: 'PUT', form });
  }
  const image = sharp({ create: { width: 600, height: 600, channels: 3, background: '#006b70' } });
  const png = await image.clone().png().toBuffer();
  assert.equal((await putPhoto(png, 'image/png', null)).status, 401);
  assert.equal((await putPhoto(png, 'image/png', session(teacher))).status, 403);
  const missingMultipart = await request('/photo', token, { method: 'PUT' });
  assert.equal(missingMultipart.status, 415);
  assert.deepEqual(await missingMultipart.json(), { code: 'photoUploadInvalid' });
  assert.equal((await putPhoto(png, 'image/jpeg')).status, 400);
  assert.equal((await putPhoto('text pretending to be a PNG', 'image/png')).status, 400);
  assert.equal((await putPhoto(Buffer.alloc(5 * 1024 * 1024 + 1), 'image/png')).status, 413);
  for (const format of ['png', 'jpeg', 'webp']) {
    const bytes = await image.clone().toFormat(format).toBuffer();
    const uploaded = await putPhoto(bytes, `image/${format}`);
    assert.equal(uploaded.status, 200);
    const { photo } = await uploaded.json();
    assert.match(photo, /^data:image\/jpeg;base64,/);
    const metadata = await sharp(Buffer.from(photo.split(',')[1], 'base64')).metadata();
    assert.equal(metadata.width, 512);
    assert.equal(metadata.height, 512);
    assert.equal((await request('', session(student)).then(res => res.json())).photo, photo);
  }
  assert.equal((await putPhoto(png, 'application/octet-stream')).status, 200);
  const untouched = await request('', session(other)).then(res => res.json());
  assert.equal(untouched.name, 'Other Student');
  assert.equal(untouched.photo, null);
  assert.equal((await request('/photo', token, { method: 'DELETE' }).then(res => res.json())).photo, null);
  assert.equal((await request('', session(student)).then(res => res.json())).photo, null);
});

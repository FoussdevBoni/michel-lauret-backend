import assert from 'node:assert/strict';
import { after, beforeEach, mock, test } from 'node:test';
import jwt from 'jsonwebtoken';
import User from '../src/models/User';
import { Enseignant } from '../src/models/Teacher';
import {
  TeacherControlSession,
  TeacherControlEvent,
} from '../src/models/TeacherControlSession';
import { authenticatedMiddleware } from '../src/middlewares/authenticatedMiddleware';
import { teacherControlService } from '../src/services/teacherControlService';
import {
  requireActiveAdministrator,
  requireActiveUser,
} from '../src/services/accessService';
import { offlineAccessService } from '../src/services/offlineAccessService';

const adminId = '100000000000000000000001';
const userId = '200000000000000000000002';
const teacherId = '300000000000000000000003';
const sessionId = '400000000000000000000004';
const previousSecret = process.env.JWT_SECRET;
const accounts = new Map<string, any>();
let teacher: any;
let control: any;
let count = 1;
const query = (value: unknown) => ({
  select: async () => value,
  then: (resolve: (value: unknown) => unknown) => Promise.resolve(value).then(resolve),
});

beforeEach(() => {
  mock.restoreAll();
  process.env.JWT_SECRET = 'teacher-control-isolated-test-secret-32-characters';
  accounts.clear();
  accounts.set(adminId, {
    _id: adminId,
    role: 'admin',
    status: 'active',
    isVerified: true,
    username: 'Direction',
    email: 'admin@example.invalid',
  });
  accounts.set(userId, {
    _id: userId,
    role: 'teacher',
    status: 'active',
    isVerified: true,
    username: 'Professeur Exemple',
    email: 'teacher@example.invalid',
  });
  teacher = { _id: teacherId, userId, isDeleted: false };
  control = undefined;
  count = 1;
  mock.method(User, 'findById', (id: string) => query(accounts.get(String(id)) ?? null));
  mock.method(Enseignant, 'findOne', (filter: any) =>
    Promise.resolve(
      teacher &&
        !teacher.isDeleted &&
        String(filter._id) === teacherId &&
        (!filter.userId || filter.userId === teacher.userId)
        ? teacher
        : null,
    ),
  );
  mock.method(Enseignant, 'countDocuments', () => Promise.resolve(count));
  mock.method(TeacherControlSession, 'create', (input: any) => {
    control = { ...input, _id: sessionId, endedAt: null };
    return Promise.resolve(control);
  });
  mock.method(TeacherControlSession, 'findOne', (filter: any) =>
    Promise.resolve(
      control &&
        !control.endedAt &&
        control.expiresAt > new Date() &&
        control.userId === filter.userId &&
        control.administratorId === filter.administratorId &&
        String(control._id) === filter._id
        ? control
        : null,
    ),
  );
  mock.method(TeacherControlSession, 'updateOne', (filter: any, update: any) => {
    const matched =
      control &&
      !control.endedAt &&
      control._id === filter._id &&
      control.administratorId === filter.administratorId;
    if (matched) control.endedAt = update.$set.endedAt;
    return Promise.resolve({ modifiedCount: matched ? 1 : 0 });
  });
});
after(() => {
  mock.restoreAll();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
const token = (id = adminId, expiresIn = 1800) =>
  jwt.sign({ id }, process.env.JWT_SECRET!, { algorithm: 'HS256', expiresIn });
const status = (expected: number) => (error: any) => error.status === expected;

test('les actions prises au nom du professeur gardent la trace de l’admin sans contenu privé', async () => {
  const opened = await teacherControlService.open(token(), teacherId);
  let event: any;
  let finish: (() => void) | undefined;
  mock.method(TeacherControlEvent, 'create', (input: any) => {
    event = input;
    return Promise.resolve(input);
  });
  await new Promise<void>((resolve, reject) =>
    authenticatedMiddleware(
      {
        headers: { authorization: `Bearer ${opened.token}` },
        method: 'POST',
        originalUrl: '/api/v1/teacher/notes/sync?private=value',
        body: { password: 'do-not-log' },
      } as any,
      {
        locals: {},
        statusCode: 200,
        once: (_name: string, callback: () => void) => {
          finish = callback;
        },
      } as any,
      (error) => (error ? reject(error) : resolve()),
    ),
  );
  finish!();
  assert.equal(event.administratorId, adminId);
  assert.equal(event.teacherId, teacherId);
  assert.equal(event.path, '/api/v1/teacher/notes/sync');
  assert.equal('body' in event, false);
  assert.equal('password' in event, false);
});

test('un administrateur ouvre le véritable compte enseignant sans transmettre de mot de passe', async () => {
  const result = await teacherControlService.open(token(), teacherId);
  assert.equal(result.user.id, userId);
  assert.equal(result.user.role, 'teacher');
  assert.deepEqual(result.user.actingAs, {
    sessionId,
    administratorId: adminId,
    teacherId,
  });
  assert.equal('password' in result.user, false);
  const payload = jwt.verify(result.token, process.env.JWT_SECRET!) as jwt.JwtPayload;
  assert.ok(payload.exp! - payload.iat! <= 1200);
  assert.equal(control.administratorId, adminId);
  await assert.rejects(requireActiveAdministrator(result.token), status(403));
  await assert.rejects(offlineAccessService.issue(result.user), status(409));
});

test('un enseignant ne peut pas démarrer une prise de contrôle ni retrouver un rôle admin avec son jeton', async () => {
  await assert.rejects(teacherControlService.open(token(userId), teacherId), status(403));
  const opened = await teacherControlService.open(token(), teacherId);
  await assert.rejects(teacherControlService.open(opened.token, teacherId), status(403));
});

test('la fermeture appartient à l’administrateur d’origine et invalide immédiatement le jeton enseignant', async () => {
  const opened = await teacherControlService.open(token(), teacherId);
  assert.equal((await teacherControlService.close(userId, sessionId)).closed, false);
  assert.equal((await requireActiveUser(opened.token)).id, userId);
  assert.equal((await teacherControlService.close(adminId, sessionId)).closed, true);
  await assert.rejects(requireActiveUser(opened.token), status(401));
});

test('la suspension de l’admin ou le changement de rattachement retire l’accès délégué', async () => {
  const opened = await teacherControlService.open(token(), teacherId);
  accounts.get(adminId).status = 'inactive';
  await assert.rejects(requireActiveUser(opened.token), status(401));
  accounts.get(adminId).status = 'active';
  teacher.userId = adminId;
  await assert.rejects(requireActiveUser(opened.token), status(401));
});

test('un compte suspendu, supprimé, absent ou ambigu ne peut pas être ouvert', async () => {
  accounts.get(userId).status = 'inactive';
  await assert.rejects(teacherControlService.open(token(), teacherId), status(409));
  accounts.get(userId).status = 'active';
  count = 2;
  await assert.rejects(teacherControlService.open(token(), teacherId), status(409));
  count = 1;
  teacher.userId = undefined;
  await assert.rejects(teacherControlService.open(token(), teacherId), status(409));
  teacher.isDeleted = true;
  await assert.rejects(teacherControlService.open(token(), teacherId), status(404));
});

test('les revendications forgées et les sessions expirées sont refusées', async () => {
  const invalid = jwt.sign(
    { id: userId, actingAdministratorId: adminId },
    process.env.JWT_SECRET!,
    { algorithm: 'HS256', expiresIn: 1800 },
  );
  await assert.rejects(requireActiveUser(invalid), status(401));
  const opened = await teacherControlService.open(token(adminId, 90), teacherId);
  const claims = jwt.decode(opened.token) as jwt.JwtPayload;
  assert.ok(claims.exp! <= (jwt.decode(token(adminId, 90)) as jwt.JwtPayload).exp!);
  control.expiresAt = new Date(0);
  await assert.rejects(requireActiveUser(opened.token), status(401));
});

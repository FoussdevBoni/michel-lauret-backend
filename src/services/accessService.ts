import jwt from 'jsonwebtoken';
import User from '../models/User';
import { HttpError } from '../utils/HttpError';
import { TeacherControlSession } from '../models/TeacherControlSession';
import { Enseignant } from '../models/Teacher';

export async function requireActiveUser(token: string) {
  const secret = process.env.JWT_SECRET;

  if (!secret || secret.length < 32) {
    throw new HttpError(503, "L'authentification sécurisée doit être configurée.");
  }

  let payload;

  try {
    payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
  } catch {
    throw new HttpError(401, 'Session invalide ou expirée.');
  }

  if (
    typeof payload === 'string' ||
    typeof payload.id !== 'string' ||
    !/^[a-f0-9]{24}$/i.test(payload.id)
  ) {
    throw new HttpError(401, 'Session invalide.');
  }

  const user = await User.findById(payload.id).select(
    'role status isVerified username email',
  );

  if (
    !user ||
    user.status !== 'active' ||
    !user.isVerified ||
    !['admin', 'teacher', 'student'].includes(user.role)
  ) {
    throw new HttpError(401, 'Compte indisponible.');
  }

  let actingAs:
    | { sessionId: string; administratorId: string; teacherId: string }
    | undefined;
  if (
    payload.actingAdministratorId !== undefined ||
    payload.teacherControlId !== undefined
  ) {
    if (
      user.role !== 'teacher' ||
      typeof payload.actingAdministratorId !== 'string' ||
      typeof payload.teacherControlId !== 'string' ||
      !/^[a-f0-9]{24}$/i.test(payload.actingAdministratorId) ||
      !/^[a-f0-9]{24}$/i.test(payload.teacherControlId)
    )
      throw new HttpError(401, 'Accès enseignant invalide.');
    const control = await TeacherControlSession.findOne({
      _id: payload.teacherControlId,
      administratorId: payload.actingAdministratorId,
      userId: String(user._id),
      endedAt: null,
      expiresAt: { $gt: new Date() },
    });
    const administrator = await User.findById(payload.actingAdministratorId).select(
      'role status isVerified',
    );
    if (
      !control ||
      !administrator ||
      administrator.role !== 'admin' ||
      administrator.status !== 'active' ||
      !administrator.isVerified
    )
      throw new HttpError(401, 'La prise de contrôle a pris fin.');
    const teacher = await Enseignant.findOne({
      _id: control.teacherId,
      userId: String(user._id),
      isDeleted: false,
    });
    if (
      !teacher ||
      (await Enseignant.countDocuments({
        userId: String(user._id),
        isDeleted: false,
      })) !== 1
    )
      throw new HttpError(401, 'Le rattachement de cet accès a changé.');
    actingAs = {
      sessionId: String(control._id),
      administratorId: String(administrator._id),
      teacherId: control.teacherId,
    };
  }

  return {
    id: String(user._id),
    username: user.username,
    email: user.email ?? '',
    role: user.role,
    ...(actingAs ? { actingAs } : {}),
  };
}

export async function requireActiveAdministrator(token: string) {
  const user = await requireActiveUser(token);
  if (user.role !== 'admin')
    throw new HttpError(403, 'Accès réservé à un administrateur.');
  return user;
}

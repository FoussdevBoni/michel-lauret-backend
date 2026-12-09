import jwt from 'jsonwebtoken';
import { z } from 'zod';
import User from '../models/User';
import { Enseignant } from '../models/Teacher';
import { TeacherControlSession } from '../models/TeacherControlSession';
import { requireActiveAdministrator, requireActiveUser } from './accessService';
import { HttpError } from '../utils/HttpError';

const identifier = z.string().regex(/^[a-f0-9]{24}$/i);

export const teacherControlService = {
  async open(administratorToken: string, teacherId: string) {
    identifier.parse(teacherId);
    const administrator = await requireActiveAdministrator(administratorToken);
    const teacher = await Enseignant.findOne({ _id: teacherId, isDeleted: false });
    if (!teacher) throw new HttpError(404, 'Dossier enseignant introuvable.');
    if (!teacher.userId)
      throw new HttpError(409, 'Préparez d’abord l’accès personnel de cet enseignant.');
    const account = await User.findById(teacher.userId);
    if (
      !account ||
      account.role !== 'teacher' ||
      account.status !== 'active' ||
      !account.isVerified
    )
      throw new HttpError(409, 'L’accès de cet enseignant doit être actif et vérifié.');
    if (
      (await Enseignant.countDocuments({ userId: teacher.userId, isDeleted: false })) !==
      1
    )
      throw new HttpError(
        409,
        'Ce compte est rattaché à plusieurs enseignants. Faites vérifier son rattachement.',
      );
    const parent = jwt.decode(administratorToken);
    const expiresAt = Math.min(
      Date.now() + 20 * 60 * 1000,
      typeof parent === 'object' && parent?.exp ? parent.exp * 1000 : 0,
    );
    if (expiresAt < Date.now() + 30000)
      throw new HttpError(401, 'Reconnectez-vous avec votre compte administrateur.');
    const control = await TeacherControlSession.create({
      administratorId: administrator.id,
      teacherId,
      userId: String(account._id),
      expiresAt: new Date(expiresAt),
    });
    const token = jwt.sign(
      {
        id: String(account._id),
        actingAdministratorId: administrator.id,
        teacherControlId: String(control._id),
        exp: Math.floor(expiresAt / 1000),
      },
      process.env.JWT_SECRET!,
      { algorithm: 'HS256' },
    );
    return { token, user: await requireActiveUser(token) };
  },
  async close(administratorId: string, sessionId: string) {
    identifier.parse(sessionId);
    const result = await TeacherControlSession.updateOne(
      { _id: sessionId, administratorId, endedAt: null },
      { $set: { endedAt: new Date() } },
    );
    return { closed: result.modifiedCount === 1 };
  },
};

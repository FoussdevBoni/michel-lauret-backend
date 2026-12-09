import type { RequestHandler } from 'express';
import { requireActiveUser } from '../services/accessService';
import { TeacherControlEvent } from '../models/TeacherControlSession';

export const authenticatedMiddleware: RequestHandler = (req, res, next) => {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) {
    res.status(401).json({ message: 'Authentification requise.' });
    return;
  }
  requireActiveUser(authorization.slice(7))
    .then((user) => {
      res.locals.user = user;
      if (user.actingAs && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        const control = user.actingAs;
        const method = req.method;
        const path = req.originalUrl.split('?')[0];
        res.once('finish', () => {
          void TeacherControlEvent.create({
            sessionId: control.sessionId,
            administratorId: control.administratorId,
            teacherId: control.teacherId,
            method,
            path,
            status: res.statusCode,
          }).catch(() =>
            console.error('Enregistrement du suivi administrateur indisponible.'),
          );
        });
      }
      next();
    })
    .catch(next);
};

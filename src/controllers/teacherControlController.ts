import type { RequestHandler } from 'express';
import { teacherControlService } from '../services/teacherControlService';

export const openTeacherControl: RequestHandler = async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res
      .status(201)
      .json(
        await teacherControlService.open(
          req.headers.authorization!.slice(7),
          req.params.id,
        ),
      );
  } catch (error) {
    next(error);
  }
};

export const closeTeacherControl: RequestHandler = async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await teacherControlService.close(res.locals.user.id, req.params.id));
  } catch (error) {
    next(error);
  }
};

import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    administratorId: { type: String, required: true, index: true },
    teacherId: { type: String, required: true },
    userId: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'teacher_control_sessions' },
);

export const TeacherControlSession = model('TeacherControlSession', schema);

const eventSchema = new Schema(
  {
    sessionId: { type: String, required: true, index: true },
    administratorId: { type: String, required: true },
    teacherId: { type: String, required: true },
    method: { type: String, required: true },
    path: { type: String, required: true },
    status: { type: Number, required: true },
  },
  { timestamps: true, collection: 'teacher_control_events' },
);

export const TeacherControlEvent = model('TeacherControlEvent', eventSchema);

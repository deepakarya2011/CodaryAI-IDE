import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface ICheckpoint extends Document {
  ownerId: Types.ObjectId;
  projectId: Types.ObjectId;
  sessionId?: Types.ObjectId | null;
  label: string;
  files: Array<{
    path: string;
    action: 'created' | 'modified' | 'deleted';
    previousHash?: string;
    nextHash?: string;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const checkpointSchema = new Schema<ICheckpoint>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'AgentSession', default: null },
    label: { type: String, required: true, trim: true },
    files: {
      type: [
        {
          path: { type: String, required: true },
          action: { type: String, enum: ['created', 'modified', 'deleted'], required: true },
          previousHash: { type: String },
          nextHash: { type: String },
        },
      ],
      default: [],
    },
  },
  { timestamps: true, collection: 'checkpoints' },
);

export const CheckpointModel: Model<ICheckpoint> =
  mongoose.models.Checkpoint ??
  mongoose.model<ICheckpoint>('Checkpoint', checkpointSchema);

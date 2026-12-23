import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IAgentTask extends Document {
  ownerId: Types.ObjectId;
  sessionId: Types.ObjectId;
  order: number;
  title: string;
  description?: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'skipped';
  createdAt: Date;
  updatedAt: Date;
}

const agentTaskSchema = new Schema<IAgentTask>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sessionId: {
      type: Schema.Types.ObjectId,
      ref: 'AgentSession',
      required: true,
      index: true,
    },
    order: { type: Number, required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String },
    status: {
      type: String,
      enum: ['pending', 'in_progress', 'completed', 'failed', 'skipped'],
      default: 'pending',
    },
  },
  { timestamps: true, collection: 'agentTasks' },
);

agentTaskSchema.index({ sessionId: 1, order: 1 });

export const AgentTaskModel: Model<IAgentTask> =
  mongoose.models.AgentTask ?? mongoose.model<IAgentTask>('AgentTask', agentTaskSchema);

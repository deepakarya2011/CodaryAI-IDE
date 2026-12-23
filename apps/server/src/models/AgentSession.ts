import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { AgentSessionStatus } from '@nexus/shared';

export interface IAgentSession extends Document {
  ownerId: Types.ObjectId;
  projectId: Types.ObjectId;
  conversationId?: Types.ObjectId | null;
  providerId?: Types.ObjectId | null;
  modelName?: string;
  goal: string;
  plan?: string;
  status: AgentSessionStatus;
  summary?: string;
  createdAt: Date;
  updatedAt: Date;
}

const agentSessionSchema = new Schema<IAgentSession>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', default: null },
    providerId: { type: Schema.Types.ObjectId, ref: 'AIProvider', default: null },
    modelName: { type: String },
    goal: { type: String, required: true },
    plan: { type: String },
    status: {
      type: String,
      enum: ['idle', 'planning', 'awaiting_approval', 'running', 'completed', 'failed', 'cancelled'],
      default: 'idle',
      index: true,
    },
    summary: { type: String },
  },
  { timestamps: true, collection: 'agentSessions' },
);

export const AgentSessionModel: Model<IAgentSession> =
  mongoose.models.AgentSession ??
  mongoose.model<IAgentSession>('AgentSession', agentSessionSchema);

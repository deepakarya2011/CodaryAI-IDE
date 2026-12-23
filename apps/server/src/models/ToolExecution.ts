import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import { AGENT_TOOL_NAMES, type AgentToolName } from '@nexus/shared';

export interface IToolExecution extends Document {
  ownerId: Types.ObjectId;
  projectId: Types.ObjectId;
  sessionId: Types.ObjectId;
  toolName: AgentToolName;
  args: Record<string, unknown>;
  approvalStatus: 'auto' | 'pending' | 'approved' | 'rejected';
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'rejected';
  output?: string;
  error?: string;
  durationMs?: number;
  createdAt: Date;
  updatedAt: Date;
}

const toolExecutionSchema = new Schema<IToolExecution>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    sessionId: {
      type: Schema.Types.ObjectId,
      ref: 'AgentSession',
      required: true,
      index: true,
    },
    toolName: { type: String, enum: AGENT_TOOL_NAMES, required: true },
    args: { type: Schema.Types.Mixed, default: {} },
    approvalStatus: {
      type: String,
      enum: ['auto', 'pending', 'approved', 'rejected'],
      default: 'pending',
    },
    status: {
      type: String,
      enum: ['queued', 'running', 'succeeded', 'failed', 'rejected'],
      default: 'queued',
    },
    output: { type: String },
    error: { type: String },
    durationMs: { type: Number },
  },
  { timestamps: true, collection: 'toolExecutions' },
);

export const ToolExecutionModel: Model<IToolExecution> =
  mongoose.models.ToolExecution ??
  mongoose.model<IToolExecution>('ToolExecution', toolExecutionSchema);

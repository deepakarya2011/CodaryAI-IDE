import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IUsageMetric extends Document {
  ownerId: Types.ObjectId;
  projectId?: Types.ObjectId | null;
  providerId?: Types.ObjectId | null;
  modelName: string;
  operation: 'chat' | 'agent' | 'completion' | 'test';
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  success: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const usageMetricSchema = new Schema<IUsageMetric>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', default: null },
    providerId: { type: Schema.Types.ObjectId, ref: 'AIProvider', default: null, index: true },
    modelName: { type: String, required: true },
    operation: {
      type: String,
      enum: ['chat', 'agent', 'completion', 'test'],
      required: true,
    },
    promptTokens: { type: Number, default: 0 },
    completionTokens: { type: Number, default: 0 },
    totalTokens: { type: Number, default: 0 },
    latencyMs: { type: Number, default: 0 },
    success: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'usageMetrics' },
);

export const UsageMetricModel: Model<IUsageMetric> =
  mongoose.models.UsageMetric ??
  mongoose.model<IUsageMetric>('UsageMetric', usageMetricSchema);

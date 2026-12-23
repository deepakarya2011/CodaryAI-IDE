import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import { AI_PROVIDER_TYPES, type AIProviderType } from '@nexus/shared';

export interface IAIProvider extends Document {
  ownerId: Types.ObjectId;
  name: string;
  type: AIProviderType;
  baseUrl?: string;
  /** AES-256-GCM encrypted API key. Never returned by default queries. */
  encryptedApiKey?: string;
  enabled: boolean;
  isDefault: boolean;
  defaultModel?: string;
  models: string[];
  lastTestedAt?: Date;
  lastTestStatus: 'connected' | 'error' | 'untested';
  lastError?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const aiProviderSchema = new Schema<IAIProvider>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    type: { type: String, enum: AI_PROVIDER_TYPES, required: true },
    baseUrl: { type: String, trim: true },
    encryptedApiKey: { type: String, select: false },
    enabled: { type: Boolean, default: true },
    isDefault: { type: Boolean, default: false },
    defaultModel: { type: String, trim: true },
    models: { type: [String], default: [] },
    lastTestedAt: { type: Date },
    lastTestStatus: {
      type: String,
      enum: ['connected', 'error', 'untested'],
      default: 'untested',
    },
    lastError: { type: String, default: null },
  },
  { timestamps: true, collection: 'aiProviders' },
);

aiProviderSchema.index({ ownerId: 1, name: 1 }, { unique: true });

export const AIProviderModel: Model<IAIProvider> =
  mongoose.models.AIProvider ??
  mongoose.model<IAIProvider>('AIProvider', aiProviderSchema);

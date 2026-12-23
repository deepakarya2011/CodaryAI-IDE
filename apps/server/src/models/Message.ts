import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IMessage extends Document {
  ownerId: Types.ObjectId;
  conversationId: Types.ObjectId;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  providerId?: Types.ObjectId | null;
  modelName?: string;
  attachments?: Array<{ path: string; label?: string }>;
  tokenUsage?: { promptTokens?: number; completionTokens?: number };
  createdAt: Date;
  updatedAt: Date;
}

const messageSchema = new Schema<IMessage>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    role: { type: String, enum: ['system', 'user', 'assistant', 'tool'], required: true },
    content: { type: String, required: true },
    providerId: { type: Schema.Types.ObjectId, ref: 'AIProvider', default: null },
    modelName: { type: String },
    attachments: {
      type: [{ path: String, label: String }],
      default: [],
    },
    tokenUsage: {
      promptTokens: { type: Number },
      completionTokens: { type: Number },
    },
  },
  { timestamps: true, collection: 'messages' },
);

messageSchema.index({ conversationId: 1, createdAt: 1 });

export const MessageModel: Model<IMessage> =
  mongoose.models.Message ?? mongoose.model<IMessage>('Message', messageSchema);

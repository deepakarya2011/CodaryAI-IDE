import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IConversation extends Document {
  ownerId: Types.ObjectId;
  projectId: Types.ObjectId;
  title: string;
  providerId?: Types.ObjectId | null;
  modelName?: string;
  archived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<IConversation>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 160, default: 'New Conversation' },
    providerId: { type: Schema.Types.ObjectId, ref: 'AIProvider', default: null },
    modelName: { type: String },
    archived: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'conversations' },
);

conversationSchema.index({ projectId: 1, updatedAt: -1 });

export const ConversationModel: Model<IConversation> =
  mongoose.models.Conversation ??
  mongoose.model<IConversation>('Conversation', conversationSchema);

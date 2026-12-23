import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface IUser extends Document {
  name: string;
  email: string;
  passwordHash: string;
  role: 'user' | 'admin';
  avatarUrl?: string;
  preferences: {
    theme: 'dark' | 'dark-high-contrast';
    fontSize: number;
    tabSize: number;
    wordWrap: boolean;
    minimap: boolean;
    autoSave: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    avatarUrl: { type: String },
    preferences: {
      theme: {
        type: String,
        enum: ['dark', 'dark-high-contrast'],
        default: 'dark',
      },
      fontSize: { type: Number, default: 13, min: 10, max: 24 },
      tabSize: { type: Number, default: 2, min: 2, max: 8 },
      wordWrap: { type: Boolean, default: false },
      minimap: { type: Boolean, default: true },
      autoSave: { type: Boolean, default: true },
    },
  },
  { timestamps: true, collection: 'users' },
);

export const UserModel: Model<IUser> =
  mongoose.models.User ?? mongoose.model<IUser>('User', userSchema);

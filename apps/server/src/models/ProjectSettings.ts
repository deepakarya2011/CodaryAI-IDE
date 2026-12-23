import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IProjectSettings extends Document {
  ownerId: Types.ObjectId;
  projectId: Types.ObjectId;
  editor: {
    fontSize: number;
    tabSize: number;
    wordWrap: boolean;
    minimap: boolean;
    autoSave: boolean;
    formatOnSave: boolean;
  };
  terminal: {
    shell?: string;
    cwd?: string;
  };
  ai: {
    defaultProviderId?: Types.ObjectId | null;
    defaultModel?: string;
    requireApprovalForEdits: boolean;
    requireApprovalForCommands: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const projectSettingsSchema = new Schema<IProjectSettings>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    projectId: {
      type: Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      unique: true,
    },
    editor: {
      fontSize: { type: Number, default: 13 },
      tabSize: { type: Number, default: 2 },
      wordWrap: { type: Boolean, default: false },
      minimap: { type: Boolean, default: true },
      autoSave: { type: Boolean, default: true },
      formatOnSave: { type: Boolean, default: false },
    },
    terminal: {
      shell: { type: String },
      cwd: { type: String },
    },
    ai: {
      defaultProviderId: { type: Schema.Types.ObjectId, ref: 'AIProvider', default: null },
      defaultModel: { type: String },
      requireApprovalForEdits: { type: Boolean, default: true },
      requireApprovalForCommands: { type: Boolean, default: true },
    },
  },
  { timestamps: true, collection: 'projectSettings' },
);

export const ProjectSettingsModel: Model<IProjectSettings> =
  mongoose.models.ProjectSettings ??
  mongoose.model<IProjectSettings>('ProjectSettings', projectSettingsSchema);

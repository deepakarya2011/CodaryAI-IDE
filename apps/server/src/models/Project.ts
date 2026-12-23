import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import { PROJECT_TEMPLATES, type ProjectTemplate } from '@nexus/shared';

export interface IProject extends Document {
  ownerId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  slug: string;
  description?: string;
  template: ProjectTemplate;
  localPath?: string | null;
  language: string;
  framework?: string;
  gitBranch?: string;
  tags: string[];
  pinned: boolean;
  lastOpenedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const projectSchema = new Schema<IProject>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, trim: true, lowercase: true },
    description: { type: String, trim: true, maxlength: 500 },
    template: { type: String, enum: PROJECT_TEMPLATES, default: 'blank' },
    localPath: { type: String, trim: true, maxlength: 1024, default: null },
    language: { type: String, default: 'typescript', trim: true },
    framework: { type: String, trim: true },
    gitBranch: { type: String, trim: true },
    tags: { type: [String], default: [] },
    pinned: { type: Boolean, default: false },
    lastOpenedAt: { type: Date, default: () => new Date(), index: true },
  },
  { timestamps: true, collection: 'projects' },
);

projectSchema.index({ ownerId: 1, workspaceId: 1, slug: 1 }, { unique: true });

export const ProjectModel: Model<IProject> =
  mongoose.models.Project ?? mongoose.model<IProject>('Project', projectSchema);

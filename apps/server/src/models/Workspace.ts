import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { WorkspaceLayoutState } from '@nexus/shared';

export interface IWorkspace extends Document {
  ownerId: Types.ObjectId;
  name: string;
  slug: string;
  description?: string;
  activeProjectId?: Types.ObjectId | null;
  layoutState: WorkspaceLayoutState;
  createdAt: Date;
  updatedAt: Date;
}

const workspaceSchema = new Schema<IWorkspace>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, trim: true, lowercase: true },
    description: { type: String, trim: true, maxlength: 400 },
    activeProjectId: {
      type: Schema.Types.ObjectId,
      ref: 'Project',
      default: null,
    },
    layoutState: {
      leftSidebarOpen: { type: Boolean, default: true },
      leftSidebarWidth: { type: Number, default: 260, min: 180, max: 520 },
      rightSidebarOpen: { type: Boolean, default: true },
      rightSidebarWidth: { type: Number, default: 340, min: 260, max: 640 },
      bottomPanelOpen: { type: Boolean, default: true },
      bottomPanelHeight: { type: Number, default: 220, min: 120, max: 500 },
      activeLeftView: { type: String, default: 'projects' },
      activeRightTab: { type: String, default: 'chat' },
      activeBottomTab: { type: String, default: 'terminal' },
    },
  },
  { timestamps: true, collection: 'workspaces' },
);

workspaceSchema.index({ ownerId: 1, slug: 1 }, { unique: true });

export const WorkspaceModel: Model<IWorkspace> =
  mongoose.models.Workspace ??
  mongoose.model<IWorkspace>('Workspace', workspaceSchema);

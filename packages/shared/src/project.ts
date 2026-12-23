import { z } from 'zod';

export const PROJECT_TEMPLATES = [
  'blank',
  'react-vite-ts',
  'node-express-ts',
  'python-fastapi',
  'nextjs',
  'library-ts',
] as const;

export type ProjectTemplate = (typeof PROJECT_TEMPLATES)[number];

export const createProjectSchema = z.object({
  workspaceId: z.string().min(1, 'Workspace ID is required'),
  name: z.string().trim().min(1, 'Project name is required').max(100),
  description: z.string().trim().max(500).optional(),
  template: z.enum(PROJECT_TEMPLATES).default('blank'),
  localPath: z.string().trim().max(1024).optional(),
  language: z.string().trim().max(40).optional(),
  framework: z.string().trim().max(60).optional(),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  localPath: z.string().trim().max(1024).nullable().optional(),
  language: z.string().trim().max(40).optional(),
  framework: z.string().trim().max(60).optional(),
  gitBranch: z.string().trim().max(120).optional(),
  tags: z.array(z.string().trim().max(32)).max(12).optional(),
  pinned: z.boolean().optional(),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export interface ProjectDTO {
  id: string;
  ownerId: string;
  workspaceId: string;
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
  bridgeConnected: boolean;
  lastOpenedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTemplateInfo {
  id: ProjectTemplate;
  label: string;
  description: string;
  language: string;
  framework: string;
}

export const PROJECT_TEMPLATE_CATALOG: ProjectTemplateInfo[] = [
  {
    id: 'blank',
    label: 'Blank Project',
    description: 'Empty workspace ready for existing or custom files.',
    language: 'plaintext',
    framework: 'None',
  },
  {
    id: 'react-vite-ts',
    label: 'React + Vite + TS',
    description: 'Fast modern frontend with TypeScript and Tailwind CSS.',
    language: 'typescript',
    framework: 'React',
  },
  {
    id: 'node-express-ts',
    label: 'Node + Express + TS',
    description: 'REST API backend with TypeScript and Zod validation.',
    language: 'typescript',
    framework: 'Express',
  },
  {
    id: 'python-fastapi',
    label: 'Python FastAPI',
    description: 'Async Python API service with Pydantic schemas.',
    language: 'python',
    framework: 'FastAPI',
  },
  {
    id: 'nextjs',
    label: 'Next.js App Router',
    description: 'Full-stack React application with TypeScript.',
    language: 'typescript',
    framework: 'Next.js',
  },
  {
    id: 'library-ts',
    label: 'TypeScript Library',
    description: 'Publishable npm package with type declarations.',
    language: 'typescript',
    framework: 'Library',
  },
];

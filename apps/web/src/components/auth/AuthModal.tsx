import { useState, type FormEvent } from 'react';
import { X, Lock, Mail, User as UserIcon } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { api, ApiClientError } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';

export function AuthModal() {
  const { authModalOpen, setAuthModalOpen, setSession } = useAuthStore();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!authModalOpen) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const response =
        mode === 'login'
          ? await api.auth.login({ email, password })
          : await api.auth.register({ name, email, password });
      setSession(response.token, response.user);
      setName('');
      setEmail('');
      setPassword('');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to authenticate. Ensure the backend server and MongoDB are running.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-sm rounded-md border border-nexus-border bg-nexus-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-nexus-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-nexus-text">
              {mode === 'login' ? 'Sign in to Nexus' : 'Create Nexus Account'}
            </h2>
            <p className="text-[11px] text-nexus-muted">
              Sync workspaces, projects, and settings via MongoDB.
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setAuthModalOpen(false)}
            aria-label="Close authentication modal"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4">
          {mode === 'register' && (
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-nexus-muted">Name</span>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-nexus-dim" />
                <Input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Developer"
                  className="pl-8"
                />
              </div>
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-nexus-muted">Email</span>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-nexus-dim" />
              <Input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="pl-8"
              />
            </div>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-nexus-muted">Password</span>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-nexus-dim" />
              <Input
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Your password'}
                className="pl-8"
              />
            </div>
          </label>

          {error && (
            <div className="rounded border border-nexus-danger/30 bg-nexus-danger/10 px-2.5 py-2 text-[11px] text-red-300">
              {error}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={loading}>
            {loading
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
          </Button>

          <div className="pt-1 text-center text-[11px] text-nexus-muted">
            {mode === 'login' ? (
              <>
                No account yet?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className="font-medium text-nexus-accent hover:underline"
                >
                  Create one
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className="font-medium text-nexus-accent hover:underline"
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

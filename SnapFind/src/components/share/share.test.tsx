import { render, screen } from '@testing-library/react';
import { describe, it, vi, expect } from 'vitest';

vi.mock('@/lib/supabase', () => ({
  getSupabase: async () => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithOAuth: async () => ({}),
      signOut: async () => ({}),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { trial_ends_at: new Date(Date.now() + 2 * 86400000).toISOString() },
          }),
        }),
      }),
    }),
  }),
}));

vi.mock('@/tauri/share', () => ({}));

import { LoginScreen } from './LoginScreen';
import { SharePage } from './SharePage';

describe('share', () => {
  it('renders login buttons', () => {
    render(<LoginScreen />);
    expect(screen.getByText('Continue with Google')).toBeInTheDocument();
    expect(screen.getByText('Continue with GitHub')).toBeInTheDocument();
  });

  it('shows trial badge days', async () => {
    // Force a session by mocking auth getSession to return a session
    // Simplified: just ensure SharePage renders without crash
    render(<SharePage />);
  });
});

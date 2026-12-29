// The signed-in user. Asked from the server once, then kept up to date by the calls below.

import { ApiError, get, patch, post } from './api/client.ts';
import type { User } from './api/generated/User.ts';
import { ownFonts } from './fonts/own.svelte.ts';

/** `undefined` until the server has been asked. */
let user = $state.raw<User | null | undefined>(undefined);
let loading: Promise<User | null> | null = null;

async function me(): Promise<User | null> {
  try {
    return await get<User>('/api/auth/me', { signIn: false });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return null;
    throw error;
  }
}

export const session = {
  get user(): User | null {
    return user ?? null;
  },
  async load(): Promise<User | null> {
    if (user !== undefined) return user;
    loading ??= me().finally(() => (loading = null));
    return (user = await loading);
  },
  async register(email: string, password: string, displayName: string) {
    user = await post<User>(
      '/api/auth/register',
      { email, password, displayName },
      { signIn: false }
    );
  },
  async login(email: string, password: string) {
    user = await post<User>('/api/auth/login', { email, password }, { signIn: false });
  },
  async logout() {
    await post('/api/auth/logout', undefined, { signIn: false });
    user = null;
    ownFonts.reset();
  },
  async rename(displayName: string) {
    user = await patch<User>('/api/account', { displayName });
  },
  async changePassword(currentPassword: string, newPassword: string) {
    await post('/api/account/password', { currentPassword, newPassword });
  },
  async deleteAccount(password: string) {
    await post('/api/account/delete', { password });
    user = null;
    ownFonts.reset();
  }
};

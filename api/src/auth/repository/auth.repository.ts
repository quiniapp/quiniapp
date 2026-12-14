import { IAuthLogin } from '@helper/types/auth.type';
import { UnauthorizedError, InternalServerError } from '@helper/errors';
import { supabase } from '@database/db.connection';
import { IUserEntityBack } from '@helper/types/user.type';
import { userCache } from 'api/src/session/cache/user.cache';

/**
 * Columnas del usuario que necesita el middleware de auth: todo lo que usa
 * `parseUser` más las obligatorias del tipo. Sin `password_hash` ni los demás
 * campos de contraseña, para que no queden en el cache en memoria.
 */
const SESSION_USER_COLUMNS = [
  'user_id',
  'number',
  'user_type',
  'name',
  'organization_id',
  'group_id',
  'username',
  'last_name',
  'address',
  'phone',
  'email',
  'disabled',
  'created_at',
  'edited_at',
  'deleted_at',
  'failed_login_attempts',
  'locked_until',
  'last_login_at',
  'last_login_ip',
  'cashier_type',
  'fee',
  'fee_plus',
].join(', ');

export class AuthRepository {
  /**
   * Get user by username (for login)
   * @deprecated Use getUserByUsername instead
   */
  async login(props: IAuthLogin) {
    return this.getUserByUsername(props.username);
  }

  /**
   * Get user by username (for login)
   */
  async getUserByUsername(username: string): Promise<IUserEntityBack> {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('username', username)
      .is('deleted_at', null)
      .eq('disabled', false)
      .single();

    // Si hay error de Supabase o no hay datos, significa que el usuario no existe
    // Por seguridad, usar el mismo mensaje que cuando la contraseña es incorrecta
    if (error || !data) {
      throw new UnauthorizedError('Usuario o contraseña incorrectos');
    }

    return data as IUserEntityBack;
  }

  /**
   * Usuario bloqueado (disabled = true) por username. Solo para avisarle que está bloqueado en el login.
   * Los usernames activos son únicos globalmente, así que a lo sumo hay uno activo; `limit(1)` evita
   * el error de maybeSingle si hubiera varios bloqueados.
   */
  async getDisabledUserByUsername(username: string): Promise<IUserEntityBack | null> {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('username', username)
      .is('deleted_at', null)
      .eq('disabled', true)
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('[AuthRepository] getDisabledUserByUsername failed:', error);
      return null;
    }
    return (data as IUserEntityBack | null) ?? null;
  }

  /**
   * Get user by ID
   */
  async getUserById(userId: string): Promise<IUserEntityBack> {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .single();

    if (error || !data) {
      throw new UnauthorizedError('Usuario no encontrado');
    }

    return data as IUserEntityBack;
  }

  /**
   * Usuario para el middleware de auth (`isAuthenticated`), sin campos de contraseña.
   * Lo lee `userCache`; tira UnauthorizedError si no existe o está dado de baja.
   */
  async getSessionUser(userId: string): Promise<IUserEntityBack> {
    const { data, error } = await supabase
      .from('users')
      .select(SESSION_USER_COLUMNS)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .single();

    if (error || !data) {
      throw new UnauthorizedError('Usuario no encontrado');
    }

    return data as unknown as IUserEntityBack;
  }

  /**
   * Increment failed login attempts
   */
  async incrementFailedAttempts(userId: string): Promise<void> {
    const { error } = await supabase.rpc('increment_failed_attempts', {
      p_user_id: userId,
    });
    userCache.invalidate(userId);
    if (error) {
      console.error('[AuthRepository] increment_failed_attempts RPC failed:', error);
    }
  }

  /**
   * Reset failed login attempts
   */
  async resetFailedAttempts(userId: string): Promise<void> {
    const { error } = await supabase
      .from('users')
      .update({
        failed_login_attempts: 0,
        locked_until: null,
      })
      .eq('user_id', userId);
    userCache.invalidate(userId);

    if (error) {
      console.error('[AuthRepository] Failed to reset failed attempts:', error);
    }
  }

  /**
   * Lock user account
   */
  async lockAccount(userId: string, lockUntil: Date): Promise<void> {
    const { error } = await supabase
      .from('users')
      .update({
        locked_until: lockUntil.toISOString(),
      })
      .eq('user_id', userId);
    userCache.invalidate(userId);

    if (error) {
      console.error('[AuthRepository] Failed to lock account:', error);
      throw new InternalServerError('Failed to lock account');
    }
  }

  /**
   * Unlock account and reset failed attempts
   * Used by administrators to manually unlock blocked accounts
   */
  async unlockAccount(userId: string): Promise<void> {
    const { error } = await supabase
      .from('users')
      .update({
        locked_until: null,
        failed_login_attempts: 0,
      })
      .eq('user_id', userId);
    userCache.invalidate(userId);

    if (error) {
      console.error('[AuthRepository] Failed to unlock account:', error);
      throw new InternalServerError(`Error unlocking account: ${error.message}`);
    }
  }

  /**
   * Update user login metadata
   */
  async updateLoginMetadata(userId: string, ipAddress: string | null): Promise<void> {
    const { error } = await supabase
      .from('users')
      .update({
        last_login_at: new Date().toISOString(),
        last_login_ip: ipAddress,
      })
      .eq('user_id', userId);
    userCache.invalidate(userId);

    if (error) {
      console.error('[AuthRepository] Failed to update login metadata:', error);
    }
  }

  /**
   * Update user password
   */
  async updatePassword(
    userId: string,
    passwordHash: string,
    resetRequired: boolean = false
  ): Promise<void> {
    const { error } = await supabase
      .from('users')
      .update({
        password_hash: passwordHash,
        password_changed_at: new Date().toISOString(),
        password_reset_required: resetRequired,
      })
      .eq('user_id', userId);
    userCache.invalidate(userId);

    if (error) {
      console.error('[AuthRepository] Failed to update password:', error);
      throw new InternalServerError('Failed to update password');
    }
  }
}

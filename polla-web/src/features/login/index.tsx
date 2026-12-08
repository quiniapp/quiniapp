import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { useAuth } from '@/providers/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';

export const LoginPage = () => {
  const { login, isAuth, loading } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // El inicio depende del rol (el Súper entra a Cargar jugada): lo resuelve `/`.
  useEffect(() => {
    if (!loading && isAuth) navigate('/', { replace: true });
  }, [isAuth, loading, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Las mismas reglas y mensajes que `pollaLoginSchema` (la API valida con
    // él), sin zod: importarlo sumaba ~35 KB gzip a la carga inicial.
    const error = !username
      ? 'El usuario es obligatorio'
      : !password
        ? 'La contraseña es obligatoria'
        : null;
    if (error) {
      toast.error(error);
      return;
    }

    setSubmitting(true);
    try {
      await login(username, password);
      // El inicio depende del rol (el Súper entra a Cargar jugada).
      navigate('/', { replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo iniciar sesión');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-sm flex-col gap-4 rounded-xl bg-card p-4 shadow-lg sm:p-6"
      >
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-wide text-foreground">POLLA</h1>
          <p className="text-sm text-muted-foreground">Ingresá con tu usuario</p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="username">Usuario</Label>
          <Input
            id="username"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="password">Contraseña</Label>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <Button type="submit" disabled={submitting}>
          {submitting ? 'Ingresando…' : 'Ingresar'}
        </Button>

        {__COMMIT_DATE__ && (
          <p className="text-center text-xs text-muted-foreground">v{__COMMIT_DATE__}</p>
        )}
      </form>
    </div>
  );
};

export default LoginPage;

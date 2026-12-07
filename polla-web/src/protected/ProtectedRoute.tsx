import { ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { POLLA_USER_TYPE } from '@helper/polla/types/user.type';
import { useAuth } from '@/providers/AuthContext';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { LoadingState } from '@/components/PageHeader';
import { ROUTES } from '@/types/routes.type';
import { homePath } from '@/routes/pages';

// Mientras se valida la sesión: relleno sin texto, para que el LCP sea la
// pantalla real y no este aviso.
const Splash = () => (
  <div aria-busy="true" aria-label="Cargando" className="flex h-screen w-full flex-col gap-4 p-4">
    <Skeleton className="h-12 w-full" />
    <LoadingState />
  </div>
);

/**
 * Admin del modelo anterior, sin grupo: la API le rechaza todo hasta que un
 * superadmin o superior lo asigne a un grupo desde Grupos.
 */
const AdminWithoutGroup = () => {
  const { logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="max-w-sm text-muted-foreground">
        Tu usuario de administrador todavía no tiene grupo. Pedile a un superadministrador que te
        asigne uno.
      </p>
      <Button
        type="button"
        variant="outline"
        onClick={async () => {
          await logout();
          navigate(ROUTES.LOGIN, { replace: true });
        }}
      >
        Salir
      </Button>
    </div>
  );
};

export const ProtectedRoute = ({ children }: { children: ReactNode }) => {
  const { isAuth, loading, user } = useAuth();
  const location = useLocation();

  if (loading) return <Splash />;
  if (!isAuth) return <Navigate to={ROUTES.LOGIN} replace />;
  if (user?.user_type === POLLA_USER_TYPE.ADMIN && !user.polla_group_id) {
    return <AdminWithoutGroup />;
  }

  // Contraseña inicial (OWNER del seed): no se puede usar la app hasta
  // cambiarla. Fuera de ese caso nadie se cambia la contraseña.
  const mustChangePassword = Boolean(user?.password_reset_required);
  const onChangePassword = location.pathname === ROUTES.CHANGE_PASSWORD;

  if (mustChangePassword && !onChangePassword) {
    return <Navigate to={ROUTES.CHANGE_PASSWORD} replace />;
  }
  if (!mustChangePassword && onChangePassword) {
    return <Navigate to={homePath(user?.user_type)} replace />;
  }

  return <>{children}</>;
};

/**
 * Gateo de rol a nivel de ruta, no solo de menú: en QuiniApp cualquiera puede
 * entrar por URL a una pantalla que el menú le esconde.
 */
export const RoleRoute = ({
  allow,
  children,
}: {
  allow: readonly POLLA_USER_TYPE[];
  children: ReactNode;
}) => {
  const { role, loading } = useAuth();

  if (loading) return <Splash />;
  // Una pantalla que no le toca lleva al inicio de su rol (el Súper no tiene
  // Jugadas: va a Cargar jugada).
  if (!role || !allow.includes(role)) return <Navigate to={homePath(role)} replace />;

  return <>{children}</>;
};

/** `/`: Jugadas o, para el Súper, Cargar jugada. */
export const HomeRedirect = () => {
  const { role, loading } = useAuth();

  if (loading) return <Splash />;
  return <Navigate to={homePath(role)} replace />;
};

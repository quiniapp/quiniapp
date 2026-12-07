import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { LayoutSkeleton } from '@/components/skeletons/LayoutSkeleton';
import { ROUTES } from '@/types/routes.type';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

const ProtectedRoute = ({ children }: ProtectedRouteProps) => {
  const { isAuth, loading } = useAuth();
  const location = useLocation();

  // Con snapshot de la visita anterior, `isAuth` ya es true (sesión optimista) y la
  // app se pinta sin esperar a la API; si el servidor la rechaza, se vuelve al login.
  // Sin snapshot, el skeleton cubre la llamada del arranque.
  if (loading) return <LayoutSkeleton />;
  if (!isAuth) return <Navigate to={ROUTES.LOGIN} replace state={{ from: location }} />;

  // Soporta <ProtectedRoute><Layout/></ProtectedRoute> O bien rutas anidadas con <Outlet/>
  return children ? <>{children}</> : <Outlet />;
};

export default ProtectedRoute;

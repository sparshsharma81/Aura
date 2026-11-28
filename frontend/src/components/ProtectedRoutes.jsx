import { useSelector } from 'react-redux';
import { Navigate } from 'react-router-dom';

/** Renders its children only for a logged-in user; otherwise redirects to /login. */
const ProtectedRoutes = ({ children }) => {
  const { user } = useSelector((store) => store.auth);
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
};

export default ProtectedRoutes;

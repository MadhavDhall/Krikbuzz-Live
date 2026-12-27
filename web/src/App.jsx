import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AdminPanel } from './components/AdminPanel.jsx';
import { AuthForm } from './components/AuthForm.jsx';
import { Dashboard } from './components/Dashboard.jsx';
import { useAuth } from './context/AuthContext.jsx';

function AuthenticationRequired() {
  const { user } = useAuth();
  const location = useLocation();

  return user
    ? <Outlet />
    : <Navigate to="/auth" replace state={{ from: location }} />;
}

function AdminAccessDenied() {
  return (
    <main className="admin-access-denied">
      <h1>Admin access required</h1>
      <p>This account does not have permission to open the admin portal.</p>
      <Link to="/">Return to the live centre</Link>
    </main>
  );
}

/** @returns {JSX.Element} The application routes. */
export function App() {
  const { user, isLoading, logout } = useAuth();

  if (isLoading) return <div className="loading-screen">Loading your live centre…</div>;

  return (
    <Routes>
      <Route
        path="/auth"
        element={user ? <Navigate to="/" replace /> : <AuthForm />}
      />
      <Route element={<AuthenticationRequired />}>
        <Route path="/" element={<Dashboard user={user} onSignOut={logout} />} />
        <Route path="/matches/:matchId" element={<Dashboard user={user} onSignOut={logout} />} />
        <Route
          path="/admin"
          element={user?.isAdmin ? <AdminPanel user={user} onSignOut={logout} /> : <AdminAccessDenied />}
        />
      </Route>
      <Route path="*" element={<Navigate to={user ? '/' : '/auth'} replace />} />
    </Routes>
  );
}

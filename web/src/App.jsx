import { AuthForm } from './components/AuthForm.jsx';
import { Dashboard } from './components/Dashboard.jsx';
import { useAuth } from './context/AuthContext.jsx';

/** @returns {JSX.Element} The application shell. */
export function App() {
  const { user, isLoading, logout } = useAuth();

  if (isLoading) return <div className="loading-screen">Loading your live centre…</div>;
  if (user) return <Dashboard user={user} onSignOut={logout} />;

  return <AuthForm />;
}

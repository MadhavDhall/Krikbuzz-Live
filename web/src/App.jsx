import { AuthForm } from './components/AuthForm.jsx';
import { Dashboard } from './components/Dashboard.jsx';
import { AdminPanel } from './components/AdminPanel.jsx';
import { useAuth } from './context/AuthContext.jsx';

/** @returns {JSX.Element} The application shell. */
export function App() {
  const { user, isLoading, logout } = useAuth();

  if (isLoading) return <div className="loading-screen">Loading your live centre…</div>;
  if (user && window.location.pathname === '/admin') {
    if (!user.isAdmin) {
      return (
        <main className="admin-access-denied">
          <h1>Admin access required</h1>
          <p>This account does not have permission to open the admin portal.</p>
          <a href="/">Return to the live centre</a>
        </main>
      );
    }
    return <AdminPanel user={user} onSignOut={logout} />;
  }
  if (user) return <Dashboard user={user} onSignOut={logout} />;

  return <AuthForm />;
}

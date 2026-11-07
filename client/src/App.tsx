import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import Layout from './components/Layout';
import { Spinner } from './components/ui';
import DashboardPage from './pages/DashboardPage';
import FeedbackDetailPage from './pages/FeedbackDetailPage';
import FeedbackPage from './pages/FeedbackPage';
import LoginPage from './pages/LoginPage';
import RouteDetailPage from './pages/RouteDetailPage';
import RoutesPage from './pages/RoutesPage';
import UsersPage from './pages/UsersPage';

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="full-center">
        <Spinner size={40} label="Loading session" />
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/routes" element={<RoutesPage />} />
        <Route path="/routes/:id" element={<RouteDetailPage />} />
        <Route path="/feedback" element={<FeedbackPage />} />
        <Route path="/feedback/:id" element={<FeedbackDetailPage />} />
        {user.role === 'admin' && <Route path="/users" element={<UsersPage />} />}
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route
          path="*"
          element={
            <div className="card empty-state">
              <h2>Page not found</h2>
              <p>The page you requested does not exist.</p>
            </div>
          }
        />
      </Routes>
    </Layout>
  );
}

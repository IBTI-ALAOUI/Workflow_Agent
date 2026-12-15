import { Routes, Route, Navigate } from 'react-router-dom';
import { isAuthenticated } from './hooks/useAuth';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import WorkflowsPage from './pages/WorkflowsPage';
import LegacyEditorPage from './pages/WorkflowEditorPage';
import SpringEditorPage from './editor/SpringEditorPage';
import MonitoringPage from './pages/MonitoringPage';
import RunDetailPage from './pages/RunDetailPage';
import CredentialsPage from './pages/CredentialsPage';
import ProfilePage from './pages/ProfilePage';
import DashboardPage from './pages/DashboardPage';
import ResultsPage from './pages/ResultsPage';
import FormPage from './pages/FormPage';
import LandingPage from './pages/LandingPage';
import Layout from './components/Layout';

// Avec l'API Spring (API_BACKEND=spring), l'éditeur enregistre la définition JSON du workflow ;
// avec l'ancien backend FastAPI, on garde l'éditeur d'origine.
const WorkflowEditorPage = __API_BACKEND__ === 'spring' ? SpringEditorPage : LegacyEditorPage;

function ProtectedRoute({ children }: { children: React.ReactNode }) {
    if (!isAuthenticated()) return <Navigate to="/login" replace />;
    return <>{children}</>;
}

/** Page d'accueil pour les visiteurs ; une personne déjà connectée va directement au tableau de bord. */
function Accueil() {
    return isAuthenticated() ? <Navigate to="/dashboard" replace /> : <LandingPage />;
}

export default function App() {
    return (
        <Routes>
            <Route path="/" element={<Accueil />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />

            <Route
                element={
                    <ProtectedRoute>
                        <Layout />
                    </ProtectedRoute>
                }
            >
                <Route path="dashboard" element={<DashboardPage />} />
                <Route path="workflows" element={<WorkflowsPage />} />
                <Route path="workflows/:id/editor" element={<WorkflowEditorPage />} />
                <Route path="workflows/:id/monitoring" element={<MonitoringPage />} />
                <Route path="workflows/:id/runs/:runId" element={<RunDetailPage />} />
                <Route path="workflows/:id/results" element={<ResultsPage />} />
                <Route path="workflows/:id/form" element={<FormPage />} />
                <Route path="credentials" element={<CredentialsPage />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="connexions" element={<Navigate to="/credentials" replace />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    );
}

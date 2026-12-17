import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import AmbientBackground from './components/AmbientBackground';
import AppLayout from './components/AppLayout';
import RequireAuth from './auth/RequireAuth';
import LoginPage from './pages/LoginPage';
import UpdatePasswordPage from './pages/UpdatePasswordPage';
import PublicFormPage from './pages/PublicFormPage';
import HubPage from './pages/HubPage';
import ProgressPage from './pages/ProgressPage';
import ModulesPage from './pages/ModulesPage';
import ModuleDetailPage from './pages/ModuleDetailPage';
import ToolboxPage from './pages/ToolboxPage';
import OnboardingPage from './pages/OnboardingPage';
import SopsPage from './pages/SopsPage';
import StorePage from './pages/StorePage';
import AdsLibraryPage from './pages/AdsLibraryPage';
import IaPage from './pages/IaPage';
import TestBuilderPage from './pages/TestBuilderPage';
import AdminLayout from './admin/AdminLayout';
import OverviewPage from './admin/OverviewPage';
import UsersPage from './admin/UsersPage';
import ResponsesPage from './admin/ResponsesPage';
import ResponseDetailPage from './admin/ResponseDetailPage';
import FormsPage from './admin/FormsPage';
import ClientsPage from './admin/ClientsPage';
import ClientDetailPage from './admin/ClientDetailPage';
import OnboardingAdminPage from './admin/onboarding/OnboardingAdminPage';
import OnboardingDetailPage from './admin/onboarding/OnboardingDetailPage';
import AgendaPage from './admin/AgendaPage';
import ContentAdminPage from './admin/ContentAdminPage';
import ToolsAdminPage from './admin/ToolsAdminPage';
import TestBuilderAdminPage from './admin/TestBuilderAdminPage';
import FinancePage from './admin/finance/FinancePage';
import LeadsPage from './admin/leads/LeadsPage';
import AgendasPage from './admin/agendas/AgendasPage';
import AsistenciaPage from './admin/asistencia/AsistenciaPage';
import CallsPage from './admin/calls/CallsPage';
import CallDetailPage from './admin/calls/CallDetailPage';
import AdminLeadPage from './admin/leads/AdminLeadPage';
import MetricsPage from './admin/leads/MetricsPage';
import TeamPage from './admin/team/TeamPage';
import SalesPage from './admin/sales/SalesPage';
import CrmConfigPage from './admin/sales/CrmConfigPage';
import TasksPage from './admin/tasks/TasksPage';
import ContentPiecesPage from './admin/funnel/ContentPiecesPage';
import SalesReportsPage from './admin/funnel/SalesReportsPage';
import SdrPage from './crm/SdrPage';
import CloserPage from './crm/CloserPage';
import FullScreenMessage from './components/FullScreenMessage';
import NewLeadSound from './components/NewLeadSound';
import { isSupabaseConfigured } from './lib/supabase';

export default function App() {
  if (!isSupabaseConfigured) {
    return (
      <>
        <AmbientBackground />
        <FullScreenMessage
          title="Falta configurar Supabase"
          text="Creá un archivo .env con VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver .env.example) y reiniciá el servidor."
        />
      </>
    );
  }

  return (
    <>
      <AmbientBackground />
      <NewLeadSound />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/actualizar-clave" element={<UpdatePasswordPage />} />
        <Route path="/f/:slug" element={<PublicFormPage />} />
        <Route
          element={
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          }
        >
          <Route
            element={
              <RequireAuth area="campus">
                <Outlet />
              </RequireAuth>
            }
          >
            <Route index element={<HubPage />} />
            <Route path="avance" element={<ProgressPage />} />
            <Route path="modulos" element={<ModulesPage />} />
            <Route path="modulos/:moduleId" element={<ModuleDetailPage />} />
            <Route path="modulos/:moduleId/:lessonId" element={<ModuleDetailPage />} />
            <Route path="herramientas" element={<ToolboxPage />} />
            <Route path="onboarding" element={<OnboardingPage />} />
            <Route path="tienda" element={<StorePage />} />
            <Route path="ia" element={<IaPage />} />
            <Route path="test-builder" element={<TestBuilderPage />} />
            <Route path="anuncios" element={<AdsLibraryPage />} />
          </Route>
          <Route path="sdr" element={<RequireAuth area="sdr"><SdrPage /></RequireAuth>} />
          <Route path="sdr/:leadLaunchId" element={<RequireAuth area="sdr"><SdrPage /></RequireAuth>} />
          <Route path="sops" element={<RequireAuth area="sops"><SopsPage /></RequireAuth>} />
          <Route path="closer" element={<RequireAuth area="closer"><CloserPage /></RequireAuth>} />
          <Route path="closer/:callId" element={<RequireAuth area="closer"><CloserPage /></RequireAuth>} />
        </Route>
        {/* El admin tiene su propio shell (barra lateral), fuera del layout del campus. */}
        <Route
          path="admin"
          element={
            <RequireAuth area="admin">
              <AdminLayout />
            </RequireAuth>
          }
        >
          <Route index element={<OverviewPage />} />
          <Route path="usuarios" element={<UsersPage />} />
          <Route path="respuestas" element={<ResponsesPage />} />
          <Route path="respuestas/:responseId" element={<ResponseDetailPage />} />
          <Route path="formularios" element={<FormsPage />} />
          <Route path="agenda" element={<AgendaPage />} />
          <Route path="contenido" element={<ContentAdminPage />} />
          <Route path="herramientas" element={<ToolsAdminPage />} />
          <Route path="test-builder" element={<TestBuilderAdminPage />} />
          <Route path="clientes" element={<ClientsPage />} />
          <Route path="clientes/:clientId" element={<ClientDetailPage />} />
          <Route path="onboarding" element={<OnboardingAdminPage />} />
          <Route path="sops" element={<SopsPage embedded />} />
          <Route path="onboarding/:userId" element={<OnboardingDetailPage />} />
          <Route path="finanzas" element={<FinancePage />} />
          <Route path="leads" element={<LeadsPage />} />
          <Route path="agendas" element={<AgendasPage />} />
          <Route path="asistencia" element={<AsistenciaPage />} />
          <Route path="llamadas" element={<CallsPage />} />
          <Route path="llamadas/:callId" element={<CallDetailPage />} />
          <Route path="leads/:leadLaunchId" element={<AdminLeadPage />} />
          <Route path="metricas" element={<MetricsPage />} />
          <Route path="equipo" element={<TeamPage />} />
          <Route path="ventas" element={<SalesPage />} />
          <Route path="crm" element={<CrmConfigPage />} />
          <Route path="tareas" element={<TasksPage />} />
          <Route path="piezas" element={<ContentPiecesPage />} />
          <Route path="reportes-ventas" element={<SalesReportsPage />} />
          <Route path="panel-sdr" element={<SdrPage />} />
          <Route path="panel-closer" element={<CloserPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

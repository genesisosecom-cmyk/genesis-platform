// App de ADMIN (web): dashboard de superadmin, paneles de SDR y closer y SOPs.
// Se publica aparte del campus (otro proyecto de Vercel, otro dominio) y usa la misma base de
// Supabase, así que los datos son los mismos y se actualizan en vivo entre las dos apps.
// Los permisos reales están en el servidor (RLS y funciones `crm_*` / `admin-users`); este
// archivo solo decide qué pantalla ve cada uno.
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import AmbientBackground from './components/AmbientBackground';
import TeamLayout from './components/TeamLayout';
import RequireAuth, { useTeamHome } from './auth/RequireAuth';
import { useAuth } from './auth/AuthContext';
import LoginPage from './pages/LoginPage';
import UpdatePasswordPage from './pages/UpdatePasswordPage';
import SopsPage from './pages/SopsPage';
import AdminLayout from './admin/AdminLayout';
import { AdminThemeProvider } from './admin/theme';
import OverviewPage from './admin/OverviewPage';
import EspaciosPage from './admin/EspaciosPage';
import { ultimoDeFunnel } from './admin/espacios';
import InicioFunnelPage from './admin/funnel/InicioFunnelPage';
import FunnelOverviewSection from './admin/funnel/FunnelOverviewSection';
import NegocioPage, { LowTicketPage, UsoAppPage } from './admin/negocio/NegocioPage';
import PersonasPage from './admin/negocio/PersonasPage';
import PersonaPage from './admin/negocio/PersonaPage';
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
import SeguridadIaPage from './admin/SeguridadIaPage';
import ContactosAdminPage from './admin/ContactosAdminPage';
import FinancePage from './admin/finance/FinancePage';
import LeadsPage from './admin/leads/LeadsPage';
import AgendasPage from './admin/agendas/AgendasPage';
import AsistenciaPage from './admin/asistencia/AsistenciaPage';
import CallsPage from './admin/calls/CallsPage';
import CallDetailPage from './admin/calls/CallDetailPage';
import ObjecionesPage from './admin/analisis/ObjecionesPage';
import AdminLeadPage from './admin/leads/AdminLeadPage';
import MetricsPage from './admin/leads/MetricsPage';
import TeamPage from './admin/team/TeamPage';
import SalesPage from './admin/sales/SalesPage';
import CrmConfigPage from './admin/sales/CrmConfigPage';
import TasksPage from './admin/tasks/TasksPage';
import ContentPiecesPage from './admin/funnel/ContentPiecesPage';
import LeadMagnetsPage from './admin/leadmagnets/LeadMagnetsPage';
import SalesReportsPage from './admin/funnel/SalesReportsPage';
import TestimoniosPage from './admin/wins/TestimoniosPage';
import AnunciosLowPage from './admin/anuncios-low/AnunciosLowPage';
import LandingsPage from './admin/landings/LandingsPage';
import DmPage from './admin/dm/DmPage';
import MetricasDm from './admin/dm/MetricasDm';
import AnalisisDm from './admin/dm/AnalisisDm';
import ScriptDm from './admin/dm/ScriptDm';
import AnalisisWa from './admin/whatsapp/AnalisisWa';
import ScriptWa from './admin/whatsapp/ScriptWa';
import WhatsAppPage from './admin/whatsapp/WhatsAppPage';
import MetricasWa from './admin/whatsapp/MetricasWa';
import SdrPage from './crm/SdrPage';
import CloserPage from './crm/CloserPage';
import FullScreenMessage from './components/FullScreenMessage';
import NewLeadSound from './components/NewLeadSound';
import { isSupabaseConfigured } from './lib/supabase';

/** La raíz manda a cada uno a lo suyo: admin al dashboard, SDR y closer a su panel. */
function TeamHome() {
  const { isAdmin } = useAuth();
  const teamHome = useTeamHome();
  return <Navigate to={isAdmin ? '/admin' : teamHome ?? '/login'} replace />;
}

/** /admin/leads → /admin/webinar/leads (o el espacio de funnel que se usó último), con sus filtros. */
function AlEspacio({ pantalla }: { pantalla: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={`/admin/${ultimoDeFunnel()}/${pantalla}${search}${hash}`} replace />;
}

export default function AdminApp() {
  return (
    <AdminThemeProvider>
      <Pantallas />
    </AdminThemeProvider>
  );
}

function Pantallas() {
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
        <Route path="/login" element={<LoginPage title="Entrá al equipo Genesis" />} />
        <Route path="/actualizar-clave" element={<UpdatePasswordPage />} />
        <Route
          index
          element={
            <RequireAuth area="team">
              <TeamHome />
            </RequireAuth>
          }
        />
        <Route
          element={
            <RequireAuth area="team">
              <TeamLayout />
            </RequireAuth>
          }
        >
          <Route path="sdr" element={<RequireAuth area="sdr"><SdrPage /></RequireAuth>} />
          <Route path="sdr/:leadLaunchId" element={<RequireAuth area="sdr"><SdrPage /></RequireAuth>} />
          <Route path="sops" element={<RequireAuth area="sops"><SopsPage /></RequireAuth>} />
          <Route path="closer" element={<RequireAuth area="closer"><CloserPage /></RequireAuth>} />
          <Route path="closer/:callId" element={<RequireAuth area="closer"><CloserPage /></RequireAuth>} />
          <Route path="dm" element={<RequireAuth area="setter"><DmPage /></RequireAuth>} />
          <Route path="whatsapp" element={<RequireAuth area="setter"><WhatsAppPage /></RequireAuth>} />
        </Route>
        {/* La vista inicial con los cinco espacios. */}
        <Route path="admin" element={<RequireAuth area="admin"><EspaciosPage /></RequireAuth>} />
        {/* Links viejos sin espacio: abren la misma pantalla en el último funnel usado. */}
        {['leads', 'agendas', 'ventas', 'reportes-ventas'].map((r) => (
          <Route key={r} path={`admin/${r}`} element={<RequireAuth area="admin"><AlEspacio pantalla={r} /></RequireAuth>} />
        ))}
        {/* Qué pantalla va en qué espacio: src/admin/espacios.tsx */}
        <Route
          path="admin"
          element={
            <RequireAuth area="admin">
              <AdminLayout />
            </RequireAuth>
          }
        >
          <Route path="resumen" element={<NegocioPage />} />
          <Route path="resumen/funnels" element={<FunnelOverviewSection />} />
          <Route path="resumen/ventas" element={<SalesPage />} />
          {['webinar', 'organico'].map((e) => (
            <Route key={e} path={e}>
              <Route index element={<InicioFunnelPage />} />
              <Route path="leads" element={<LeadsPage />} />
              <Route path="agendas" element={<AgendasPage />} />
              <Route path="ventas" element={<SalesPage />} />
              <Route path="reportes-ventas" element={<SalesReportsPage />} />
            </Route>
          ))}
          <Route path="organico/lead-magnets" element={<LeadMagnetsPage />} />
          <Route path="organico/dm" element={<DmPage />} />
          <Route path="organico/dm/metricas" element={<MetricasDm />} />
          <Route path="organico/dm/analisis" element={<AnalisisDm />} />
          <Route path="organico/dm/script" element={<ScriptDm />} />
          <Route path="organico/whatsapp" element={<WhatsAppPage />} />
          <Route path="organico/whatsapp/metricas" element={<MetricasWa />} />
          <Route path="organico/whatsapp/analisis" element={<AnalisisWa />} />
          <Route path="organico/whatsapp/script" element={<ScriptWa />} />
          <Route path="low-ticket" element={<LowTicketPage />} />
          <Route path="low-ticket/anuncios" element={<AnunciosLowPage />} />
          <Route path="low-ticket/compradores" element={<PersonasPage soloLow />} />
          <Route path="low-ticket/uso" element={<UsoAppPage />} />
          <Route path="alumnos" element={<Navigate to="/admin/resumen-mentoria" replace />} />
          <Route path="negocio" element={<Navigate to="/admin/resumen" replace />} />
          <Route path="personas" element={<PersonasPage />} />
          <Route path="personas/:clave" element={<PersonaPage />} />
          <Route path="resumen-mentoria" element={<OverviewPage />} />
          <Route path="usuarios" element={<UsersPage />} />
          <Route path="respuestas" element={<ResponsesPage />} />
          <Route path="respuestas/:responseId" element={<ResponseDetailPage />} />
          <Route path="formularios" element={<FormsPage />} />
          <Route path="agenda" element={<AgendaPage />} />
          <Route path="contenido" element={<ContentAdminPage />} />
          <Route path="herramientas" element={<ToolsAdminPage />} />
          <Route path="test-builder" element={<TestBuilderAdminPage />} />
          <Route path="seguridad-ia" element={<SeguridadIaPage />} />
          <Route path="contactos" element={<ContactosAdminPage />} />
          <Route path="clientes" element={<ClientsPage />} />
          <Route path="clientes/:clientId" element={<ClientDetailPage />} />
          <Route path="onboarding" element={<OnboardingAdminPage />} />
          <Route path="sops" element={<SopsPage embedded />} />
          <Route path="onboarding/:userId" element={<OnboardingDetailPage />} />
          <Route path="finanzas" element={<FinancePage />} />
          <Route path="asistencia" element={<AsistenciaPage />} />
          <Route path="llamadas" element={<CallsPage />} />
          <Route path="llamadas/:callId" element={<CallDetailPage />} />
          <Route path="objeciones" element={<ObjecionesPage />} />
          <Route path="leads/:leadLaunchId" element={<AdminLeadPage />} />
          <Route path="metricas" element={<MetricsPage />} />
          <Route path="equipo" element={<TeamPage />} />
          <Route path="crm" element={<CrmConfigPage />} />
          <Route path="tareas" element={<TasksPage />} />
          <Route path="piezas" element={<ContentPiecesPage />} />
          <Route path="testimonios" element={<TestimoniosPage />} />
          <Route path="landings" element={<LandingsPage />} />
          <Route path="panel-sdr" element={<SdrPage />} />
          <Route path="panel-closer" element={<CloserPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

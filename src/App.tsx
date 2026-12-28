// App del CAMPUS (alumnos). Es la que va a pasar a ser la app de escritorio.
// No importa nada de src/admin ni de src/crm salvo componentes visuales: el admin y los
// paneles de SDR y closer son otra app (src/AdminApp.tsx) con su propio deploy.
// `npm run check:campus` falla si el bundle del campus trae código del admin.
import { Navigate, Route, Routes } from 'react-router-dom';
import AmbientBackground from './components/AmbientBackground';
import AppLayout from './components/AppLayout';
import RequireAuth from './auth/RequireAuth';
import LoginPage from './pages/LoginPage';
import UpdatePasswordPage from './pages/UpdatePasswordPage';
import ActivatePage from './pages/ActivatePage';
import DownloadPage from './pages/DownloadPage';
import PublicFormPage from './pages/PublicFormPage';
import HubPage from './pages/HubPage';
import ProgressPage from './pages/ProgressPage';
import ModulesPage from './pages/ModulesPage';
import ModuleDetailPage from './pages/ModuleDetailPage';
import ToolboxPage from './pages/ToolboxPage';
import OnboardingPage from './pages/OnboardingPage';
import StorePage from './app/TiendaPage';
import AdsLibraryPage from './pages/AdsLibraryPage';
import IaPage from './pages/IaPage';
import TestBuilderPage from './pages/TestBuilderPage';
import FullScreenMessage from './components/FullScreenMessage';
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
      <Routes>
        <Route path="/demo" element={<AppLayout prefix="/demo" />}><Route path="anuncios" element={<AdsLibraryPage />} /></Route>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/actualizar-clave" element={<UpdatePasswordPage />} />
        <Route path="/activar" element={<ActivatePage />} />
        <Route path="/f/:slug" element={<PublicFormPage />} />
        {/* Página de gracias del low ticket: descarga de la app con la sesión del comprador. Sin el menú del campus. */}
        <Route
          path="/descargar"
          element={
            <RequireAuth area="campus">
              <DownloadPage />
            </RequireAuth>
          }
        />
        <Route
          element={
            <RequireAuth area="campus">
              <AppLayout />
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
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

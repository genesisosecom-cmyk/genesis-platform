// Campus en el NAVEGADOR (alumnos): las pantallas de siempre, sin nada de lo que es solo de la app de escritorio.
// El campus de la app es src/App.tsx; src/main.tsx elige cuál cargar. scripts/check-campus-bundle.mjs revisa que no se mezclen.
import { Navigate, Route, Routes } from 'react-router-dom';
import AmbientBackground from '../components/AmbientBackground';
import AppLayout from './AppLayout';
import RequireAuth from '../auth/RequireAuth';
import LoginPage from '../pages/LoginPage';
import UpdatePasswordPage from '../pages/UpdatePasswordPage';
import ActivatePage from '../pages/ActivatePage';
import DownloadPage from '../pages/DownloadPage';
import PublicFormPage from '../pages/PublicFormPage';
import HubPage from './HubPage';
import ProgressPage from '../pages/ProgressPage';
import ModulesPage from './ModulesPage';
import ModuleDetailPage from './ModuleDetailPage';
import ToolboxPage from './ToolboxPage';
import OnboardingPage from '../pages/OnboardingPage';
import StorePage from '../pages/StorePage';
import FullScreenMessage from '../components/FullScreenMessage';
import { isSupabaseConfigured } from '../lib/supabase';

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
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

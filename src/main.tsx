// Entrada del CAMPUS (alumnos). La del admin es src/admin-main.tsx.
// Dentro de la app de escritorio carga el campus completo; en el navegador, el de siempre.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { ProgressProvider } from './progress/ProgressContext';
import { ContentProvider } from './content/ContentContext';
import { EN_LA_APP } from './lib/enLaApp';

async function abrir() {
  const { default: App } = EN_LA_APP || location.pathname.startsWith('/demo') ? await import('./entrada-app') : await import('./entrada-web');
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <BrowserRouter>
        <AuthProvider>
          <ContentProvider>
            <ProgressProvider>
              <App />
            </ProgressProvider>
          </ContentProvider>
        </AuthProvider>
      </BrowserRouter>
    </React.StrictMode>,
  );
}

void abrir();

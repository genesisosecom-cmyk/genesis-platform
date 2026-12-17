// Entrada de la app de ADMIN (web). Se construye con `npm run build:admin` y se publica aparte.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import AdminApp from './AdminApp';
import { AuthProvider } from './auth/AuthContext';
import { ProgressProvider } from './progress/ProgressContext';
import { ContentProvider } from './content/ContentContext';
import { FunnelProvider } from './funnels/FunnelContext';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ContentProvider>
          <ProgressProvider>
            <FunnelProvider>
              <AdminApp />
            </FunnelProvider>
          </ProgressProvider>
        </ContentProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);

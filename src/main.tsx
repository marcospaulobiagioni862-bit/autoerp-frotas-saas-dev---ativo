import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from './auth/AuthProvider';
import { PublicDriverFormPage } from './components/public/PublicDriverFormPage';
import './index.css';

const publicDriverFormMatch = window.location.pathname.match(/^\/public\/driver-form\/([^/]+)\/?$/);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {publicDriverFormMatch ? (
      <PublicDriverFormPage token={decodeURIComponent(publicDriverFormMatch[1])} />
    ) : (
      <AuthProvider>
        <App />
      </AuthProvider>
    )}
  </StrictMode>,
);

import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles.css';
import App from './App.tsx';
import { LanguageProvider } from './i18n.tsx';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </React.StrictMode>
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SettingsProvider } from './SettingsContext.jsx';
import { PublicLayout } from './components/PublicLayout.jsx';
import HomePage from './pages/HomePage.jsx';
import TrackPage from './pages/TrackPage.jsx';
import PaymentResultPage from './pages/PaymentResultPage.jsx';
import './styles/site.css';
import './styles/track.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <SettingsProvider>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route index element={<HomePage />} />
            <Route path="track" element={<TrackPage />} />
            <Route path="payment-result" element={<PaymentResultPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </SettingsProvider>
    </BrowserRouter>
  </StrictMode>
);

import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { apiRequest } from '../shared/api.js';
import { useFavicon } from '../shared/BrandLogo.jsx';
import { AuthProvider, useAuth } from './AuthContext.jsx';
import LoginPage from './pages/LoginPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import OrdersPage from './pages/OrdersPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import { AdminLayout } from './components/AdminLayout.jsx';
import WhatsAppPage from './pages/WhatsAppPage.jsx';
import PaymentPage from './pages/PaymentPage.jsx';
import ReportsPage from './pages/ReportsPage.jsx';
import './styles/admin.css';
import './styles/orders.css';
import './styles/whatsapp.css';
import './styles/theme.css';

function AdminApp() {
  const { session } = useAuth();
  const [logoUrl, setLogoUrl] = useState('');

  useEffect(() => {
    apiRequest('/settings')
      .then(({ settings }) => setLogoUrl(settings?.logoImage || ''))
      .catch(error => console.warn('The shared site logo could not be loaded.', error));
  }, []);
  useFavicon(logoUrl);

  return (
    !session ? <LoginPage /> : (
      <Routes>
        <Route element={<AdminLayout logoUrl={logoUrl} />}>
          <Route index element={<DashboardPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="payment" element={<PaymentPage />} />
          <Route path="whatsapp" element={<WhatsAppPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    )
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter basename="/admin">
      <AuthProvider>
        <AdminApp />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>
);

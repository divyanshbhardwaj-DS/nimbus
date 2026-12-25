import { Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { RequireAdmin, RequireAuth } from './components/RouteGuards';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { HostsPage } from './pages/HostsPage';
import { HostDetailPage } from './pages/HostDetailPage';
import { VmsPage } from './pages/VmsPage';
import { VmDetailPage } from './pages/VmDetailPage';
import { TenantsPage } from './pages/TenantsPage';
import { TenantDetailPage } from './pages/TenantDetailPage';
import { BillingPage } from './pages/BillingPage';
import { EventsPage } from './pages/EventsPage';
import { SettingsPage } from './pages/SettingsPage';
import { AutoscalingPage } from './pages/AutoscalingPage';
import { AssistantPage } from './pages/AssistantPage';
import { NotFoundPage } from './pages/NotFoundPage';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<DashboardPage />} />
        <Route path="/vms" element={<VmsPage />} />
        <Route path="/vms/:id" element={<VmDetailPage />} />
        <Route
          path="/hosts"
          element={
            <RequireAdmin>
              <HostsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/hosts/:id"
          element={
            <RequireAdmin>
              <HostDetailPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/tenants"
          element={
            <RequireAdmin>
              <TenantsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/tenants/:id"
          element={
            <RequireAdmin>
              <TenantDetailPage />
            </RequireAdmin>
          }
        />
        <Route path="/billing" element={<BillingPage />} />
        <Route path="/events" element={<EventsPage />} />
        <Route path="/autoscaling" element={<AutoscalingPage />} />
        <Route path="/assistant" element={<AssistantPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

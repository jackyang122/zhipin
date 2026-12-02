import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import AppShell from './components/shell/AppShell';
import GuideSandbox from './pages/GuideSandbox';
import GuideReportPage from './pages/GuideReport';
import ProductLibrary from './pages/ProductLibrary';
import Redlines from './pages/Redlines';
import OrbSettings from './pages/OrbSettings';
import AuthCallback from './pages/AuthCallback';
import AuthError from './pages/AuthError';

const queryClient = new QueryClient();

const AppRoutes = () => (
  <Routes>
    <Route path="/auth/callback" element={<AuthCallback />} />
    <Route path="/auth/error" element={<AuthError />} />
    <Route path="/" element={<AppShell><GuideSandbox /></AppShell>} />
    <Route path="/report" element={<AppShell><GuideReportPage /></AppShell>} />
    <Route path="/products" element={<AppShell><ProductLibrary /></AppShell>} />
    <Route path="/redlines" element={<AppShell><Redlines /></AppShell>} />
    <Route path="/orb" element={<AppShell><OrbSettings /></AppShell>} />
    <Route path="*" element={<AppShell><GuideSandbox /></AppShell>} />
  </Routes>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
export { AppRoutes };
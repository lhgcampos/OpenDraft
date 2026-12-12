import { onlineServicesEnabled } from './services/onlinePolicy.js';
import { useEffect, useSyncExternalStore } from 'react';
import ExternalSaveReview from './components/ExternalSaveReview.jsx';
import { Routes, Route } from 'react-router-dom';
import ScreenplayEditor from './components/ScreenplayEditor.jsx';
import TreatmentEditor from './components/TreatmentEditor.jsx';
import ProjectList from './components/ProjectList.jsx';
import ProjectView from './components/ProjectView.jsx';
import SettingsPage from './components/SettingsPage.jsx';
import Toast from './components/Toast.jsx';
import DemoBanner from './components/DemoBanner.jsx';
import UpdateBanner from './components/UpdateBanner.jsx';
import AuthGate from './components/AuthGate.jsx';
import AuthBootstrap from './components/AuthBootstrap.jsx';
import StorageFallbackDialog from './components/StorageFallbackDialog.jsx';
import SaveErrorDialog from './components/SaveErrorDialog.jsx';
import OneDriveWarningDialog from './components/OneDriveWarningDialog.jsx';
import LinkedFileSync from './components/LinkedFileSync.jsx';
import PdfImportPreviewHost from './components/PdfImportPreview.jsx';
import VerifyEmailRoute from './components/VerifyEmailRoute.jsx';
import ResetPasswordRoute from './components/ResetPasswordRoute.jsx';
import ReaderPage from './components/ReaderPage.jsx';
import { pluginRegistry } from './plugins/registry.js';
import { installFileDropGuard } from './utils/fileDropGuard.js';
// Registers the core add-ons (off until the writer turns them on). Imported
// here rather than in main.tsx so a host app that reuses this App gets them
// too.
import './addons/index.js';
import './styles/screenplay.css';
import './styles/avScript.css';
import './styles/tableRead.css';
import { SyncIssuesPanel } from './components/SyncIssues.jsx';

function App() {
  useSyncExternalStore(pluginRegistry.subscribe, pluginRegistry.getRevision, pluginRegistry.getRevision);
  const online = onlineServicesEnabled();
  const pluginRoutes = pluginRegistry.getRoutes();

  // On every screen, a file dropped outside a drop target must not make the
  // web view navigate to it (and lose the app). See utils/fileDropGuard.
  useEffect(() => installFileDropGuard(window), []);
  // Plugins can swap built-in route components without
  // forking this file. Each lookup returns the registered override or
  // falls back to the core component.
  const ProjectViewC =
    pluginRegistry.getRouteOverride('/project/:projectId') ?? ProjectView;
  const ProjectListC =
    pluginRegistry.getRouteOverride('/projects') ?? ProjectList;
  const SettingsPageC =
    pluginRegistry.getRouteOverride('/settings') ?? SettingsPage;

  return (
    <>
      <DemoBanner />
      {online && <UpdateBanner />}
      <Routes>
        <Route path="/" element={<ScreenplayEditor />} />
        {online && <Route path="/verify" element={<VerifyEmailRoute />} />}
        {online && <Route path="/reset-password" element={<ResetPasswordRoute />} />}
        {online && <Route path="/read/:token" element={<ReaderPage />} />}
        <Route path="/projects" element={<ProjectListC />} />
        <Route path="/project/:projectId" element={<ProjectViewC />} />
        <Route path="/project/:projectId/edit/:scriptId" element={<ScreenplayEditor />} />
        <Route path="/project/:projectId/treatment/:scriptId" element={<TreatmentEditor />} />
        <Route path="/project/:projectId/history/:scriptId/:commitHash" element={<ScreenplayEditor />} />
        {online && <Route path="/collab/:collabToken" element={<ScreenplayEditor />} />}
        <Route path="/settings" element={<SettingsPageC />} />
        {pluginRoutes.map((r) => (
          <Route key={r.path} path={r.path} element={<r.component />} />
        ))}
      </Routes>
      <ExternalSaveReview />
      <Toast />
      {online && <AuthGate />}
      {online && <AuthBootstrap />}
      <StorageFallbackDialog />
      <SaveErrorDialog />
      <OneDriveWarningDialog />
      <LinkedFileSync />
      <PdfImportPreviewHost />
      {online && <SyncIssuesPanel />}
    </>
  );
}

export default App;

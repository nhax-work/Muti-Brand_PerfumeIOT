import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { AppProviders } from './app/providers';
import { router } from './app/router';
import { installStaleBuildReload } from './app/stale-build';
import './styles/global.css';

// Tab mở từ bản deploy trước xin chunk đã bị thay: tự tải lại để lấy bản mới.
installStaleBuildReload();

const container = document.getElementById('root');
if (!container) throw new Error('Thiếu phần tử #root trong index.html');

createRoot(container).render(
  <StrictMode>
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>
  </StrictMode>,
);

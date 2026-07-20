import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Providers } from '@/app/providers';
import { AppLayout } from '@/app/layout';
import { SpotPage } from '@/pages/SpotPage';
import { StreamPage } from '@/pages/StreamPage';
import { SubPage } from '@/pages/SubPage';

export default function App() {
  return (
    <Providers>
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<SpotPage />} />
            <Route path="stream" element={<StreamPage />} />
            <Route path="sub" element={<SubPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </Providers>
  );
}

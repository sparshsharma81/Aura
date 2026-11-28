import { Outlet } from 'react-router-dom';

import LeftSideBar from './LeftSideBar';

/**
 * App shell. Phones: top bar + bottom tab bar. Tablets: 72px icon rail.
 * Desktop: 245px sidebar with labels.
 */
const MainLayout = () => (
  <div className="min-h-[100dvh] bg-white">
    <LeftSideBar />
    <main className="pt-14 pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pt-0 md:pb-0 md:ml-[72px] lg:ml-[245px]">
      <Outlet />
    </main>
  </div>
);

export default MainLayout;

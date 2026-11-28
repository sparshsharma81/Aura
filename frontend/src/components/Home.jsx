import { Outlet } from 'react-router-dom';

import useGetSuggestedUsers from '@/hooks/useGetSuggestedUsers';

import Feed from './Feed';
import RightSideBar from './RightSideBar';

const Home = () => {
  useGetSuggestedUsers();
  return (
    <div className="flex">
      <div className="flex-grow min-w-0">
        <Feed />
        <Outlet />
      </div>
      <RightSideBar />
    </div>
  );
};

export default Home;

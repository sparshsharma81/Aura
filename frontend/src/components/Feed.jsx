import React from 'react';
import Posts from './Posts';
import StoriesBar from './stories/StoriesBar';

const Feed = () => {
  return (
    <div className="flex-1 min-w-0 my-2 md:my-8 flex flex-col items-center px-2 sm:px-4">
      <StoriesBar />
      <Posts />
    </div>
  );
};

export default Feed;

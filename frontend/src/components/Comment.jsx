import { Link } from 'react-router-dom';

import { formatShortAgo } from '@/lib/time';

import RichText from './RichText';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';

/** One comment: avatar, username, text with clickable #tags/@mentions, and time. */
const Comment = ({ comment }) => {
  const author = comment?.author;
  return (
    <div className="my-2 flex gap-3 items-start">
      <Link to={`/profile/${author?._id}`} className="shrink-0">
        <Avatar className="h-8 w-8">
          <AvatarImage src={author?.profilePicture} alt="" className="object-cover" />
          <AvatarFallback>
            <img src="/profile.jpeg" alt="" className="w-full h-full object-cover" />
          </AvatarFallback>
        </Avatar>
      </Link>
      <div className="text-sm min-w-0">
        <Link to={`/profile/${author?._id}`} className="font-semibold mr-1.5">
          {author?.username || 'Unknown'}
        </Link>
        <RichText text={comment?.text} />
        {comment?.createdAt && (
          <div className="text-xs text-gray-400 mt-0.5">{formatShortAgo(comment.createdAt)}</div>
        )}
      </div>
    </div>
  );
};

export default Comment;

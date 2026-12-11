import { useState } from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router-dom';

import { formatShortAgo } from '@/lib/time';

import RichText from './RichText';
import ReportDialog from './safety/ReportDialog';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';

/** One comment: avatar, username, text with clickable #tags/@mentions, time, and Report. */
const Comment = ({ comment }) => {
  const author = comment?.author;
  const myId = useSelector((store) => store.auth.user?._id);
  const [reportOpen, setReportOpen] = useState(false);
  const isMine = String(author?._id) === String(myId);

  return (
    <div data-testid="comment" className="my-2 flex gap-3 items-start group">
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
        <div className="flex items-center gap-3 text-xs text-gray-500 mt-0.5">
          {comment?.createdAt && <span>{formatShortAgo(comment.createdAt)}</span>}
          {!isMine && comment?._id && (
            <button
              onClick={() => setReportOpen(true)}
              className="hover:text-red-600"
              aria-label="Report comment"
            >
              Report
            </button>
          )}
        </div>
      </div>
      {reportOpen && (
        <ReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          targetType="comment"
          targetId={comment._id}
          label="comment"
        />
      )}
    </div>
  );
};

export default Comment;

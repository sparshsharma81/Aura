import axios from 'axios';
import {
  Ban,
  Bookmark,
  Copy,
  Grid3x3,
  Heart,
  KeyRound,
  Lock,
  MessageCircle,
  MoreHorizontal,
  UserPlus,
  Video,
  VolumeX,
} from 'lucide-react';
import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import useFollowToggle from '@/hooks/useFollowToggle';
import useGetUserProfile from '@/hooks/useGetUserProfile';
import useSafetyActions from '@/hooks/useSafetyActions';
import useSecurityCode from '@/hooks/useSecurityCode';
import { getErrorMessage } from '@/lib/api';
import { ADMIN_USER_ID, API_URL } from '@/lib/config';
import { setSelectedUser, setUserProfile } from '@/redux/authSlice';
import { commentCountOf } from '@/lib/utils';
import { setSelectedPost } from '@/redux/postSlice';

import CommentDialog from './CommentDialog';
import FollowListDialog from './FollowListDialog';
import FollowCodeCard from './FollowCodeCard';
import LoadMoreSentinel from './LoadMoreSentinel';
import ReportDialog from './safety/ReportDialog';
import SuggestedBox from './SuggestedBox';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';

const Profile = () => {
  const { id: userId } = useParams();
  const { refresh } = useGetUserProfile(userId);
  const { userProfile, user } = useSelector((store) => store.auth);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const toggleFollow = useFollowToggle();
  const promptSecurityCode = useSecurityCode();

  const [activeTab, setActiveTab] = useState('posts');
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const { toggleBlock, toggleMute } = useSafetyActions();
  const [commentDialogOpen, setCommentDialogOpen] = useState(false);
  const [followersOpen, setFollowersOpen] = useState(false);
  const [followingOpen, setFollowingOpen] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Wait until the profile for *this* URL has loaded (avoids flashing the previous profile).
  if (!userProfile || String(userProfile._id) !== String(userId)) {
    return <div className="flex justify-center p-10 text-gray-500">Loading...</div>;
  }

  const isOwnProfile = String(user?._id) === String(userProfile._id);
  const isFollowing = Boolean(user?.following?.some((id) => String(id) === String(userProfile._id)));
  const isLocked = Boolean(userProfile.isLocked);
  const requested = Boolean(userProfile.requested);
  const postsCount = userProfile.postsCount ?? userProfile.posts?.length ?? 0;

  const afterFollowChange = async (res) => {
    if (!res?.data?.success) return;
    toast.success(res.data.message);
    const { type } = res.data;
    if (type === 'requested' || type === 'request_cancelled') {
      dispatch(setUserProfile({ ...userProfile, requested: type === 'requested' }));
    } else {
      await refresh(); // follower counts, unlocked posts
    }
  };

  const handleFollowButton = async () => {
    setBusy(true);
    try {
      await afterFollowChange(await toggleFollow(userProfile._id, userProfile.username));
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to update follow state'));
    } finally {
      setBusy(false);
    }
  };

  // Private accounts: follow instantly with the owner's current (rotating) follow code.
  const followWithCode = async () => {
    const res = await promptSecurityCode({
      title: `Follow @${userProfile.username}`,
      description: `Type the follow code @${userProfile.username} shared with you.`,
      confirmLabel: 'Follow',
      submit: (code) => toggleFollow(userProfile._id, userProfile.username, { code }),
    });
    if (res) await afterFollowChange(res);
  };

  const openChat = () => {
    dispatch(setSelectedUser(userProfile));
    navigate(`/chat/${userProfile._id}`);
  };

  const removeUser = async () => {
    if (!window.confirm(`Remove ${userProfile.username} and all of their data? This cannot be undone.`))
      return;
    try {
      const res = await axios.delete(`${API_URL}/api/v1/user/remove/${userProfile._id}`, {
        withCredentials: true,
      });
      toast.success(res.data.message);
      window.location.href = '/';
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to remove user'));
    }
  };

  const copyProfileLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/u/${userProfile.username}`);
      toast.success('Profile link copied');
    } catch {
      toast.error('Could not copy');
    }
  };

  const displayedPosts = activeTab === 'posts' ? userProfile.posts || [] : userProfile.bookmarks || [];

  // The profile response holds the first page of the grid; the rest is loaded on scroll.
  const loadMorePosts = async () => {
    if (loadingMore || !userProfile.postsHasMore || !userProfile.postsCursor) return;
    setLoadingMore(true);
    try {
      const res = await axios.get(`${API_URL}/api/v1/user/${userProfile._id}/posts`, {
        params: { cursor: userProfile.postsCursor },
        withCredentials: true,
      });
      const known = new Set((userProfile.posts || []).map((p) => String(p._id)));
      dispatch(
        setUserProfile({
          ...userProfile,
          posts: [...(userProfile.posts || []), ...res.data.posts.filter((p) => !known.has(String(p._id)))],
          postsHasMore: res.data.hasMore,
          postsCursor: res.data.nextCursor,
        }),
      );
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to load more posts'));
    } finally {
      setLoadingMore(false);
    }
  };

  const followButton = isFollowing ? (
    <Button onClick={handleFollowButton} disabled={busy} variant="secondary" className="h-8">
      Following
    </Button>
  ) : requested ? (
    <Button
      onClick={handleFollowButton}
      disabled={busy}
      variant="secondary"
      className="h-8"
      title="Tap to cancel"
    >
      Requested
    </Button>
  ) : (
    <Button onClick={handleFollowButton} disabled={busy} className="bg-[#0095F6] hover:bg-[#1877c9] h-8">
      {userProfile.isPrivate ? 'Request to follow' : isFollowing ? 'Following' : 'Follow'}
    </Button>
  );

  const unblock = async () => {
    const result = await toggleBlock(userProfile, { confirm: false });
    if (result === false) await refresh();
  };

  if (userProfile.blockedByMe) {
    return (
      <div className="flex flex-col items-center text-center gap-3 py-16 px-4">
        <Avatar className="h-24 w-24 opacity-60">
          <AvatarImage src={userProfile.profilePicture} alt="" className="object-cover" />
          <AvatarFallback>
            <img src="/profile.jpeg" alt="" className="w-full h-full object-cover" />
          </AvatarFallback>
        </Avatar>
        <h1 className="text-xl font-semibold">@{userProfile.username}</h1>
        <p className="text-gray-500 max-w-xs">
          You blocked this account. They can&apos;t see your profile, posts or stories, or message or call
          you.
        </p>
        <Button onClick={unblock} className="bg-[#0095F6] hover:bg-[#1877c9]">
          Unblock
        </Button>
        <Link to="/account/edit" className="text-sm text-gray-500 hover:underline">
          Manage blocked accounts
        </Link>
      </div>
    );
  }

  return (
    <div className="flex max-w-4xl justify-center mx-auto">
      <div className="flex flex-col gap-8 sm:gap-12 p-4 sm:p-6 w-full">
        {/* Header */}
        <div className="grid grid-cols-[auto_1fr] md:grid-cols-[1fr_2fr] gap-4 sm:gap-8 items-center">
          <section className="flex items-center justify-center">
            <Avatar className="h-20 w-20 sm:h-36 sm:w-36">
              <AvatarImage src={userProfile.profilePicture} alt="" className="object-cover" />
              <AvatarFallback>
                <img src="/profile.jpeg" alt="" className="w-full h-full object-cover" />
              </AvatarFallback>
            </Avatar>
          </section>
          <section className="flex flex-col gap-4 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-lg sm:text-xl font-semibold mr-2 flex items-center gap-1">
                {userProfile.username}
                {userProfile.isPrivate && (
                  <Lock size={14} className="text-gray-500" aria-label="Private account" />
                )}
                {userProfile.mutedByMe && (
                  <span className="text-xs font-normal text-gray-500 flex items-center gap-1">
                    <VolumeX size={12} /> Muted
                  </span>
                )}
              </span>
              {isOwnProfile ? (
                <>
                  <Link to="/account/edit">
                    <Button variant="secondary" className="h-8">
                      Edit profile
                    </Button>
                  </Link>
                  <Button variant="secondary" className="h-8" onClick={copyProfileLink}>
                    <Copy size={14} className="mr-1" /> Share profile
                  </Button>
                </>
              ) : (
                <>
                  {followButton}
                  <Button
                    onClick={() => setMenuOpen(true)}
                    variant="secondary"
                    className="h-8 px-2"
                    aria-label="More options"
                  >
                    <MoreHorizontal size={18} />
                  </Button>
                  <Button onClick={openChat} variant="secondary" className="h-8">
                    Message
                  </Button>
                  {String(user?._id) === ADMIN_USER_ID && (
                    <Button variant="destructive" className="h-8" onClick={removeUser}>
                      Remove
                    </Button>
                  )}
                </>
              )}
            </div>
            <div className="flex items-center gap-5 text-sm sm:text-base">
              <span>
                <b>{postsCount}</b> posts
              </span>
              <button onClick={() => !isLocked && setFollowersOpen(true)} disabled={isLocked}>
                <b>{userProfile.followers?.length || 0}</b> followers
              </button>
              <button onClick={() => !isLocked && setFollowingOpen(true)} disabled={isLocked}>
                <b>{userProfile.following?.length || 0}</b> following
              </button>
            </div>
            {userProfile.bio && <p className="text-sm whitespace-pre-wrap">{userProfile.bio}</p>}
          </section>
        </div>

        {/* Owner of a private account: live follow code + requests */}
        {isOwnProfile && userProfile.isPrivate && (
          <div className="grid sm:grid-cols-2 gap-3 -mt-2">
            <FollowCodeCard />
            <Link
              to="/notifications"
              className="rounded-xl border border-gray-200 bg-gray-50 p-4 flex items-center gap-3 hover:bg-gray-100"
            >
              <UserPlus className="text-[#0095F6]" />
              <div className="text-sm">
                <div className="font-semibold">Follow requests</div>
                <div className="text-gray-500">
                  {userProfile.followRequestsCount
                    ? `${userProfile.followRequestsCount} waiting for your approval`
                    : 'No pending requests'}
                </div>
              </div>
            </Link>
          </div>
        )}

        {/* Content */}
        <div className="border-t border-t-gray-200">
          {isLocked ? (
            <div className="flex flex-col items-center justify-center text-center py-14 gap-3 px-4">
              <div className="h-20 w-20 rounded-full border-2 border-black flex items-center justify-center">
                <Lock className="h-8 w-8" />
              </div>
              <p className="font-semibold text-lg">This account is private</p>
              <p className="text-sm text-gray-500 max-w-xs">
                Send a follow request for @{userProfile.username} to approve, or type their follow code to see
                their posts right away.
              </p>
              <div className="flex flex-col sm:flex-row gap-2 mt-2 w-full max-w-xs sm:max-w-none sm:w-auto">
                {requested ? (
                  <Button variant="secondary" onClick={handleFollowButton} disabled={busy}>
                    Requested · Cancel
                  </Button>
                ) : (
                  <Button
                    className="bg-[#0095F6] hover:bg-[#1877c9]"
                    onClick={handleFollowButton}
                    disabled={busy}
                  >
                    <UserPlus size={16} className="mr-1.5" /> Request to follow
                  </Button>
                )}
                <Button variant="secondary" onClick={followWithCode} disabled={busy}>
                  <KeyRound size={16} className="mr-1.5" /> Enter follow code
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-center gap-10 sm:gap-14 text-xs font-semibold tracking-widest">
                <button
                  className={`py-3 flex items-center gap-1.5 border-t ${activeTab === 'posts' ? 'border-black' : 'border-transparent text-gray-500'}`}
                  onClick={() => setActiveTab('posts')}
                >
                  <Grid3x3 size={14} /> POSTS
                </button>
                {isOwnProfile && (
                  <button
                    className={`py-3 flex items-center gap-1.5 border-t ${activeTab === 'saved' ? 'border-black' : 'border-transparent text-gray-500'}`}
                    onClick={() => setActiveTab('saved')}
                  >
                    <Bookmark size={14} /> SAVED
                  </button>
                )}
              </div>
              {displayedPosts.length === 0 && (
                <p className="text-center text-gray-500 py-12">
                  {activeTab === 'saved' ? 'No saved posts yet.' : 'No posts yet.'}
                </p>
              )}
              <div className="grid grid-cols-3 gap-1 sm:gap-2">
                {displayedPosts.map((post) => (
                  <button
                    key={post._id}
                    data-testid="profile-post"
                    className="relative group aspect-square bg-gray-100"
                    onClick={() => {
                      dispatch(setSelectedPost(post));
                      setCommentDialogOpen(true);
                    }}
                  >
                    <img src={post.image} alt="" loading="lazy" className="w-full h-full object-cover" />
                    {post.media?.length > 1 && (
                      <span className="absolute top-1.5 right-1.5 text-white text-[10px] bg-black/50 rounded px-1">
                        1/{post.media.length}
                      </span>
                    )}
                    {post.media?.some((m) => m.type === 'video') && (
                      <Video size={16} className="absolute top-1.5 right-1.5 text-white drop-shadow" />
                    )}
                    <div className="absolute inset-0 hidden sm:flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
                      <div className="flex items-center text-white gap-5 font-semibold">
                        <span className="flex items-center gap-1.5">
                          <Heart fill="white" size={18} /> {post.likes?.length || 0}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <MessageCircle fill="white" size={18} /> {commentCountOf(post)}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              {activeTab === 'posts' && userProfile.postsHasMore && (
                <LoadMoreSentinel onVisible={loadMorePosts} loading={loadingMore} />
              )}
            </>
          )}
        </div>
        <SuggestedBox />
      </div>

      <CommentDialog open={commentDialogOpen} setOpen={setCommentDialogOpen} scopePosts={displayedPosts} />
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogContent className="sm:max-w-sm p-0 overflow-hidden" showCloseButton={false}>
          <DialogTitle className="sr-only">Options for @{userProfile.username}</DialogTitle>
          <DialogDescription className="sr-only">Report, mute or block this account</DialogDescription>
          <div className="flex flex-col divide-y text-sm">
            <button
              className="py-3.5 text-red-600 font-semibold"
              onClick={() => {
                setMenuOpen(false);
                setReportOpen(true);
              }}
            >
              Report
            </button>
            <button
              className="py-3.5 flex items-center justify-center gap-2"
              onClick={async () => {
                setMenuOpen(false);
                const muted = await toggleMute(userProfile);
                if (muted !== null) dispatch(setUserProfile({ ...userProfile, mutedByMe: muted }));
              }}
            >
              <VolumeX size={16} /> {userProfile.mutedByMe ? 'Unmute' : 'Mute'}
            </button>
            <button
              className="py-3.5 flex items-center justify-center gap-2 text-red-600"
              onClick={async () => {
                setMenuOpen(false);
                if (await toggleBlock(userProfile)) await refresh();
              }}
            >
              <Ban size={16} /> Block
            </button>
            <button className="py-3.5" onClick={() => setMenuOpen(false)}>
              Cancel
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        targetType="user"
        targetId={userProfile._id}
        label="account"
      />
      <FollowListDialog
        open={followersOpen}
        setOpen={setFollowersOpen}
        userId={userProfile._id}
        type="followers"
      />
      <FollowListDialog
        open={followingOpen}
        setOpen={setFollowingOpen}
        userId={userProfile._id}
        type="following"
      />
    </div>
  );
};

export default Profile;

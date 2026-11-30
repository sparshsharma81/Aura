import axios from 'axios';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { setPosts } from '@/redux/postSlice';

import MediaCarousel from './MediaCarousel';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { Textarea } from './ui/textarea';

const MAX_FILES = 10;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

/** New post: up to 10 photos (carousel) or one video, plus a caption with #hashtags and @mentions. */
const CreatePost = ({ open, setOpen }) => {
  const fileRef = useRef(null);
  const [items, setItems] = useState([]); // [{ file, url, type }]
  const [caption, setCaption] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const { user } = useSelector((store) => store.auth);
  const { posts } = useSelector((store) => store.post);
  const dispatch = useDispatch();

  // Release preview URLs on unmount (items removed earlier are released in removeItem/reset).
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => () => itemsRef.current.forEach((item) => URL.revokeObjectURL(item.url)), []);

  const reset = () => {
    items.forEach((item) => URL.revokeObjectURL(item.url));
    setItems([]);
    setCaption('');
    setProgress(0);
  };

  const addFiles = (event) => {
    const chosen = [...(event.target.files || [])];
    event.target.value = '';
    const next = [...items];
    for (const file of chosen) {
      const type = file.type.startsWith('video/') ? 'video' : file.type.startsWith('image/') ? 'image' : null;
      if (!type) {
        toast.error(`${file.name} is not a photo or video.`);
        continue;
      }
      if (type === 'video' && next.some((i) => i.type === 'video')) {
        toast.error('A post can contain only one video.');
        continue;
      }
      if (file.size > (type === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)) {
        toast.error(`${file.name} is too large (photos 10 MB, videos 50 MB).`);
        continue;
      }
      if (next.length >= MAX_FILES) {
        toast.error(`You can add up to ${MAX_FILES} photos or videos.`);
        break;
      }
      next.push({ file, type, url: URL.createObjectURL(file) });
    }
    setItems(next);
  };

  const removeItem = (index) => {
    URL.revokeObjectURL(items[index].url);
    setItems((list) => list.filter((_, i) => i !== index));
  };

  const share = async () => {
    if (!items.length) return;
    const formData = new FormData();
    formData.append('caption', caption);
    items.forEach((item) => formData.append('media', item.file));
    try {
      setLoading(true);
      const res = await axios.post(`${API_URL}/api/v1/post/addpost`, formData, {
        withCredentials: true,
        onUploadProgress: (e) => e.total && setProgress(Math.round((e.loaded / e.total) * 100)),
      });
      if (res.data.success) {
        dispatch(setPosts([res.data.post, ...posts]));
        toast.success(res.data.message);
        setOpen(false);
        reset();
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to create post'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (loading) return;
        setOpen(value);
        if (!value) reset();
      }}
    >
      <DialogContent className="sm:max-w-lg max-h-[92dvh] overflow-y-auto">
        <DialogTitle className="text-center font-semibold">Create new post</DialogTitle>
        <DialogDescription className="sr-only">
          Choose photos or a video and write a caption
        </DialogDescription>

        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/*"
          multiple
          className="hidden"
          onChange={addFiles}
        />

        {items.length === 0 ? (
          <button
            onClick={() => fileRef.current?.click()}
            className="w-full aspect-square rounded-xl border-2 border-dashed border-gray-300 flex flex-col items-center justify-center gap-3 text-gray-500 hover:bg-gray-50"
          >
            <ImagePlus className="h-12 w-12" />
            <span>Select photos or a video</span>
            <span className="text-xs">Up to 10 · photos 10 MB · video 50 MB</span>
          </button>
        ) : (
          <>
            <MediaCarousel
              media={items.map(({ type, url }) => ({ type, url }))}
              className="w-full aspect-square rounded-lg bg-black"
              mediaClassName="w-full h-full object-contain"
            />
            <div className="flex gap-2 overflow-x-auto scrollbar-hide">
              {items.map((item, index) => (
                <div key={item.url} className="relative shrink-0">
                  {item.type === 'video' ? (
                    <video src={item.url} className="h-16 w-16 rounded object-cover" muted />
                  ) : (
                    <img src={item.url} alt="" className="h-16 w-16 rounded object-cover" />
                  )}
                  <button
                    onClick={() => removeItem(index)}
                    className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-black text-white flex items-center justify-center"
                    aria-label="Remove"
                    disabled={loading}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
              {items.length < MAX_FILES && (
                <button
                  onClick={() => fileRef.current?.click()}
                  className="h-16 w-16 shrink-0 rounded border-2 border-dashed border-gray-300 flex items-center justify-center text-gray-500"
                  aria-label="Add more"
                  disabled={loading}
                >
                  <ImagePlus size={20} />
                </button>
              )}
            </div>
          </>
        )}

        <div className="flex gap-3 items-center">
          <Avatar className="h-8 w-8">
            <AvatarImage src={user?.profilePicture} alt="" />
            <AvatarFallback>
              <img src="/profile.jpeg" alt="" className="w-full h-full object-cover" />
            </AvatarFallback>
          </Avatar>
          <span className="font-semibold text-sm">{user?.username}</span>
        </div>
        <Textarea
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          maxLength={2200}
          className="focus-visible:ring-transparent"
          placeholder="Write a caption… use #hashtags and @mention friends"
        />

        <Button
          onClick={share}
          disabled={!items.length || loading}
          className="w-full bg-[#0095F6] hover:bg-[#1877c9]"
        >
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {progress < 100 ? `Uploading ${progress}%` : 'Processing…'}
            </>
          ) : (
            'Share'
          )}
        </Button>
      </DialogContent>
    </Dialog>
  );
};

export default CreatePost;

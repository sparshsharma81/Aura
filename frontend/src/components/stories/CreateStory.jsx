import axios from 'axios';
import { ImagePlus, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';

import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';

const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Dialog to pick a photo, add a caption and share it as a 24-hour story. */
const CreateStory = ({ open, setOpen, onCreated }) => {
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [caption, setCaption] = useState('');
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (!file) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const reset = () => {
    setFile(null);
    setCaption('');
    setSharing(false);
  };

  const close = (next) => {
    if (sharing) return;
    setOpen(next);
    if (!next) reset();
  };

  const pickFile = (event) => {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    if (!chosen.type.startsWith('image/')) {
      toast.error('Please choose an image file.');
      return;
    }
    if (chosen.size > MAX_FILE_BYTES) {
      toast.error('That image is too large (max 10 MB).');
      return;
    }
    setFile(chosen);
  };

  const share = async () => {
    if (!file) return;
    const form = new FormData();
    form.append('image', file);
    form.append('caption', caption.trim());
    setSharing(true);
    try {
      const res = await axios.post(`${API_URL}/api/v1/story`, form, { withCredentials: true });
      toast.success(res.data.message || 'Story shared');
      onCreated?.(res.data.story);
      setOpen(false);
      reset();
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not share your story'));
      setSharing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="text-center font-semibold">Add to your story</DialogTitle>
        <DialogDescription className="sr-only">Choose a photo to share for 24 hours</DialogDescription>

        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={pickFile} />

        {preview ? (
          <div className="relative mx-auto w-full max-w-[280px] aspect-[9/16] rounded-xl overflow-hidden bg-black">
            <img src={preview} alt="Story preview" className="h-full w-full object-cover" />
            {caption.trim() && (
              <div className="absolute bottom-6 inset-x-4 text-center text-white text-sm font-medium bg-black/40 rounded-lg px-3 py-2 break-words">
                {caption}
              </div>
            )}
          </div>
        ) : (
          <button
            onClick={() => fileRef.current?.click()}
            className="mx-auto w-full max-w-[280px] aspect-[9/16] rounded-xl border-2 border-dashed border-gray-300 flex flex-col items-center justify-center gap-3 text-gray-500 hover:bg-gray-50"
          >
            <ImagePlus className="h-10 w-10" />
            <span className="text-sm">Select a photo</span>
          </button>
        )}

        {preview && (
          <>
            <input
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={200}
              placeholder="Add a caption (optional)"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-gray-400"
              aria-label="Story caption"
            />
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => fileRef.current?.click()}
                disabled={sharing}
              >
                Change photo
              </Button>
              <Button className="flex-1 bg-[#0095F6] hover:bg-[#1877c9]" onClick={share} disabled={sharing}>
                {sharing ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Share to story'}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CreateStory;

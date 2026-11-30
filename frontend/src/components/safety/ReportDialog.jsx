import axios from 'axios';
import { ChevronRight, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';

import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';

const REASONS = [
  ['spam', "It's spam"],
  ['nudity', 'Nudity or sexual activity'],
  ['hate', 'Hate speech or symbols'],
  ['harassment', 'Bullying or harassment'],
  ['violence', 'Violence or dangerous organizations'],
  ['false_information', 'False information'],
  ['scam', 'Scam or fraud'],
  ['self_harm', 'Suicide or self-injury'],
  ['other', 'Something else'],
];

/**
 * Report a post, comment, message or account.
 * targetType: 'post' | 'comment' | 'message' | 'user'
 */
const ReportDialog = ({ open, onOpenChange, targetType, targetId, label }) => {
  const [reason, setReason] = useState(null);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);

  const close = (value) => {
    if (sending) return;
    onOpenChange(value);
    if (!value) {
      setReason(null);
      setDetails('');
    }
  };

  const submit = async () => {
    setSending(true);
    try {
      const res = await axios.post(
        `${API_URL}/api/v1/safety/reports`,
        { targetType, targetId, reason, details },
        { withCredentials: true },
      );
      toast.success(res.data.message);
      setSending(false);
      close(false);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not send the report'));
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md p-0 overflow-hidden">
        <div className="border-b border-gray-200 px-4 py-3 text-center">
          <DialogTitle className="font-semibold">Report</DialogTitle>
          <DialogDescription className="sr-only">
            Tell the admin what is wrong with this {label}
          </DialogDescription>
        </div>

        {!reason ? (
          <div>
            <p className="px-4 pt-3 pb-2 font-semibold">Why are you reporting this {label}?</p>
            <div className="max-h-[60vh] overflow-y-auto">
              {REASONS.map(([value, text]) => (
                <button
                  key={value}
                  onClick={() => setReason(value)}
                  className="w-full flex items-center justify-between px-4 py-3 text-sm text-left hover:bg-gray-50"
                >
                  {text}
                  <ChevronRight size={16} className="text-gray-500" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="p-4 space-y-3">
            <p className="text-sm">
              <span className="text-gray-500">Reason:</span>{' '}
              <span className="font-semibold">{REASONS.find(([v]) => v === reason)?.[1]}</span>
            </p>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={500}
              rows={4}
              placeholder="Add details (optional)"
              className="w-full rounded-lg border border-gray-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-gray-400"
              aria-label="Report details"
            />
            <p className="text-xs text-gray-500">
              Reports are anonymous: the account you report won&apos;t see who reported it.
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => setReason(null)}
                disabled={sending}
              >
                Back
              </Button>
              <Button
                className="flex-1 bg-red-600 hover:bg-red-700 text-white"
                onClick={submit}
                disabled={sending}
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Submit report'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ReportDialog;

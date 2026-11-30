import { Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';

import { getErrorMessage } from '@/lib/api';
import { SecurityCodeContext } from '@/lib/securityCode';

import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

/** Renders the security-code dialog and exposes a promise-based way to open it. */
const SecurityCodeProvider = ({ children }) => {
  const [request, setRequest] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const resolverRef = useRef(null);

  const promptSecurityCode = useCallback(
    (options) =>
      new Promise((resolve) => {
        // Cancel any dialog that is already open.
        resolverRef.current?.(null);
        resolverRef.current = resolve;
        setCode('');
        setError('');
        setShowCode(false);
        setRequest(options);
      }),
    [],
  );

  const close = (result) => {
    resolverRef.current?.(result);
    resolverRef.current = null;
    setRequest(null);
    setSubmitting(false);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!code.trim() || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const result = await request.submit(code.trim());
      close(result ?? true);
    } catch (submitError) {
      setError(getErrorMessage(submitError, 'Incorrect security code.'));
      setCode('');
      setSubmitting(false);
    }
  };

  return (
    <SecurityCodeContext.Provider value={promptSecurityCode}>
      {children}
      <Dialog open={Boolean(request)} onOpenChange={(open) => !open && !submitting && close(null)}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={handleSubmit} className="flex flex-col items-center gap-4 text-center">
            <div className="h-14 w-14 rounded-full bg-blue-50 flex items-center justify-center">
              <ShieldCheck className="h-7 w-7 text-[#0095F6]" />
            </div>
            <div className="space-y-1">
              <DialogTitle className="text-lg font-semibold">
                {request?.title || 'Security check'}
              </DialogTitle>
              <DialogDescription className="text-sm text-gray-500">
                {request?.description || 'Enter the security code to continue.'}
              </DialogDescription>
            </div>

            <div className="relative w-full">
              <Input
                autoFocus
                type={showCode ? 'text' : 'password'}
                autoComplete="off"
                inputMode="numeric"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Security code"
                aria-label="Security code"
                aria-invalid={Boolean(error)}
                className="pr-10 text-center tracking-widest"
                disabled={submitting}
              />
              <button
                type="button"
                onClick={() => setShowCode((value) => !value)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-600"
                aria-label={showCode ? 'Hide code' : 'Show code'}
              >
                {showCode ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            {error && (
              <p role="alert" className="text-sm text-red-600 -mt-2">
                {error}
              </p>
            )}

            <div className="flex w-full gap-2">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => close(null)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="flex-1 bg-[#0095F6] hover:bg-[#1877c9]"
                disabled={!code.trim() || submitting}
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  request?.confirmLabel || 'Unlock'
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </SecurityCodeContext.Provider>
  );
};

export default SecurityCodeProvider;

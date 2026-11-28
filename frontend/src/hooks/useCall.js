import { useContext } from 'react';

import { CallContext } from '@/lib/callContext';

/** Access audio/video calling (see CallContext for the API). */
const useCall = () => {
  const value = useContext(CallContext);
  if (!value) throw new Error('useCall must be used inside <CallProvider>');
  return value;
};

export default useCall;

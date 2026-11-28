import { useContext } from 'react';

import { SecurityCodeContext } from '@/lib/securityCode';

/** Returns `promptSecurityCode(options)`; see SecurityCodeContext for details. */
const useSecurityCode = () => {
  const prompt = useContext(SecurityCodeContext);
  if (!prompt) throw new Error('useSecurityCode must be used inside <SecurityCodeProvider>');
  return prompt;
};

export default useSecurityCode;

import { useCallback, useEffect, useState } from 'react';

export default function useUnsavedChanges() {
  const [isDirty, setIsDirty] = useState(false);

  const markDirty = useCallback(() => {
    setIsDirty(true);
  }, []);
  const markClean = useCallback(() => {
    setIsDirty(false);
  }, []);

  const confirmDiscard = useCallback(
    (continueNavigation) => {
      if (isDirty && !window.confirm('Discard your unsaved changes?')) return;
      continueNavigation();
    },
    [isDirty]
  );

  useEffect(() => {
    if (!isDirty) return undefined;

    const handleBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  return { markDirty, markClean, confirmDiscard };
}

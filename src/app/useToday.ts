import { useEffect, useState } from 'react';
import { toIsoDate, type IsoDate } from '../domain/dates.ts';

/** Today's date on this phone, refreshed when the app comes back to the foreground. */
export function useToday(): IsoDate {
  const [today, setToday] = useState(() => toIsoDate(new Date()));

  useEffect(() => {
    const refresh = () => setToday(toIsoDate(new Date()));
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  return today;
}

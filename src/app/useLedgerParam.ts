import { useCallback, useState } from 'react';
import type { Id } from '../domain/model.ts';

const PARAM = 'ledger';

const readParam = () => new URLSearchParams(window.location.search).get(PARAM);

/**
 * The ledger chosen in the switcher, kept in the URL (`?ledger=<id>`) so it
 * survives a reload. The URL is replaced rather than pushed, so switching
 * ledgers doesn't pile up history entries.
 */
export function useLedgerParam(): [Id | null, (id: Id) => void] {
  const [ledgerId, setLedgerId] = useState<Id | null>(readParam);
  const choose = useCallback((id: Id) => {
    const url = new URL(window.location.href);
    url.searchParams.set(PARAM, id);
    window.history.replaceState(window.history.state, '', url);
    setLedgerId(id);
  }, []);
  return [ledgerId, choose];
}

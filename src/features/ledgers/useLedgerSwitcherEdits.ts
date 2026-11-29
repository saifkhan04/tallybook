import { useRef, useState } from 'react';
import type { TallyDatabase } from '../../data/db.ts';
import { LedgerChangeError, reorderLedgers, setLedgerHidden } from '../../data/ledgerSettings.ts';
import type { Id, Ledger } from '../../domain/model.ts';

export function useLedgerSwitcherEdits(db: TallyDatabase) {
  const writing = useRef(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [orderReset, setOrderReset] = useState(0);

  const toggle = async (ledger: Ledger) => {
    if (writing.current) return;
    writing.current = true;
    setSaving(true);
    setProblem(null);
    try {
      await setLedgerHidden(db, ledger.id, !ledger.hidden, new Date());
    } catch (error) {
      setProblem(error instanceof LedgerChangeError && error.problem === 'last-visible-ledger'
        ? 'Keep at least one ledger in the switcher.'
        : 'Couldn’t save visibility. Try again.');
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  const reorder = (ids: Id[]) => {
    setProblem(null);
    void reorderLedgers(db, ids, new Date()).catch(() => {
      setProblem('Couldn’t save the new order. Try again.');
      setOrderReset((reset) => reset + 1);
    });
  };

  return { toggle, reorder, saving, problem, orderReset };
}

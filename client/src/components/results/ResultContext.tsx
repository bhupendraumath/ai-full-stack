import { createContext, useContext } from 'react';
import type { ExtractedFact } from '../../../../shared/types';

export interface ResultContextValue {
  factsById: ReadonlyMap<string, ExtractedFact>;
  documentName: (documentId: string) => string;
  /** Opens the document viewer scrolled to and highlighting the fact's quote. */
  openSource: (fact: ExtractedFact) => void;
}

export const ResultContext = createContext<ResultContextValue | null>(null);

export function useResultContext(): ResultContextValue {
  const ctx = useContext(ResultContext);
  if (!ctx) throw new Error('useResultContext must be used inside <ResultContext.Provider>');
  return ctx;
}

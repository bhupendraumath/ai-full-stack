import { useState } from 'react';
import { ANALYSIS_LIMITS, EXAMPLE_INSTRUCTIONS } from '../../../shared/constants';
import { Spinner } from './common';

interface Props {
  selectedCount: number;
  busy: boolean;
  onSubmit: (instruction: string) => void;
}

export function AnalysisForm({ selectedCount, busy, onSubmit }: Props) {
  const [instruction, setInstruction] = useState<string>(EXAMPLE_INSTRUCTIONS[0] ?? '');
  const trimmed = instruction.trim();
  const tooShort = trimmed.length < ANALYSIS_LIMITS.minInstructionLength;
  const tooMany = selectedCount > ANALYSIS_LIMITS.maxDocumentsPerAnalysis;
  const disabled = busy || tooShort || selectedCount === 0 || tooMany;

  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled) onSubmit(trimmed);
      }}
    >
      <h2 className="panel-title">3. Describe the analysis</h2>
      <textarea
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        maxLength={ANALYSIS_LIMITS.maxInstructionLength}
        rows={4}
        placeholder="e.g. Highlight discrepancies in names, addresses, licence details or revenue figures."
        aria-label="Analysis instruction"
      />
      <div className="examples" aria-label="Example instructions">
        {EXAMPLE_INSTRUCTIONS.map((example) => (
          <button key={example} type="button" className="chip" onClick={() => setInstruction(example)} title={example}>
            {example}
          </button>
        ))}
      </div>
      <div className="form-foot">
        <span className="muted">
          {selectedCount} document{selectedCount === 1 ? '' : 's'} selected
          {tooMany && ` (max ${ANALYSIS_LIMITS.maxDocumentsPerAnalysis})`} · {trimmed.length}/{ANALYSIS_LIMITS.maxInstructionLength}
        </span>
        <button type="submit" className="btn btn-primary" disabled={disabled}>
          {busy ? <Spinner label="Analysing…" /> : 'Run analysis'}
        </button>
      </div>
    </form>
  );
}

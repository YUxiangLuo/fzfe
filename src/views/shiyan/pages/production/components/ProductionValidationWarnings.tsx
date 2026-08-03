import React from 'react';
import { TriangleAlert } from 'lucide-react';

interface ProductionValidationWarningsProps {
  warnings: readonly string[];
  className?: string;
}

/**
 * Surfaces the notices `validatePredictions` raises about the data it accepted
 * but had to correct or downgrade — a negative point forecast clamped to zero,
 * or a legacy record read without interval metadata.
 *
 * These used to go to `console.warn` only, which `vite.config.ts` strips from
 * production builds, so a student whose plan silently changed had no way to
 * know. Fallback uncertainty is deliberately not repeated here; it is reported
 * in aggregate by ProductionForecastAssumptionNote.
 */
const ProductionValidationWarnings: React.FC<ProductionValidationWarningsProps> = ({
  warnings,
  className = '',
}) => {
  if (warnings.length === 0) return null;

  return (
    <div
      className={`flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 ${className}`}
      role="alert"
    >
      <TriangleAlert className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-600" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">需求预测数据已被修正或降级</p>
        <ul className="list-disc space-y-1 pl-5">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      </div>
    </div>
  );
};

export default ProductionValidationWarnings;

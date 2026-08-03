import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle, XCircle } from 'lucide-react';
import type { AdfStationarityRow } from '../../../contexts/ExperimentContext.zustand';
import { getDifferencingGuidance } from './adfGuidance';

export interface DifferencingValidationProps {
  selectedD: number | '';
  adfResults: AdfStationarityRow[];
}

const DifferencingValidation: React.FC<DifferencingValidationProps> = ({ selectedD, adfResults }) => {
  const guidance = useMemo(
    () => getDifferencingGuidance(selectedD, adfResults),
    [selectedD, adfResults],
  );
  const isSupported = guidance.evidence === 'supported';
  const isAdvisory = guidance.evidence === 'advisory';

  return (
    <div className="flex items-center justify-center min-h-[400px]">
      <div className="max-w-md w-full">
        <div className="text-center space-y-6">
          <div className="flex justify-center">
            {isSupported ? (
              <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center">
                <CheckCircle className="w-12 h-12 text-green-600" />
              </div>
            ) : isAdvisory ? (
              <div className="w-20 h-20 bg-amber-100 rounded-full flex items-center justify-center">
                <AlertTriangle className="w-12 h-12 text-amber-600" />
              </div>
            ) : (
              <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center">
                <XCircle className="w-12 h-12 text-red-600" />
              </div>
            )}
          </div>

          <div className="space-y-4">
            <h3 className="text-2xl font-bold text-gray-800">{guidance.message}</h3>
            {guidance.detail && (
              <div className={`rounded-lg border p-4 text-left ${
                isSupported
                  ? 'border-green-200 bg-green-50'
                  : isAdvisory
                    ? 'border-amber-200 bg-amber-50'
                    : 'border-red-200 bg-red-50'
              }`}>
                <p className="text-sm leading-relaxed text-gray-700">
                  {guidance.detail}
                </p>
              </div>
            )}
            <p className="text-sm text-gray-500">
              {guidance.canContinue
                ? '点击“下一步”确认该选择并继续 AICc p、q 逐步搜索'
                : '请点击“上一步”修正差分阶数'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DifferencingValidation;

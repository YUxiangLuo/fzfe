import React, { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface Step {
  id: string;
  name: string;
}

interface ModelStepLayoutProps {
  title: string;
  steps: Step[];
  currentStepId: string;
  onNext: () => void;
  onPrevious: () => void;
  isNextDisabled?: boolean;
  isPreviousDisabled?: boolean;
  children: React.ReactNode;
  nextButtonText?: string;
}

const ModelStepLayout: React.FC<ModelStepLayoutProps> = ({
  title,
  steps,
  currentStepId,
  onNext,
  onPrevious,
  isNextDisabled = false,
  isPreviousDisabled = false,
  children,
  nextButtonText = '下一步',
}) => {
  const currentStepIndex = steps.findIndex(step => step.id === currentStepId);
  const progressRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = progressRef.current;
    const activeStep = container?.querySelector<HTMLElement>('[data-current-step="true"]');
    if (!container || !activeStep) return;

    container.scrollLeft = Math.max(
      0,
      activeStep.offsetLeft - (container.clientWidth - activeStep.clientWidth) / 2,
    );
  }, [currentStepId]);

  return (
    <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200">
      {/* Header with Title and Progress Bar */}
      <div className="border-b border-gray-200 p-4 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-gray-800">{title}</h2>
        </div>
        <div
          ref={progressRef}
          className="-mx-1 overflow-x-auto px-1"
          role="region"
          aria-label={`${title}训练步骤`}
          tabIndex={0}
        >
          <div className="flex min-w-max items-center sm:min-w-full">
            {steps.map((step, index) => {
              const isActive = index === currentStepIndex;
              const isCompleted = index < currentStepIndex;

              return (
                <React.Fragment key={step.id}>
                  <div
                    className="flex shrink-0 items-center gap-2 whitespace-nowrap"
                    data-current-step={isActive ? 'true' : undefined}
                  >
                    <div
                      className={`w-6 h-6 rounded-full flex shrink-0 items-center justify-center text-sm font-bold ${
                        isActive
                          ? 'bg-blue-600 text-white'
                          : isCompleted
                          ? 'bg-green-500 text-white'
                          : 'bg-gray-200 text-gray-500'
                      }`}
                    >
                      {index + 1}
                    </div>
                    <span
                      className={`font-medium ${
                        isActive
                          ? 'text-blue-600'
                          : isCompleted
                          ? 'text-gray-700'
                          : 'text-gray-600'
                      }`}
                    >
                      {step.name}
                    </span>
                  </div>
                  {index < steps.length - 1 && (
                    <div className="mx-3 h-px w-8 shrink-0 bg-gray-200 sm:w-auto sm:flex-1"></div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>

      {/* Content Area */}
      <div
        className="flex-1 overflow-y-auto p-4 sm:p-6"
        role="region"
        tabIndex={0}
        aria-label={`${title}内容滚动区域`}
      >
        {children}
      </div>

      {/* Footer Navigation */}
      <div className="p-4 bg-gray-50 border-t border-gray-200 rounded-b-xl">
        <div className="flex justify-between items-center">
          <button
            onClick={onPrevious}
            disabled={isPreviousDisabled}
            className="flex items-center gap-2 rounded-lg bg-gray-100 px-4 py-3 font-medium text-gray-700 transition-colors hover:bg-gray-200 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400 sm:px-6"
          >
            <ChevronLeft className="w-5 h-5" />
            上一步
          </button>

          <button
            onClick={onNext}
            disabled={isNextDisabled}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-3 font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300 sm:px-6"
          >
            {nextButtonText}
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default ModelStepLayout;

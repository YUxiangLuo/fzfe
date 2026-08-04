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
  footerPrimaryAction?: React.ReactNode;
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
  footerPrimaryAction,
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

  const previousButton = (
    <button
      onClick={onPrevious}
      disabled={isPreviousDisabled}
      className="flex min-h-11 items-center gap-2 rounded-lg bg-gray-100 px-4 py-3 font-medium text-gray-700 transition-colors hover:bg-gray-200 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400 sm:px-6"
    >
      <ChevronLeft className="h-5 w-5" />
      上一步
    </button>
  );

  const nextButton = (
    <button
      onClick={onNext}
      disabled={isNextDisabled}
      className="flex min-h-11 items-center gap-2 rounded-lg bg-blue-600 px-4 py-3 font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300 sm:px-6"
    >
      {nextButtonText}
      <ChevronRight className="h-5 w-5" />
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col rounded-xl border border-gray-200 bg-white shadow-sm">
      {/* Header with Title and Progress Bar */}
      <div className="shrink-0 border-b border-gray-200 p-4 sm:p-6">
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
        className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
        role="region"
        tabIndex={0}
        aria-label={`${title}内容滚动区域`}
      >
        {children}
      </div>

      {/* Footer Navigation */}
      <div className="shrink-0 rounded-b-xl border-t border-gray-200 bg-gray-50 p-4">
        {footerPrimaryAction ? (
          <div
            className="grid grid-cols-2 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
            role="group"
            aria-label={`${title}步骤操作`}
          >
            <div className="col-span-2 row-start-1 flex w-full min-w-0 max-w-full justify-center sm:col-span-1 sm:col-start-2 sm:w-auto sm:max-w-xs md:max-w-md">
              {footerPrimaryAction}
            </div>

            <div className="col-start-1 row-start-2 flex justify-start sm:row-start-1">
              {previousButton}
            </div>

            <div className="col-start-2 row-start-2 flex justify-end sm:col-start-3 sm:row-start-1">
              {nextButton}
            </div>
          </div>
        ) : (
          <div
            className="flex items-center justify-between"
            role="group"
            aria-label={`${title}步骤操作`}
          >
            {previousButton}
            {nextButton}
          </div>
        )}
      </div>
    </div>
  );
};

export default ModelStepLayout;

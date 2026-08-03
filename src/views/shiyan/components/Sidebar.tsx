import React from 'react';
import { Link, useLocation } from 'react-router';
import { 
  Building, 
  Factory, 
  Package, 
  BarChart3, 
  Brain, 
  TrendingUp, 
  Calendar,
  Check,
  Lock
} from 'lucide-react';
import { useExperiment } from '../contexts/ExperimentContext.zustand';
import { TRAINING_LOCK_MESSAGE } from '../constants/routes';

const steps = [
  { id: 1, title: '选择行业', path: '/industry', icon: Building },
  { id: 2, title: '选择企业', path: '/company', icon: Factory },
  { id: 3, title: '选择产品', path: '/product', icon: Package },
  { id: 4, title: '历史数据', path: '/data', icon: BarChart3 },
  { id: 5, title: '需求预测', path: '/model', icon: Brain },
  { id: 6, title: '结果评估', path: '/evaluation', icon: TrendingUp },
  { id: 7, title: '生产计划', path: '/production', icon: Calendar },
];

const Sidebar: React.FC = () => {
  const location = useLocation();
  const { state, ui, isStepCompleted, isStepUnlocked } = useExperiment();
  const { current_step } = state;

  const getStepStatus = (stepId: number) => {
    if (isStepCompleted(stepId)) return 'completed';
    if (stepId === current_step) return 'current';
    if (isStepUnlocked(stepId)) return 'available';
    return 'locked';
  };

  const getStepStyles = (stepId: number) => {
    const status = getStepStatus(stepId);
    const stepPath = steps.find(s => s.id === stepId)?.path || '---';
    const isActive = location.pathname === stepPath || location.pathname.startsWith(stepPath + '/');

    switch (status) {
      case 'completed':
        return `bg-green-50 text-green-700 hover:bg-green-100 border border-green-200 ${isActive ? 'ring-2 ring-green-400' : ''}`;
      case 'current':
        return `bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 ${isActive ? 'ring-2 ring-blue-400' : ''}`;
      case 'available':
        return `bg-gray-50 text-gray-700 hover:bg-gray-100 border border-gray-200 ${isActive ? 'ring-2 ring-gray-300' : ''}`;
      default:
        return 'bg-gray-50 text-gray-600 cursor-not-allowed border border-gray-200';
    }
  };

  const getStepIcon = (step: typeof steps[0], status: string) => {
    const IconComponent = step.icon;
    
    if (status === 'completed') {
      return <Check className="w-5 h-5" />;
    } else if (status === 'locked') {
      return <Lock className="w-5 h-5" />;
    }
    
    return <IconComponent className="w-5 h-5" />;
  };
  
  const completedCount = state.highest_completed_step;

  return (
    <aside className="flex w-full flex-shrink-0 flex-col border-b border-gray-200 bg-white lg:w-80 lg:border-b-0 lg:border-r">
      <nav className="p-3 lg:flex-1 lg:p-6 lg:pt-8" aria-label="实验步骤">
        <div className="lg:space-y-4">
          <div className="hidden text-sm font-medium uppercase tracking-wider text-gray-500 lg:block">
            实验步骤
          </div>
          
          <div className="flex gap-2 overflow-x-auto pb-1 lg:block lg:space-y-2 lg:overflow-visible lg:pb-0">
            {steps.map((step) => {
              const status = getStepStatus(step.id);
              const isLocked = !isStepUnlocked(step.id) || ui.isTrainingLocked;
              
              const content = (
                <div className={`flex w-36 items-center space-x-2 rounded-lg p-2 transition-all lg:w-full lg:space-x-3 lg:p-3 ${getStepStyles(step.id)}`}>
                  <div className="flex-shrink-0">
                    {getStepIcon(step, status)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center space-x-2">
                      <span className="text-xs font-medium">
                        步骤 {step.id}
                      </span>
                    </div>
                    <p className="font-medium truncate">{step.title}</p>
                  </div>
                  <div className="flex-shrink-0">
                    {status === 'completed' && (
                      <div className="w-2 h-2 bg-green-500 rounded-full"></div>
                    )}
                    {status === 'current' && (
                      <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse"></div>
                    )}
                  </div>
                </div>
              );

              return (
                <div
                  key={step.id}
                  title={ui.isTrainingLocked ? TRAINING_LOCK_MESSAGE : undefined}
                  className={`flex-shrink-0 lg:w-full ${ui.isTrainingLocked ? 'cursor-not-allowed' : ''}`}
                >
                  {isLocked ? (
                    content
                  ) : (
                    <Link to={step.path}>
                      {content}
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-8 hidden border-t border-gray-200 pt-8 lg:block">
          <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-gray-600">进度</span>
              <span className="text-sm font-medium text-gray-900">{completedCount}/7</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-2">
              <div 
                className="bg-gradient-to-r from-blue-400 to-blue-600 h-2 rounded-full transition-all duration-500"
                style={{ width: `${(completedCount / 7) * 100}%` }}
              ></div>
            </div>
          </div>
        </div>
      </nav>
    </aside>
  );
};

export default Sidebar;

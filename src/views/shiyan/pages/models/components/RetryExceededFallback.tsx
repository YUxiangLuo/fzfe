import React from 'react';
import type { NavigateFunction } from 'react-router';
import Button from '../../../shared/components/common/Button';

interface RetryExceededFallbackProps {
  navigate: NavigateFunction;
  onRestart?: () => void | Promise<void>;
}

const RetryExceededFallback: React.FC<RetryExceededFallbackProps> = ({ navigate, onRestart }) => {
  return (
    <div className="p-4 border border-amber-300 bg-amber-50 text-amber-800 rounded-md">
      <p className="font-semibold">计算失败</p>
      <p className="mb-4">再次尝试后仍未完成计算。原因可能是网络或模型服务暂时异常，也可能是当前数据量、参数或产品不满足模型要求。您可以清除失败会话后重试；若错误提示与数据有关，再调整数据时段或产品。</p>
      <div className="flex gap-4">
        {onRestart && (
          <Button onClick={() => void onRestart()} variant="primary" size="sm">
            清除失败会话并重新训练
          </Button>
        )}
        <Button onClick={() => navigate('/model/window')} variant="outline" size="sm">
          重新选择数据时段
        </Button>
        <Button onClick={() => navigate('/product')} variant="outline" size="sm">
          重新选择产品
        </Button>
      </div>
    </div>
  );
};

export default RetryExceededFallback;

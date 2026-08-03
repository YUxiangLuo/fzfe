/// <reference lib="dom" />
/// <reference types="bun-types" />

import { describe, expect, it, mock } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import Build from './Build';
import { MAX_LSTM_ADDITIONAL_FEATURES } from './featureContract';

describe('LSTM Build', () => {
  it('describes field loading without claiming that model training has started', () => {
    const view = render(
      <Build
        features={[]}
        setFeatures={mock(() => {})}
        target="销售数量"
        error={null}
        isLoading
        fieldOptions={[]}
        onShowLSTMMethodInfo={mock(() => {})}
      />,
    );

    expect(view.getByText('正在加载字段信息，请稍候…')).toBeTruthy();
    expect(view.queryByText(/正在训练模型/)).toBeNull();
  });

  it('shows custom categorical and identifier-like fields instead of filtering them out', () => {
    const view = render(
      <Build
        features={[]}
        setFeatures={mock(() => {})}
        target="销售数量"
        error={null}
        isLoading={false}
        fieldOptions={['销售数量', 'SKU编码', '渠道类型', 'unused_free_text', '外部,指标']}
        onShowLSTMMethodInfo={mock(() => {})}
      />,
    );

    expect(view.getByLabelText('SKU编码')).toBeTruthy();
    expect(view.getByLabelText('渠道类型')).toBeTruthy();
    expect(view.getByLabelText('unused_free_text')).toBeTruthy();
    expect(view.getByLabelText('外部,指标')).toBeTruthy();
    expect((view.getByLabelText('销售数量（目标字段）') as HTMLInputElement).disabled).toBe(true);
    expect(view.getByText(/附加特征可以不选/)).toBeTruthy();
    expect(view.getByText(/附加特征（可选）/)).toBeTruthy();
  });

  it('shows field type labels and warnings for dirty numeric-like and high-cardinality fields', () => {
    const highCardinalityRows = Array.from({ length: 25 }, (_, index) => [
      String(100 + index),
      index === 3 ? 'not_a_number' : String(20 + index),
      `SKU-${index}`,
    ]);
    const view = render(
      <Build
        features={[]}
        setFeatures={mock(() => {})}
        target="销售数量"
        error={null}
        isLoading={false}
        fieldOptions={['销售数量', '促销投入', 'SKU编码']}
        csvData={[
          ['销售数量', '促销投入', 'SKU编码'],
          ...highCardinalityRows,
        ]}
        onShowLSTMMethodInfo={mock(() => {})}
      />,
    );

    expect(view.getByText('疑似数值')).toBeTruthy();
    expect(view.getByText('高基数类别')).toBeTruthy();
    expect(view.getByText(/系统会按类别字段处理/)).toBeTruthy();
    expect(view.getAllByText(/类别值较多/).length).toBeGreaterThanOrEqual(1);
  });

  it('preserves comma-containing field names when toggling feature selection', () => {
    const setFeatures = mock(() => {});
    const view = render(
      <Build
        features={[]}
        setFeatures={setFeatures}
        target="销售数量"
        error={null}
        isLoading={false}
        fieldOptions={['销售数量', '外部,指标']}
        onShowLSTMMethodInfo={mock(() => {})}
      />,
    );

    fireEvent.click(view.getByLabelText('外部,指标'));

    expect(setFeatures).toHaveBeenCalledWith(['外部,指标']);
  });

  it('enforces the auditable maximum while keeping selected fields removable', () => {
    const features = Array.from(
      { length: MAX_LSTM_ADDITIONAL_FEATURES },
      (_, index) => `特征${index + 1}`,
    );
    const setFeatures = mock(() => {});
    const view = render(
      <Build
        features={features}
        setFeatures={setFeatures}
        target="销售数量"
        error={null}
        isLoading={false}
        fieldOptions={['销售数量', ...features, '第65个候选特征']}
        onShowLSTMMethodInfo={mock(() => {})}
      />,
    );

    expect(view.getByRole('status').textContent).toContain('已达到 64 个附加特征的上限');
    expect(
      (view.getByLabelText('第65个候选特征（已达到 64 个上限）') as HTMLInputElement).disabled,
    ).toBe(true);
    expect((view.getByLabelText('特征1') as HTMLInputElement).disabled).toBe(false);

    fireEvent.click(view.getByLabelText('特征1'));
    expect(setFeatures).toHaveBeenCalledWith(features.slice(1));
  });

  it('asks legacy configurations above the limit to remove features', () => {
    const features = Array.from(
      { length: MAX_LSTM_ADDITIONAL_FEATURES + 1 },
      (_, index) => `特征${index + 1}`,
    );
    const view = render(
      <Build
        features={features}
        setFeatures={mock(() => {})}
        target="销售数量"
        error={null}
        isLoading={false}
        fieldOptions={['销售数量', ...features]}
        onShowLSTMMethodInfo={mock(() => {})}
      />,
    );

    expect(view.getByRole('alert').textContent).toContain('旧配置超过 64 个附加特征');
  });
});

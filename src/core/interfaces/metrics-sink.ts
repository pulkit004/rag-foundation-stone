import { CostMetricEvent } from '../types';

export interface MetricsSink {
  record(event: CostMetricEvent): Promise<void>;
}

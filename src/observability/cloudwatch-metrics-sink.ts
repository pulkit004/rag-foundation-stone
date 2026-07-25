import type { CloudWatchClient, MetricDatum } from '@aws-sdk/client-cloudwatch';
import { MetricsSink } from '../core/interfaces';
import { CostMetricEvent } from '../core/types';

export interface CloudWatchMetricsSinkConfig {
  /** BYO client — same pattern as the Pinecone VectorStore adapter. Caller owns credentials/region. */
  client: CloudWatchClient;
  namespace: string;
}

/**
 * Real CloudWatch adapter: one PutMetricData call per query(), emitting the
 * data points an Alarm/dashboard would watch (latency, cache hit rate,
 * circuit-breaker trips, estimated spend, per-tier breakdown). Deliberately
 * does NOT provision the Alarm, SNS topic, or dashboard themselves — those
 * are infra (Terraform/CDK/console), a separate step from emitting the data.
 */
export class CloudWatchMetricsSink implements MetricsSink {
  private readonly client: CloudWatchClient;
  private readonly namespace: string;

  constructor(config: CloudWatchMetricsSinkConfig) {
    this.client = config.client;
    this.namespace = config.namespace;
  }

  /**
   * Lazily loaded so importing this file (and therefore this whole library)
   * doesn't require @aws-sdk/client-cloudwatch to be installed — it's an
   * optional peer dep, same as googleapis/html-to-text elsewhere. A static
   * top-level import here previously crashed any consumer at require-time
   * even if they never call record(), which only surfaced in a real
   * production install (npm ci --omit=dev) that didn't happen to have it —
   * local dev/tests masked it since it was present as a devDependency.
   */
  private async loadSdk() {
    try {
      return await import('@aws-sdk/client-cloudwatch');
    } catch {
      throw new Error(
        'CloudWatchMetricsSink requires the optional "@aws-sdk/client-cloudwatch" package. Install it with `npm install @aws-sdk/client-cloudwatch`.'
      );
    }
  }

  async record(event: CostMetricEvent): Promise<void> {
    const { PutMetricDataCommand, StandardUnit } = await this.loadSdk();
    const timestamp = new Date(event.ts);
    const dimensions = event.modelTier ? [{ Name: 'ModelTier', Value: event.modelTier }] : undefined;

    const metricData: MetricDatum[] = [
      { MetricName: 'Latency', Unit: StandardUnit.Milliseconds, Value: event.latencyMs, Timestamp: timestamp, Dimensions: dimensions },
      { MetricName: 'CacheHit', Unit: StandardUnit.Count, Value: event.cacheHit ? 1 : 0, Timestamp: timestamp },
      { MetricName: 'CircuitBreakerTripped', Unit: StandardUnit.Count, Value: event.circuitBreakerTripped ? 1 : 0, Timestamp: timestamp },
      { MetricName: 'Refused', Unit: StandardUnit.Count, Value: event.refused ? 1 : 0, Timestamp: timestamp },
    ];

    if (event.estimatedCostUsd !== undefined) {
      metricData.push({
        MetricName: 'EstimatedCostUsd',
        Unit: StandardUnit.None,
        Value: event.estimatedCostUsd,
        Timestamp: timestamp,
        Dimensions: dimensions,
      });
    }

    await this.client.send(new PutMetricDataCommand({ Namespace: this.namespace, MetricData: metricData }));
  }
}

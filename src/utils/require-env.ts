/**
 * Fail-fast environment variable validation.
 * Ported from SetuHQ/docs embed-all.ts.
 *
 * Call at startup to surface missing config immediately
 * rather than failing at first use deep in the pipeline.
 */

/**
 * Requires an environment variable to be set and non-empty.
 * Throws immediately if missing — fail-fast by design.
 */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} environment variable is required but not set`);
  }
  return value;
}

/**
 * Requires multiple environment variables.
 * Returns an object mapping variable names to their values.
 */
export function requireEnvAll(names: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  const missing: string[] = [];

  for (const name of names) {
    const value = process.env[name];
    if (!value) {
      missing.push(name);
    } else {
      result[name] = value;
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}`
    );
  }

  return result;
}

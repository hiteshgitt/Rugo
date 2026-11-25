export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

/** Prints an error without connection strings or parameters, then fails the process. */
export function run(main: () => Promise<void>): void {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message.replace(/\/\/[^@\s]+@/g, '//[redacted]@') : 'failed');
    process.exitCode = 1;
  });
}

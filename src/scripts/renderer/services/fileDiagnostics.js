/** One bounded, in-memory failure. Never retain file bytes or IPC arguments. */


let lastFailure = null;

export function fileFormat(name) {
  const filename = name.split(/[/\\]/).pop() ?? '';
  const dot = filename.lastIndexOf('.');
  const extension = filename.slice(dot + 1).toLowerCase();
  return dot > 0 && /^[a-z0-9]{1,12}$/.test(extension) ? extension : 'unknown';
}

function errorText(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try { return JSON.stringify(error) ?? String(error); }
  catch { return String(error); }
}

export async function withFileDiagnostics(context, operation) {
  try {
    return await operation();
  } catch (error) {
    const message = errorText(error).slice(0, 2048);
    // These prefixes come from safe_file.rs, never guesses based on OS codes.
    const nativeStage = /^Save failed during (destination|staging|backup|replacement|cleanup):/.exec(message)?.[1] ;
    lastFailure = {
      operation: context.operation, format: context.format, stage: nativeStage ?? context.stage,
      ...(context.command ? { command: context.command } : {}),
      occurredAt: new Date().toISOString(), message,
    };
    throw error;
  }
}

export function getLastFileFailure() {
  return lastFailure ? { ...lastFailure } : null;
}

/** Diagnostic data uses stable English field names, like the existing report. */
export function formatFileFailure(failure) {
  return [
    `Time: ${failure.occurredAt}`,
    `Operation: ${failure.operation}`,
    `Format: ${failure.format}`,
    `Stage: ${failure.stage}`,
    ...(failure.command ? [`Command: ${failure.command}`] : []),
    `Error: ${failure.message}`,
  ].join('\n');
}

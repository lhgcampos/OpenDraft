const registry = new Map();

/** Register a command. Registering the same id twice replaces it, so a
 *  consumer (a test, a plugin) can override one deliberately. */
export function registerCommand(spec) {
  registry.set(spec.id, spec);
}

export function listCommands() {
  return Array.from(registry.values()).sort((a, b) => a.id.localeCompare(b.id));
}

export function getCommand(id) {
  return registry.get(id);
}

/**
 * Execute a command by id. Unknown ids and thrown errors become a failed
 * result, never an exception: a model must get an answer it can read.
 */
export function executeCommand(
  id,
  args,
  adapter,
) {
  const command = registry.get(id);
  if (!command) {
    return { ok: false, message: `Unknown command: ${id}` };
  }
  try {
    const result = command.run({ adapter }, args && typeof args === 'object' ? args : {});
    if (!result || typeof result.ok !== 'boolean' || typeof result.message !== 'string') {
      return { ok: false, message: `Command ${id} returned no result` };
    }
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, message: `Command ${id} failed: ${message}` };
  }
}

/** A model tool name: OpenAI requires letters, digits, `_` and `-` only. */
export function toolNameFor(id) {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/**
 * The tool list for a model, plus the map back from the sanitised tool name to
 * the command id (dots became underscores on the way out).
 */
export function commandTools()


 {
  const commandForTool = new Map();
  const tools = listCommands().map((command) => {
    const name = toolNameFor(command.id);
    commandForTool.set(name, command.id);
    return {
      type: 'function' ,
      function: {
        name,
        description: command.description,
        parameters: command.parameters,
      },
    };
  });
  return { tools, commandForTool };
}

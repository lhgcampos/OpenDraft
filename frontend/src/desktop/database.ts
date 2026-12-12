import { invoke } from './bridge';

/** Optionally require an exact row count before committing a write. */
export type DatabaseWrite = [query: string, values: readonly unknown[], expectedRows?: number];

/** Renderer-side handle. The SQLite connection and its location belong to main. */
export default class Database {
  private readonly path: string;

  private constructor(path: string) {
    this.path = path;
  }

  static async load(path: string): Promise<Database> {
    await invoke('db:load', { path });
    return new Database(path);
  }

  execute(query: string, bindValues: readonly unknown[] = []): Promise<{ rowsAffected: number; lastInsertId?: number }> {
    return invoke('db:execute', { path: this.path, query, bindValues });
  }

  select<T>(query: string, bindValues: readonly unknown[] = []): Promise<T> {
    return invoke<T>('db:select', { path: this.path, query, bindValues });
  }

  batch(statements: DatabaseWrite[]): Promise<void> {
    return invoke('db:batch', { path: this.path, statements });
  }

  async migrate(apply: () => Promise<void>): Promise<void> {
    if (!await invoke<boolean>('db:beginMigration', { path: this.path })) return;
    try {
      await apply();
      await invoke('db:finishMigration', { path: this.path, commit: true });
    } catch (error) {
      await invoke('db:finishMigration', { path: this.path, commit: false }).catch(() => {});
      throw error;
    }
  }

}

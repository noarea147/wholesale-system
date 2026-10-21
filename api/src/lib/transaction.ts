import type { Prisma } from "@prisma/client";
import type { Db } from "./db.js";

export type Tx = Prisma.TransactionClient;

/**
 * Runs `work` inside one database transaction with repositories bound to it.
 * Services depend on this function, never on Prisma directly.
 */
export type TransactionRunner<Repos> = <T>(work: (repos: Repos) => Promise<T>) => Promise<T>;

/**
 * Prisma aborts interactive transactions after 5 s by default — right for requests, too short
 * for bulk jobs (catalog import, data migration), which pass a longer `timeoutMs`.
 */
export function createTransactionRunner<Repos>(
  db: Db,
  bindRepos: (tx: Tx) => Repos,
  options: { timeoutMs?: number } = {},
): TransactionRunner<Repos> {
  const settings = options.timeoutMs ? { timeout: options.timeoutMs, maxWait: 10_000 } : undefined;
  return (work) => db.$transaction((tx) => work(bindRepos(tx)), settings);
}

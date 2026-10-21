import { Prisma } from "@prisma/client";

/**
 * A JS Date as a SQL `timestamp` (without time zone) in UTC — the way Prisma stores DateTime columns.
 *
 * In raw SQL use this instead of `${date}::timestamptz`, and `now() AT TIME ZONE 'UTC'` instead of
 * `now()`. Mixing timestamptz with a `timestamp` column makes Postgres convert through the
 * *session* time zone, which silently shifts values by the server's UTC offset.
 */
export function utc(date: Date): Prisma.Sql {
  return Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
}

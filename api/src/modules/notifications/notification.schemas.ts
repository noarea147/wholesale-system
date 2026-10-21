import { z } from "zod";
import { pageQuerySchema } from "../../lib/pagination.js";

export const listQuerySchema = pageQuerySchema.extend({ unreadOnly: z.stringbool().optional() });
export const idParamsSchema = z.object({ notificationId: z.uuid() });
export const deviceSchema = z.strictObject({
  token: z.string().regex(/^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]{10,}\]$/, "Expected an Expo push token"),
  platform: z.enum(["ios", "android"]),
});
export const removeDeviceSchema = deviceSchema.pick({ token: true });

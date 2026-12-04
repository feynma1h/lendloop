import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Re-queue webhook deliveries whose action died mid-flight.
crons.interval(
  "sweep stuck loan events",
  { minutes: 15 },
  internal.notifications.sweepStuck,
  {},
);

export default crons;

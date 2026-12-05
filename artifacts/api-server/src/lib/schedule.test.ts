import { describe, expect, it } from "vitest";
import { CATCH_UP_WINDOW_MS, dueOccurrence, latestOccurrence } from "./schedule";

const NEW_YORK = "America/New_York";
const daily = (time: string) => ({ time, scheduledAt: null });
const at = (iso: string) => new Date(iso);

describe("latestOccurrence", () => {
  it("returns today's time once it has passed in the device timezone", () => {
    // 08:00 EDT is 12:00 UTC.
    expect(latestOccurrence(daily("08:00"), NEW_YORK, at("2026-07-15T12:05:00Z"))).toEqual(at("2026-07-15T12:00:00Z"));
  });

  it("returns yesterday's time while today's is still ahead", () => {
    expect(latestOccurrence(daily("08:00"), NEW_YORK, at("2026-07-15T11:59:00Z"))).toEqual(at("2026-07-14T12:00:00Z"));
  });

  it("crosses midnight and month boundaries", () => {
    // 23:55 EDT on 31 July is 03:55 UTC on 1 August; asked at 00:03 EDT on 1 August.
    expect(latestOccurrence(daily("23:55"), NEW_YORK, at("2026-08-01T04:03:00Z"))).toEqual(at("2026-08-01T03:55:00Z"));
  });

  it("moves a time skipped by the spring-forward jump to just after it", () => {
    // 02:30 does not exist on 8 March 2026 in New York; 03:30 EDT is 07:30 UTC.
    expect(latestOccurrence(daily("02:30"), NEW_YORK, at("2026-03-08T08:00:00Z"))).toEqual(at("2026-03-08T07:30:00Z"));
  });

  it("uses the first of the two 01:30s on the fall-back day", () => {
    // 01:30 EDT (05:30 UTC) comes before 01:30 EST (06:30 UTC) on 1 November 2026.
    expect(latestOccurrence(daily("01:30"), NEW_YORK, at("2026-11-01T07:00:00Z"))).toEqual(at("2026-11-01T05:30:00Z"));
  });

  it("returns a one-time reminder only once its moment has arrived", () => {
    const once = { time: null, scheduledAt: at("2026-07-15T12:00:00Z") };
    expect(latestOccurrence(once, NEW_YORK, at("2026-07-15T11:59:59Z"))).toBeNull();
    expect(latestOccurrence(once, NEW_YORK, at("2026-07-15T12:00:00Z"))).toEqual(once.scheduledAt);
  });
});

describe("dueOccurrence", () => {
  const occurrence = at("2026-07-15T12:00:00Z");
  const reminder = { enabled: true, ...daily("08:00"), lastSentAt: null };

  it("is due within the catch-up window", () => {
    expect(dueOccurrence(reminder, NEW_YORK, occurrence)).toEqual(occurrence);
    expect(dueOccurrence(reminder, NEW_YORK, new Date(occurrence.getTime() + CATCH_UP_WINDOW_MS))).toEqual(occurrence);
  });

  it("is skipped once the catch-up window has passed", () => {
    expect(dueOccurrence(reminder, NEW_YORK, new Date(occurrence.getTime() + CATCH_UP_WINDOW_MS + 1))).toBeNull();
  });

  it("is not repeated after this occurrence was delivered", () => {
    const delivered = { ...reminder, lastSentAt: at("2026-07-15T12:00:20Z") };
    expect(dueOccurrence(delivered, NEW_YORK, at("2026-07-15T12:01:00Z"))).toBeNull();
  });

  it("is due again the next day after yesterday's delivery", () => {
    const deliveredYesterday = { ...reminder, lastSentAt: at("2026-07-14T12:00:20Z") };
    expect(dueOccurrence(deliveredYesterday, NEW_YORK, at("2026-07-15T12:01:00Z"))).toEqual(occurrence);
  });

  it("is never due while paused", () => {
    expect(dueOccurrence({ ...reminder, enabled: false }, NEW_YORK, occurrence)).toBeNull();
  });
});

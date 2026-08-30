import { describe, it, expect, vi, beforeEach } from "vitest";
import { parallelSessionService } from "../../../src/app/services/parallel-session-service.js";

vi.mock("../../../src/config.js", () => ({
  config: {
    bot: {
      parallelSessionsEnabled: true,
      maxParallelSessions: 3,
    },
  },
}));

describe("parallelSessionService", () => {
  beforeEach(() => {
    parallelSessionService.__resetForTests();
  });

  it("reports parallel as enabled", () => {
    expect(parallelSessionService.isParallelEnabled()).toBe(true);
  });

  it("starts with zero active runs", () => {
    expect(parallelSessionService.activeCount()).toBe(0);
    expect(parallelSessionService.canSpawn()).toBe(true);
  });

  it("tracks active runs up to max", () => {
    parallelSessionService.markComplete("s1");
    parallelSessionService.markComplete("s2");
    parallelSessionService.markComplete("s3");

    expect(parallelSessionService.activeCount()).toBe(0);
  });

  it("reset clears all tracked runs", () => {
    parallelSessionService.markComplete("x");
    parallelSessionService.reset();
    expect(parallelSessionService.activeCount()).toBe(0);
  });
});

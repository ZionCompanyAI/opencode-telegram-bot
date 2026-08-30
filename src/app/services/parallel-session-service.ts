import type { Context } from "grammy";
import { opencodeClient } from "../../opencode/client.js";
import { getCurrentProject } from "../stores/settings-store.js";
import { foregroundSessionState } from "../managers/foreground-session-state-manager.js";
import { assistantRunState } from "../managers/assistant-run-state-manager.js";
import { logger } from "../../utils/logger.js";
import { config } from "../../config.js";

interface ParallelRun {
  sessionId: string;
  directory: string;
  startedAt: number;
  prompt: string;
}

class ParallelSessionService {
  private activeRuns = new Map<string, ParallelRun>();

  isParallelEnabled(): boolean {
    return config.bot.parallelSessionsEnabled;
  }

  activeCount(): number {
    return this.activeRuns.size;
  }

  canSpawn(): boolean {
    return this.activeRuns.size < config.bot.maxParallelSessions;
  }

  markComplete(sessionId: string): void {
    this.activeRuns.delete(sessionId);
    foregroundSessionState.markIdle(sessionId);
    assistantRunState.clearRun(sessionId, "parallel_session_complete");
    logger.info(
      `[ParallelSession] Completed: session=${sessionId}, active=${this.activeRuns.size}/${config.bot.maxParallelSessions}`,
    );
  }

  async spawn(
    ctx: Context,
    input: { text: string },
    deps: {
      ensureEventSubscription: (directory: string) => Promise<void>;
    },
  ): Promise<boolean> {
    if (!this.isParallelEnabled() || !this.canSpawn()) {
      return false;
    }

    const currentProject = getCurrentProject();
    if (!currentProject) {
      return false;
    }

    try {
      const { data: session, error } = await opencodeClient.session.create({
        directory: currentProject.worktree,
      });

      if (error || !session) {
        logger.warn("[ParallelSession] Failed to create session:", error);
        return false;
      }

      const run: ParallelRun = {
        sessionId: session.id,
        directory: currentProject.worktree,
        startedAt: Date.now(),
        prompt: input.text,
      };

      this.activeRuns.set(session.id, run);
      foregroundSessionState.markBusy(session.id, run.directory);

      await deps.ensureEventSubscription(run.directory);

      assistantRunState.startRun(session.id, {
        startedAt: run.startedAt,
      });

      const promptOptions: {
        sessionID: string;
        directory: string;
        parts: Array<{ type: "text"; text: string }>;
      } = {
        sessionID: session.id,
        directory: run.directory,
        parts: [{ type: "text", text: input.text }],
      };

      const { error: promptError } = await opencodeClient.session.promptAsync(promptOptions);

      if (promptError) {
        logger.error("[ParallelSession] promptAsync failed:", promptError);
        this.markComplete(session.id);
        await ctx.reply(
          `⚠️ Background task failed to start: ${typeof promptError === "string" ? promptError : "unknown error"}`,
        );
        return false;
      }

      logger.info(
        `[ParallelSession] Spawned: session=${session.id}, active=${this.activeRuns.size}/${config.bot.maxParallelSessions}`,
      );

      return true;
    } catch (err) {
      logger.error("[ParallelSession] Spawn error:", err);
      return false;
    }
  }

  reset(): void {
    for (const [sessionId] of this.activeRuns) {
      foregroundSessionState.markIdle(sessionId);
      assistantRunState.clearRun(sessionId, "parallel_reset");
    }
    this.activeRuns.clear();
  }

  __resetForTests(): void {
    this.reset();
  }
}

export const parallelSessionService = new ParallelSessionService();

import type { FastifyInstance } from "fastify";
import { loadJavaNews, type NewsFeed } from "../../core/news/news-service.js";
import { ok } from "../respond.js";
import type { AppContainer } from "../../container.js";

export async function newsRoutes(app: FastifyInstance, c?: AppContainer): Promise<void> {
  app.get("/api/v1/news", async (_req, reply) => {
    const feed = await loadJavaNews();
    if (c && feed.source === "mojang") {
      await c.toolkit.run("news.cached");
      return ok(reply, feed);
    }
    if (c && feed.source !== "mojang") {
      const cached = c.toolkit.snapshot().newsCache as NewsFeed | null;
      if (cached?.featured) return ok(reply, cached);
    }
    return ok(reply, feed);
  });
}

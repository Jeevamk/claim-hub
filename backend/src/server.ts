// env must be imported first: it loads .env and fails fast on bad configuration.
import { env } from "./config/env";
import app from "./app";
import { connectDB, disconnectDB } from "./config/db";

const SHUTDOWN_TIMEOUT_MS = 10_000;

const startServer = async () => {
  try {
    // Connect to MongoDB before accepting requests
    await connectDB();

    const server = app.listen(env.PORT, () => {
      console.log(`ClaimHub API running on port ${env.PORT}`);
      console.log(`Environment: ${env.NODE_ENV}`);
    });

    server.on("error", (error) => {
      console.error("Server startup error:", error);
      process.exit(1);
    });

    // Graceful shutdown: stop accepting connections, let in-flight requests
    // finish, then close the DB. Force-exit if that takes too long.
    let shuttingDown = false;
    const shutdown = (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`${signal} received, shutting down...`);

      setTimeout(() => {
        console.error("Shutdown timed out, forcing exit");
        process.exit(1);
      }, SHUTDOWN_TIMEOUT_MS).unref();

      server.close(async () => {
        await disconnectDB();
        process.exit(0);
      });
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("unhandledRejection", (reason) => {
      console.error("Unhandled promise rejection:", reason);
      shutdown("unhandledRejection");
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
};

startServer();

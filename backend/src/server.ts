
import "dotenv/config";
import app from "./app";

const PORT = Number(process.env.PORT) || 5000;

const startServer = () => {
  const server = app.listen(PORT, () => {
    console.log(`ClaimHub API running on port ${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV}`);
  });

  server.on("error", (error) => {
    console.error("Server startup error:", error);
    process.exit(1);
  });
};

startServer();

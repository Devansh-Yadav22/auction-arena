import { loadConfig } from "./config.js";
import { createAppServer } from "./server.js";

const config = loadConfig();
const { httpServer, automatedRunner } = createAppServer(config);

// Prevent transient DB outages (e.g. Docker Desktop restarting) from crashing the HTTP server.
process.on("unhandledRejection", (reason) => {
  console.warn("Unhandled rejection:", reason instanceof Error ? reason.message : reason);
});

automatedRunner.start(1000);

httpServer.listen(config.PORT, () => {
  console.log(`Auction Arena server listening on port ${config.PORT}`);
});

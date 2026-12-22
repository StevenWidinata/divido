import { initBotId } from "botid/client/core";

// Vercel BotID: these requests carry a proof that a real browser sent them,
// which the server checks before doing anything costly. Invisible to people.
initBotId({
  protect: [
    { path: "/api/scan", method: "POST" },
    { path: "/api/bills", method: "POST" },
    { path: "/api/bills/*", method: "PUT" },
    { path: "/api/bills/*/paid", method: "POST" },
    { path: "/api/history/*", method: "PUT" },
  ],
});

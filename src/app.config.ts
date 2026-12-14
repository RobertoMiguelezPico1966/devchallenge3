import {
  defineServer,
  defineRoom,
  monitor,
  playground,
  createRouter,
  createEndpoint,
  LobbyRoom,
} from "colyseus";

/**
 * Import your Room files
 */
import { MyRoom } from "./rooms/MyRoom.js";
import {
  findPrivateRoomByCode,
  privateRoomErrorStatus,
} from "./rooms/privateRooms.js";

const server = defineServer({

  /**
   * Define your room handlers:
   */
  rooms: {
    // `filterBy(["mode"])` keeps Carrera and Contrarreloj matchmaking apart:
    // the chosen room option is stored as metadata and used to find a room.
    my_room: defineRoom(MyRoom)
      .enableRealtimeListing()
      .filterBy(["mode", "map"]),
    lobby: defineRoom(LobbyRoom),
  },

  /**
   * Experimental: Define API routes. Built-in integration with the "playground" and SDK.
   *
   * Usage from SDK:
   *   client.http.get("/api/hello").then((response) => {})
   *
   */
  routes: createRouter({
    api_hello: createEndpoint("/api/hello", { method: "GET" }, async (ctx) => {
      return { message: "Hello World" };
    }),
  }),

  /**
   * Bind your custom express routes here:
   * Read more: https://expressjs.com/en/starter/basic-routing.html
   */
  express: (app) => {

    app.get("/hi", (req, res) => {
      res.send("It's time to kick ass and chew bubblegum!");
    });

    const privateRoomCorsOrigin = (process.env.CORS_ORIGIN || "*").trim() || "*";

    // CORS only for private-room lookup (Wasmer-hosted client -> Railway server).
    app.options("/api/private-room", (_req, res) => {
      res.setHeader("Access-Control-Allow-Origin", privateRoomCorsOrigin);
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Accept, Content-Type");
      res.setHeader("Vary", "Origin");
      res.status(204).end();
    });

    /**
     * Resolve a private room code to its room id. The client uses this before
     * calling `joinById`; the room itself validates the code again in onAuth.
     */
    app.get("/api/private-room", async (req, res) => {
      res.setHeader("Access-Control-Allow-Origin", privateRoomCorsOrigin);
      res.setHeader("Vary", "Origin");
      const rawCode =
        typeof req.query.code === "string" ? req.query.code : "";

      try {
        const result = await findPrivateRoomByCode(rawCode);
        if ("error" in result) {
          res
            .status(privateRoomErrorStatus(result.error))
            .json({ error: result.error });
          return;
        }

        res.json({
          roomId: result.roomId,
          mode: result.mode,
          map: result.map,
          code: result.code,
        });
      } catch (error) {
        console.error("private room lookup failed", error);
        res.status(500).json({ error: "unavailable" });
      }
    });

    /**
     * Use @colyseus/monitor
     * If you expose it in production, make sure to protect it with a password:
     * https://docs.colyseus.io/tools/monitoring#password-protection
     */
    if (process.env.NODE_ENV !== "production") {
      app.use("/monitor", monitor());
    }

    /**
     * Use @colyseus/playground
     * (It is not recommended to expose this route in a production environment)
     */
    if (process.env.NODE_ENV !== "production") {
      app.use("/playground", playground());
    }
  }
});

export default server;

/** Named export read by the `colyseus/vite` plugin's `serverEntry`. */
export { server };

/**
 * A fake CS2 server for trying the panel without a real game server.
 * Speaks Source RCON on TCP and A2S on UDP, both on 127.0.0.1:27115.
 *
 *   pnpm --filter @rcon/server fake-cs2
 *
 * Then add a server in the panel: game CS2, host 127.0.0.1, port 27115, RCON password "demo-rcon".
 */
import { fakeSourceServer, fakeUdpServer } from "../test/fakes.js";

const PORT = Number(process.env.FAKE_PORT ?? 27115);

const status = `hostname : Fake CS2 LAN
version  : 1.40.1.2/14012 10096 secure  public
udp/ip   : 0.0.0.0:${PORT} (public ip: 127.0.0.1)
os/type  : Linux dedicated
players  : 2 humans, 1 bots (10 max) (not hibernating) (unreserved)
loaded spawngroup(  1)  : SV:  [1: de_mirage | main lump | mapload]

---------players--------
  id     time ping loss      state   rate adr name
    1      BOT    0    0     active      0 'Rezan'
    2    12:41   18    0     active 786432 127.0.0.1:27005 's1mple'
    3    03:02   24    0     active 786432 127.0.0.1:27006 'ZywOo'
#end
`;

const maps = ["de_dust2", "de_mirage", "de_inferno", "de_nuke", "de_ancient", "de_anubis", "de_vertigo", "cs_office", "aim_redline"]
  .map((m) => `PENDING:   (fs) ${m}.vpk`)
  .join("\n");

const tcp = await fakeSourceServer({
  password: "demo-rcon",
  port: PORT,
  responses: {
    status,
    "maps *": maps,
    "mp_restartgame 1": "",
    bot_add: "",
    bot_add_ct: "",
    bot_add_t: "",
    bot_kick: "",
  },
});
const udp = await fakeUdpServer({ port: PORT, infoFormat: "source" });
console.log(`Fake CS2 server on 127.0.0.1:${PORT} (RCON password "demo-rcon"). Ctrl+C to stop.`);

process.on("SIGINT", async () => {
  await tcp.close();
  await udp.close();
  process.exit(0);
});

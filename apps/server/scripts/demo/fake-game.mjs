// Demo-only stand-in for a dedicated server process: prints a plausible console and handles quit.
const args = process.argv.slice(2);
const map = args[args.indexOf("+map") + 1] ?? "de_dust2";
const lines = [
  "Using breakpad crash handler",
  "Setting breakpad minidump AppID = 730",
  "Network: IP 127.0.0.1 mode MP, dedicated Yes, ports 27015 SV / 27005 CL",
  `Host activate: Loading (${map})`,
  "GC Connection established for server version 14012",
  "SV:  1 player server started",
  `Server is hibernating`,
];
let i = 0;
const t = setInterval(() => {
  if (i < lines.length) console.log(lines[i++]);
  else console.log(`L ${new Date().toLocaleTimeString()}: server heartbeat, 0 players on ${map}`);
}, 1500);
process.stdin.on("data", (d) => {
  if (d.toString().includes("quit")) {
    clearInterval(t);
    console.log("Shutting down server");
    process.exit(0);
  }
});
process.on("SIGTERM", () => process.exit(143));

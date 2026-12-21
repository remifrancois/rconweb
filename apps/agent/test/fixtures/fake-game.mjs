// Fake dedicated server for tests. Options come from the launch args (via extraArgs):
//   +fake_exit_after=<ms>  exit with code 1 after <ms>
//   +fake_ignore_quit=1    ignore "quit" on stdin (forces SIGTERM)
const args = process.argv.slice(2);
const opt = (name) => args.find((a) => a.startsWith(`+${name}=`))?.split("=")[1];
console.log(`fake server started: ${args.join(" ")}`);
console.error("fake stderr line");
const exitAfter = opt("fake_exit_after");
if (exitAfter) setTimeout(() => { console.log("fake crash"); process.exit(1); }, Number(exitAfter));
let buf = "";
process.stdin.on("data", (d) => {
  buf += d.toString();
  if (buf.includes("quit\n") && !opt("fake_ignore_quit")) {
    console.log("fake quitting");
    process.exit(0);
  }
});
process.on("SIGTERM", () => { console.log("fake got SIGTERM"); process.exit(143); });
setInterval(() => console.log("tick"), 50);

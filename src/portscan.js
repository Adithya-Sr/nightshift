import { lookup } from "node:dns/promises";
import { connect } from "node:net";

const CONCURRENCY = 100;
const BANNER_MS = 400;

// Used only as a label when a port doesn't identify itself.
const USUAL = {
  21: "ftp", 22: "ssh", 23: "telnet", 25: "smtp", 53: "dns", 80: "http", 110: "pop3", 143: "imap", 443: "https",
  445: "smb", 1433: "mssql", 1521: "oracle", 2375: "docker", 3306: "mysql", 3389: "rdp", 5432: "postgresql",
  5672: "amqp", 5900: "vnc", 6379: "redis", 8443: "https", 9200: "elasticsearch", 11211: "memcached", 27017: "mongodb"
};

/** Names a service from what it sent. Only stable parts are kept: many banners include the time. */
export function identify(port, data) {
  const ssh = /^SSH-[\d.]+-(\S+)/.exec(data);
  if (ssh) return { service: `ssh (${ssh[1]})`, identified: true };
  if (/^HTTP\/\d/.test(data)) {
    const server = /^server:[ \t]*([^\r\n]+)/im.exec(data);
    return { service: server ? `http (${server[1].trim()})` : "http", identified: true };
  }
  const greeting = [[/^220[ -].*ftp/i, "ftp"], [/^220[ -].*smtp/i, "smtp"], [/^\+OK/, "pop3"], [/^\* OK/, "imap"], [/mysql|mariadb/i, "mysql"]].find(
    ([pattern]) => pattern.test(data)
  );
  if (greeting) return { service: greeting[1], identified: true };
  return { service: USUAL[port] ? `probably ${USUAL[port]}` : "unknown", identified: false };
}

function probe(address, port, timeoutMs) {
  return new Promise((done) => {
    const socket = connect({ host: address, port });
    let data = "";
    let opened = false;
    let bannerTimer;
    const finish = (state) => {
      clearTimeout(bannerTimer);
      socket.destroy();
      done(state === "open" ? { state, ...identify(port, data) } : { state });
    };
    socket.setTimeout(timeoutMs, () => finish(opened ? "open" : "filtered"));
    socket.once("connect", () => {
      opened = true;
      // Services that speak first get a moment to do so; then ask whether it's a web server.
      bannerTimer = setTimeout(() => {
        if (data === "") socket.write(`HEAD / HTTP/1.0\r\nHost: ${address}\r\n\r\n`);
        bannerTimer = setTimeout(() => finish("open"), timeoutMs);
      }, BANNER_MS);
    });
    socket.on("data", (chunk) => {
      data += chunk.toString("latin1");
      if (data.includes("\r\n\r\n") || (!data.startsWith("HTTP/") && data.includes("\n")) || data.length > 8192) finish("open");
    });
    socket.once("end", () => finish("open"));
    socket.once("error", (error) => finish(opened ? "open" : error.code === "ECONNREFUSED" ? "closed" : "filtered"));
  });
}

/** TCP-connect scan. Returns { host, scanned, services: { port: { service, identified } } }. */
export async function scanPorts({ host, ports, timeoutMs }) {
  const { address } = await lookup(host);
  const services = {};
  let answered = false;
  const queue = [...ports];
  const worker = async () => {
    for (let port = queue.shift(); port !== undefined; port = queue.shift()) {
      let result = await probe(address, port, timeoutMs);
      if (result.state === "filtered") result = await probe(address, port, timeoutMs);
      if (result.state !== "filtered") answered = true;
      if (result.state === "open") services[port] = { service: result.service, identified: result.identified };
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ports.length) }, worker));
  // A host that is down looks like one that closed everything. Saving that as the baseline would
  // make every port look new once it came back.
  if (!answered) throw new Error(`${host} answered on none of the ${ports.length} scanned ports, so the old baseline was kept`);
  return { host, scanned: ports, services };
}

/**
 * Compares a scan with the last baseline. Returns the changes to report and the baseline to save.
 * Ports the last scan didn't cover are added to the baseline without being reported.
 */
export function diffScan(previous, scan) {
  if (previous?.host !== scan.host) return { changes: [], baseline: scan, first: true };
  const covered = new Set(previous.scanned);
  const services = {};
  const changes = [];
  for (const [port, current] of Object.entries(scan.services)) {
    const before = previous.services[port];
    if (before === undefined) {
      services[port] = current;
      if (covered.has(Number(port))) changes.push({ port: Number(port), change: "opened", service: current.service });
    } else if (current.identified && before.identified && current.service !== before.service) {
      services[port] = current;
      changes.push({ port: Number(port), change: "service_changed", service: current.service, previous: before.service });
    } else {
      // Keep the better label when a service didn't identify itself this time.
      services[port] = current.identified ? current : before;
    }
  }
  return { changes, baseline: { ...scan, services }, first: false };
}

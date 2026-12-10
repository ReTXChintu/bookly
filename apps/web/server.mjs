// Production server for the web app, run under PM2 on the VPS.
//
// `next start` cannot serve HTTPS, and the app is reached directly on its own
// port (https://book-ly.duckdns.org:<PORT>), with no proxy in front. So this
// small server does the TLS and hands every request to Next.
//
//   PORT            port to listen on (default 3000)
//   SSL_CERT_PATH   certificate chain, e.g. /etc/letsencrypt/live/<name>/fullchain.pem
//   SSL_KEY_PATH    its private key. Without both, plain HTTP (for trying it locally).
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";
import next from "next";

const dir = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const certPath = (process.env.SSL_CERT_PATH || "").trim();
const keyPath = (process.env.SSL_KEY_PATH || "").trim();
const tls = Boolean(certPath && keyPath);

const app = next({ dev: false, dir, port });
await app.prepare();
const handle = app.getRequestHandler();

const onRequest = (request, response) => {
  // The app marks its session cookie "secure" when it sees this header; here nothing
  // sits in front to set it, and whatever a client sent in its place must not count.
  if (tls) request.headers["x-forwarded-proto"] = "https";
  else delete request.headers["x-forwarded-proto"];
  handle(request, response).catch((error) => {
    console.error(error);
    response.statusCode = 500;
    response.end("Internal error");
  });
};

const readCertificate = () => ({ cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) });
const server = tls ? https.createServer(readCertificate(), onRequest) : http.createServer(onRequest);

if (tls) {
  // certbot renews the certificate every couple of months; pick the new one up without a restart.
  fs.watchFile(certPath, { interval: 3_600_000 }, () => {
    try {
      server.setSecureContext(readCertificate());
      console.log("Certificate reloaded.");
    } catch (error) {
      console.error("Could not reload the certificate:", error);
    }
  });
}

server.listen(port, () => console.log(`Bookly: ${tls ? "https" : "http"}://0.0.0.0:${port}`));

// @peculiar/x509 v3 (via tsyringe) needs the Reflect metadata polyfill loaded before it.
import "reflect-metadata";
import crypto, { webcrypto } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import * as x509 from "@peculiar/x509";
import { AGENT_PANEL_CN, agentCn, type AgentBundle } from "@rcon/shared";
import type { SecretBox } from "../lib/crypto.js";

/**
 * Private CA of the panel for the server manager agents (mutual TLS). The CA and the panel's
 * client certificate live in `<dataDir>/agent-pki.json` (mode 0600). Each agent gets a server
 * certificate signed by this CA, delivered in an enrollment bundle.
 */

// Node's WebCrypto implementation, typed with the global (DOM-style) WebCrypto types x509 uses.
const cryptoImpl = webcrypto as Crypto;
x509.cryptoProvider.set(cryptoImpl);

const subtle = cryptoImpl.subtle;
const ALG = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGNING = { name: "ECDSA", hash: "SHA-256" } as const;
const CA_YEARS = 10;
const LEAF_YEARS = 5;
const FILE_NAME = "agent-pki.json";
const SEALED = "enc:";

export const AGENT_ID_RE = /^[a-z0-9-]{1,32}$/;
const DNS_RE = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

interface PkiFile {
  version: 1;
  caCert: string;
  caKey: string;
  panelCert: string;
  panelKey: string;
}

const isPkiFile = (v: unknown): v is PkiFile => {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return o.version === 1 && ["caCert", "caKey", "panelCert", "panelKey"].every((k) => typeof o[k] === "string");
};

const yearsFromNow = (years: number) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + years);
  return d;
};
/** Small backdating to tolerate clock skew between panel and agents. */
const notBefore = () => new Date(Date.now() - 60 * 60 * 1000);
/** Positive random 128-bit serial (hex). */
const serial = () => {
  const b = crypto.randomBytes(16);
  b[0] = b[0]! & 0x7f;
  return b.toString("hex");
};

const generateKeys = () => subtle.generateKey(ALG, true, ["sign", "verify"]);
const exportKeyPem = async (key: CryptoKey) => x509.PemConverter.encode(await subtle.exportKey("pkcs8", key), "PRIVATE KEY");
const importKeyPem = (pem: string) => subtle.importKey("pkcs8", x509.PemConverter.decodeFirst(pem), ALG, false, ["sign"]);

export function validateAgentId(agentId: unknown): string {
  if (typeof agentId !== "string" || !AGENT_ID_RE.test(agentId)) throw new Error("agentId must match [a-z0-9-]{1,32}");
  return agentId;
}

function sanFor(hosts: string[]): x509.JsonGeneralName[] {
  if (hosts.length > 16) throw new Error("too many hosts");
  const seen = new Set<string>();
  const out: x509.JsonGeneralName[] = [];
  for (const raw of hosts) {
    const h = typeof raw === "string" ? raw.trim().replace(/^\[(.*)\]$/, "$1") : "";
    if (!h || seen.has(h.toLowerCase())) continue;
    seen.add(h.toLowerCase());
    if (net.isIP(h)) out.push({ type: "ip", value: h });
    else if (DNS_RE.test(h)) out.push({ type: "dns", value: h.toLowerCase() });
    else throw new Error(`invalid host: ${JSON.stringify(h.slice(0, 64))}`);
  }
  return out;
}

export class AgentPki {
  private constructor(
    private readonly caCert: x509.X509Certificate,
    private readonly caKey: CryptoKey,
    private readonly data: PkiFile,
  ) {}

  /** Loads `<dataDir>/agent-pki.json`, creating the CA and the panel client certificate on first use. */
  static async load(dataDir: string, box?: SecretBox): Promise<AgentPki> {
    const file = path.join(dataDir, FILE_NAME);
    if (!fs.existsSync(file)) {
      const data = await AgentPki.generate();
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      try {
        fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", { mode: 0o600, flag: "wx" });
      } catch (e) {
        // Lost a creation race: use the file the other process wrote.
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
    }
    const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!isPkiFile(parsed)) throw new Error(`${file} is invalid`);
    // Private keys are stored encrypted with the panel's secret key; older plain files are converted.
    const open = (v: string) => {
      if (!v.startsWith(SEALED)) return v;
      if (!box) throw new Error(`${file} is encrypted and no key was given`);
      return box.decrypt(v.slice(SEALED.length));
    };
    const data = { ...parsed, caKey: open(parsed.caKey), panelKey: open(parsed.panelKey) };
    if (box && !parsed.caKey.startsWith(SEALED)) {
      const sealed = { ...parsed, caKey: SEALED + box.encrypt(data.caKey), panelKey: SEALED + box.encrypt(data.panelKey) };
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(sealed, null, 2) + "\n", { mode: 0o600 });
      fs.renameSync(`${file}.tmp`, file);
    }
    return new AgentPki(new x509.X509Certificate(data.caCert), await importKeyPem(data.caKey), data);
  }

  private static async generate(): Promise<PkiFile> {
    const caKeys = await generateKeys();
    const caCert = await x509.X509CertificateGenerator.createSelfSigned({
      serialNumber: serial(),
      name: [{ CN: ["rcon-panel agent CA"] }],
      notBefore: notBefore(),
      notAfter: yearsFromNow(CA_YEARS),
      signingAlgorithm: SIGNING,
      keys: caKeys,
      extensions: [
        new x509.BasicConstraintsExtension(true, 0, true),
        new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign, true),
        await x509.SubjectKeyIdentifierExtension.create(caKeys.publicKey),
      ],
    });
    const panel = await AgentPki.issueLeaf(caCert, caKeys.privateKey, AGENT_PANEL_CN, "client", []);
    return {
      version: 1,
      caCert: caCert.toString("pem"),
      caKey: await exportKeyPem(caKeys.privateKey),
      panelCert: panel.cert,
      panelKey: panel.key,
    };
  }

  private static async issueLeaf(
    caCert: x509.X509Certificate,
    caKey: CryptoKey,
    cn: string,
    usage: "client" | "server",
    san: x509.JsonGeneralName[],
  ): Promise<{ cert: string; key: string }> {
    const keys = await generateKeys();
    const extensions: x509.Extension[] = [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
      new x509.ExtendedKeyUsageExtension([usage === "server" ? x509.ExtendedKeyUsage.serverAuth : x509.ExtendedKeyUsage.clientAuth], false),
      await x509.SubjectKeyIdentifierExtension.create(keys.publicKey),
      await x509.AuthorityKeyIdentifierExtension.create(await caCert.publicKey.export()),
    ];
    if (san.length > 0) extensions.push(new x509.SubjectAlternativeNameExtension(san, false));
    const cert = await x509.X509CertificateGenerator.create({
      serialNumber: serial(),
      subject: [{ CN: [cn] }],
      issuer: caCert.subjectName,
      notBefore: notBefore(),
      notAfter: yearsFromNow(LEAF_YEARS),
      signingAlgorithm: SIGNING,
      publicKey: keys.publicKey,
      signingKey: caKey,
      extensions,
    });
    return { cert: cert.toString("pem"), key: await exportKeyPem(keys.privateKey) };
  }

  /**
   * Issues a server certificate for an agent (CN = rcon-agent:<agentId>, SAN per host) and returns
   * the enrollment bundle. The bundle contains the agent's private key: hand it over securely.
   */
  async issueAgentBundle(agentId: string, name: string, hosts: string[]): Promise<AgentBundle> {
    validateAgentId(agentId);
    if (typeof name !== "string" || name.length < 1 || name.length > 128) throw new Error("name must be 1-128 characters");
    const san = sanFor(hosts);
    const leaf = await AgentPki.issueLeaf(this.caCert, this.caKey, agentCn(agentId), "server", san);
    return { version: 1, agentId, name, caCert: this.data.caCert, cert: leaf.cert, key: leaf.key };
  }

  /** TLS material for the panel's client (CA pinned, client cert + key). */
  clientCredentials(): { ca: string; cert: string; key: string } {
    return { ca: this.data.caCert, cert: this.data.panelCert, key: this.data.panelKey };
  }
}

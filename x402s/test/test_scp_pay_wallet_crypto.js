const { expect } = require("chai");
const walletCrypto = require("../scp-pay/wallet-crypto.js");

// The scp-pay wallet-at-rest encryption is security-critical and browser-only in
// production, so it is pinned here against Node's WebCrypto (same SubtleCrypto
// the browser uses). Covers round-trip, wrong-password/tamper rejection, blob
// shape, and the legacy-plaintext discriminator used for opt-in migration.
describe("scp-pay wallet-crypto", function () {
  this.timeout(20000); // PBKDF2 at 250k iterations
  const PK = "0x59c6995e998f97a5a0044976f5d81f39bcb8c4f7f2d1b6c2c9f6f2c7d4b6f001";
  const PASS = "correct horse battery staple";

  it("round-trips a private key through encrypt→decrypt", async function () {
    const blob = await walletCrypto.encryptSecret(PK, PASS);
    const out = await walletCrypto.decryptSecret(blob, PASS);
    expect(out).to.eq(PK);
  });

  it("produces a versioned blob that never contains the plaintext", async function () {
    const blob = await walletCrypto.encryptSecret(PK, PASS);
    expect(blob.v).to.eq(2);
    expect(blob.kdf).to.eq("PBKDF2-SHA256");
    expect(blob.iters).to.be.a("number").and.to.be.greaterThan(100000);
    expect(blob).to.have.all.keys("v", "kdf", "iters", "salt", "iv", "ct");
    expect(JSON.stringify(blob)).to.not.contain(PK);
    expect(JSON.stringify(blob)).to.not.contain(PK.slice(2));
  });

  it("uses a fresh salt + iv each time (ciphertext differs for same input)", async function () {
    const a = await walletCrypto.encryptSecret(PK, PASS);
    const b = await walletCrypto.encryptSecret(PK, PASS);
    expect(a.salt).to.not.eq(b.salt);
    expect(a.iv).to.not.eq(b.iv);
    expect(a.ct).to.not.eq(b.ct);
  });

  it("rejects a wrong password", async function () {
    const blob = await walletCrypto.encryptSecret(PK, PASS);
    let threw = null;
    try { await walletCrypto.decryptSecret(blob, "wrong password"); }
    catch (e) { threw = e; }
    expect(threw, "decrypt should throw").to.be.an("error");
    expect(threw.message).to.eq("wrong password");
  });

  it("rejects a tampered ciphertext (GCM auth tag)", async function () {
    const blob = await walletCrypto.encryptSecret(PK, PASS);
    // Flip a character in the base64 ciphertext.
    const bytes = Buffer.from(blob.ct, "base64");
    bytes[0] ^= 0xff;
    const tampered = { ...blob, ct: bytes.toString("base64") };
    let threw = null;
    try { await walletCrypto.decryptSecret(tampered, PASS); }
    catch (e) { threw = e; }
    expect(threw, "decrypt should throw on tamper").to.be.an("error");
  });

  it("discriminates encrypted blobs from legacy plaintext + junk", function () {
    expect(walletCrypto.isEncrypted({ v: 2, kdf: "PBKDF2-SHA256", iters: 1, salt: "x", iv: "y", ct: "z" })).to.eq(true);
    expect(walletCrypto.isEncrypted({ pk: PK, t: 123 })).to.eq(false); // legacy plaintext
    expect(walletCrypto.isEncrypted(null)).to.eq(false);
    expect(walletCrypto.isEncrypted({})).to.eq(false);
    expect(walletCrypto.isEncrypted({ v: 2 })).to.eq(false); // incomplete
  });

  it("refuses to encrypt without a passphrase, or decrypt a non-encrypted blob", async function () {
    let e1 = null, e2 = null;
    try { await walletCrypto.encryptSecret(PK, ""); } catch (e) { e1 = e; }
    try { await walletCrypto.decryptSecret({ pk: PK }, PASS); } catch (e) { e2 = e; }
    expect(e1).to.be.an("error");
    expect(e2).to.be.an("error");
    expect(e2.message).to.eq("not an encrypted wallet");
  });
});

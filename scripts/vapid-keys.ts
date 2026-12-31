// NEW-225: prints a new VAPID key pair for web push. Keep the private key secret; changing the pair drops every existing subscription.
import { createECDH } from 'node:crypto';

const pair = createECDH('prime256v1');
pair.generateKeys();
const privateKey = Buffer.alloc(32);
pair.getPrivateKey().copy(privateKey, 32 - pair.getPrivateKey().length);
console.log(`Push__PublicKey=${pair.getPublicKey().toString('base64url')}\nPush__PrivateKey=${privateKey.toString('base64url')}`);

import { writeFileSync } from 'node:fs';
import { generateVAPIDKeys } from 'web-push';

const path = '.env.push.local';
const { publicKey, privateKey } = generateVAPIDKeys();
try {
  writeFileSync(path, `VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\nVAPID_SUBJECT=mailto:admin@localhost\n`, {
    flag: 'wx',
    mode: 0o600,
  });
  console.log(`Created ${path} for local push testing. Keep it private.`);
} catch (error) {
  if (error.code === 'EEXIST') {
    console.log(`${path} already exists; keeping the existing keys.`);
  } else {
    throw error;
  }
}

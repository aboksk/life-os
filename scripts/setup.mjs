// Создаёт .env с собственными ключами web push. Существующий файл не трогает.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as webpush from 'web-push';

if (existsSync('.env')) {
  console.log('.env уже есть, оставляю как есть');
} else {
  const keys = webpush.generateVAPIDKeys();
  writeFileSync('.env', readFileSync('.env.example', 'utf8')
    .replace('VAPID_PUBLIC_KEY=', `VAPID_PUBLIC_KEY=${keys.publicKey}`)
    .replace('VAPID_PRIVATE_KEY=', `VAPID_PRIVATE_KEY=${keys.privateKey}`));
  console.log('Создан .env');
}

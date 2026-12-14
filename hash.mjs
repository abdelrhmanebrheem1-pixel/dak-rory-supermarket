import { pbkdf2Sync, randomBytes } from 'node:crypto';
const pw = process.argv[2];
if (!pw || pw.length < 10) { console.log('اكتب كلمة مرور من 10 أحرف على الأقل'); process.exit(1); }
const salt = randomBytes(16).toString('hex');
console.log('ADMIN_HASH =', salt + ':' + pbkdf2Sync(pw, salt, 100000, 32, 'sha256').toString('hex'));
console.log('SESSION_SECRET =', randomBytes(32).toString('hex'));

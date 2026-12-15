import {randomBytes,pbkdf2Sync,createCipheriv} from 'node:crypto';
import {writeFileSync} from 'node:fs';
export function wrap(bytes,pass){
 pass=pass.trim().normalize('NFC');
 if(pass.length<20||new Set(pass).size<8||bytes.length!==32)throw Error('Use a unique random password of at least 20 characters and verify session');
 const salt=randomBytes(16),iv=randomBytes(12);
 const key=pbkdf2Sync(pass,salt,1000000,32,'sha256');
 const cipher=createCipheriv('aes-256-gcm',key,iv);
 const body=Buffer.concat([cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
 return {salt:salt.toString('base64'),iv:iv.toString('base64'),body:body.toString('base64')};
}
if(process.argv[2]==='configure'){
 try{
  const bytes=Buffer.from(JSON.parse(process.env.VK_USER_SESSION).view,'base64url');
  writeFileSync('owner-access.json',JSON.stringify(wrap(bytes,process.env.MONITOR_PASSWORD)));
 }catch{console.error('Check MONITOR_PASSWORD (20+ random characters) and VK_USER_SESSION');process.exit(1)}
}